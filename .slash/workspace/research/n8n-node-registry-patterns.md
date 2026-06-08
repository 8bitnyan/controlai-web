# n8n Node Registry & Credential Architecture — Patterns for Broker-Provisioning Library Design

**Date**: 2026-06-08  
**Context**: Informing the design of a broker-provisioning library whose protocol/implementation modules (mqtt/emqx, mqtt/mosquitto, kafka) are mounted under a namespaced API. The repo already has `packages/runtime-drivers` with a `registerBrokerDriver(id, displayName, supportedSiteCapabilities, configSchema, factory)` pattern.

---

## Table of Contents

1. [n8n Node Architecture](#1-n8n-node-architecture)
2. [n8n Credentials Model](#2-n8n-credentials-model)
3. [Repo's Existing Registry Pattern](#3-repos-existing-registry-pattern)
4. [Generalized TS Registry Patterns](#4-generalized-ts-registry-patterns)
5. [Namespace Conventions](#5-namespace-conventions)
6. [Recommended Library API Surface](#6-recommended-library-api-surface)
7. [Key Takeaways for Design](#7-key-takeaways-for-design)
8. [Source Index](#8-source-index)

---

## 1. n8n Node Architecture

### 1.1 The INodeType Interface

Every n8n node implements `INodeType`, which is the fundamental plugin contract. The interface separates **description** (metadata, schema, UI config) from **execution** (the runtime behavior).

**Source**: [`packages/workflow/src/interfaces.ts#L2089-L2146`](https://github.com/n8n-io/n8n/blob/master/packages/workflow/src/interfaces.ts#L2089-L2146)

```typescript
export interface INodeType {
    description: INodeTypeDescription;           // ← Schema + metadata

    // Runtime lifecycle hooks (at least one must be implemented):
    execute?(this: IExecuteFunctions, response?: EngineResponse): Promise<NodeOutput>;
    supplyData?(this: ISupplyDataFunctions, itemIndex: number): Promise<SupplyData>;
    poll?(this: IPollFunctions): Promise<INodeExecutionData[][] | null>;
    trigger?(this: ITriggerFunctions): Promise<ITriggerResponse | undefined>;
    webhook?(this: IWebhookFunctions): Promise<IWebhookResponseData>;
    onMessage?(context: IExecuteFunctions, data: INodeExecutionData): Promise<NodeOutput>;

    // Supporting hooks:
    methods?: {
        loadOptions?: { ... };
        listSearch?: { ... };
        credentialTest?: { ... };
        resourceMapping?: { ... };
    };
    webhookMethods?: { ... };
    customOperations?: { ... };
}
```

Key insight: **The `description` is the public contract.** The execution function receives a context object (`IExecuteFunctions`) that provides access to parameters, credentials, inputs, and helpers — the node never imports or manages dependencies directly.

### 1.2 INodeTypeDescription — The Schema Contract

`INodeTypeDescription` is where a node declares everything the framework needs to know about it:

**Source**: [`packages/workflow/src/interfaces.ts#L2616-L2662`](https://github.com/n8n-io/n8n/blob/master/packages/workflow/src/interfaces.ts#L2616-L2662)

```typescript
export interface INodeTypeDescription extends INodeTypeBaseDescription {
    version: number | number[];
    defaults: NodeDefaults;
    inputs: Array<NodeConnectionType | INodeInputConfiguration> | ExpressionString;
    outputs: Array<NodeConnectionType | INodeOutputConfiguration> | ExpressionString;
    properties: INodeProperties[];                 // ← Field definitions (the schema)
    credentials?: INodeCredentialDescription[];    // ← Which credentials it needs
    polling?: true | undefined;
    supportsCORS?: true | undefined;
    requestDefaults?: DeclarativeRestApiSettings.HttpRequestOptions;
    requestOperations?: IN8nRequestOperations;
    hooks?: {
        activate?: INodeHookDescription[];
        deactivate?: INodeHookDescription[];
    };
    webhooks?: IWebhookDescription[];
    extendsCredential?: string;
    hints?: NodeHint[];
    features?: NodeFeaturesDefinition;
}
```

### 1.3 INodeProperties — The Field/Schema DSL

Each property in `properties[]` is a self-contained field definition with type, validation, visibility rules, and defaults.

**Source**: [`packages/workflow/src/interfaces.ts#L1804-L1843`](https://github.com/n8n-io/n8n/blob/master/packages/workflow/src/interfaces.ts#L1804-L1843)

```typescript
export interface INodeProperties {
    displayName: string;
    name: string;                            // ← Internal key (used in `getNodeParameter`)
    type: NodePropertyTypes;                 // 'string' | 'number' | 'boolean' | 'options' | 'collection' | ...
    typeOptions?: INodePropertyTypeOptions;
    default: NodeParameterValueType;
    description?: string;
    required?: boolean;
    options?: Array<INodePropertyOptions | INodeProperties | INodePropertyCollection>;
    displayOptions?: IDisplayOptions;        // ← Conditional visibility
    placeholder?: string;
    noDataExpression?: boolean;
    hint?: string;
    extractValue?: INodePropertyValueExtractor;
}
```

### 1.4 Concrete Node Example: MQTT

The MQTT node shows the pattern in practice:

**Source**: [`packages/nodes-base/nodes/MQTT/Mqtt.node.ts`](https://github.com/n8n-io/n8n/blob/master/packages/nodes-base/nodes/MQTT/Mqtt.node.ts)

```typescript
export class Mqtt implements INodeType {
    description: INodeTypeDescription = {
        displayName: 'MQTT',
        name: 'mqtt',
        icon: 'file:mqtt.svg',
        group: ['input'],
        version: 1,
        description: 'Push messages to MQTT',
        defaults: { name: 'MQTT' },
        inputs: [NodeConnectionTypes.Main],
        outputs: [NodeConnectionTypes.Main],
        credentials: [{                      // ← Declares credential dependency
            name: 'mqtt',
            required: true,
            testedBy: 'mqttConnectionTest',
        }],
        properties: [                        // ← Schema fields
            {
                displayName: 'Topic',
                name: 'topic',
                type: 'string',
                required: true,
                default: '',
            },
            // ... more properties
        ],
    };

    async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
        // Credentials injected at runtime by the framework:
        const credentials = await this.getCredentials<MqttCredential>('mqtt');
        const client = await createClient(credentials);

        const items = this.getInputData();
        for (let i = 0; i < items.length; i++) {
            const topic = this.getNodeParameter('topic', i) as string;
            // ... publish each item
        }
        return [items];
    }
}
```

Key design properties:
- **Self-describing**: All metadata is in the `description` object
- **Framework-injected**: Dependencies (credentials, config) are injected via context functions, not imported directly
- **Schema separate from logic**: `properties[]` defines what the UI renders; `execute()` consumes via `getNodeParameter()`

### 1.5 Node Registration & Loading

n8n uses a **loader hierarchy** with file-system discovery:

**Source**: [`packages/cli/src/load-nodes-and-credentials.ts`](https://github.com/n8n-io/n8n/blob/master/packages/cli/src/load-nodes-and-credentials.ts)

```
LoadNodesAndCredentials (Service)
  ├── DirectoryLoader (abstract base, in packages/core/src/nodes-loader/)
  │   ├── PackageDirectoryLoader     ← for npm packages (n8n-nodes-base, @n8n/n8n-nodes-langchain)
  │   ├── LazyPackageDirectoryLoader ← lazy-loading variant
  │   └── CustomDirectoryLoader      ← for user-installed custom nodes
  └── moduleRegistry.nodeLoaders[]   ← DI-discovered loaders
```

**Loading flow**:
1. `LoadNodesAndCredentials.init()` scans `node_modules/` for packages like `n8n-nodes-base`
2. Each directory is wrapped in a `DirectoryLoader` subclass
3. `loader.loadAll()` discovers `.node.ts` and `.credentials.ts` files via glob patterns
4. Files are dynamically imported and registered into `known.nodes` / `known.credentials` maps
5. `NodeTypes` service provides a typed facade over the loaded nodes

**Source**: [`packages/core/src/nodes-loader/directory-loader.ts#L60-L77`](https://github.com/n8n-io/n8n/blob/master/packages/core/src/nodes-loader/directory-loader.ts#L60-L77)

```typescript
export abstract class DirectoryLoader implements NodeLoader {
    isLazyLoaded = false;
    loadedNodes: INodeTypeNameVersion[] = [];
    nodeTypes: INodeTypeData = {};           // ← Map<name, INodeType>
    credentialTypes: ICredentialTypeData = {};  // ← Map<name, ICredentialType>
    known: KnownNodesAndCredentials = { nodes: {}, credentials: {} };
    types: Types = { nodes: [], credentials: [] };
    abstract packageName: string;
    abstract loadAll(): Promise<void>;
}
```

**The NodeTypes service** is the public registry facade:

**Source**: [`packages/cli/src/node-types.ts`](https://github.com/n8n-io/n8n/blob/master/packages/cli/src/node-types.ts)

```typescript
@Service()
export class NodeTypes implements INodeTypes {
    constructor(private readonly loadNodesAndCredentials: LoadNodesAndCredentials) {}

    getByName(nodeType: string): INodeType | IVersionedNodeType { ... }
    getByNameAndVersion(nodeType: string, version?: number): INodeType { ... }
    getKnownTypes(): IDataObject { ... }
}
```

---

## 2. n8n Credentials Model

### 2.1 ICredentialType Interface

Credentials are declared as separate classes that implement `ICredentialType`:

**Source**: [`packages/workflow/src/interfaces.ts#L367-L403`](https://github.com/n8n-io/n8n/blob/master/packages/workflow/src/interfaces.ts#L367-L403)

```typescript
export interface ICredentialType {
    name: string;                              // ← Matches credential name in node description
    displayName: string;
    properties: INodeProperties[];             // ← Same schema DSL as node properties
    extends?: string[];                        // ← Inheritance chain
    authenticate?: IAuthenticate;              // ← How to use the credential (generic: header/qs/body/oauth)
    preAuthentication?: (credentials) => Promise<IDataObject>;
    test?: ICredentialTestRequest;             // ← Test endpoint for "Test" button
    genericAuth?: boolean;
    supportedNodes?: string[];                 // ← Which nodes can use this credential
    restrictToSupportedNodes?: true;           // ← Lock to only declared nodes
}
```

### 2.2 Concrete Credential Example: MQTT

**Source**: [`packages/nodes-base/credentials/Mqtt.credentials.ts`](https://github.com/n8n-io/n8n/blob/master/packages/nodes-base/credentials/Mqtt.credentials.ts)

```typescript
export class Mqtt implements ICredentialType {
    name = 'mqtt';
    displayName = 'MQTT';
    properties: INodeProperties[] = [
        { displayName: 'Protocol', name: 'protocol', type: 'options',
          options: [{name:'Mqtt',value:'mqtt'},{name:'Mqtts',value:'mqtts'},{name:'Ws',value:'ws'}], default:'mqtt' },
        { displayName: 'Host', name: 'host', type: 'string', default: '' },
        { displayName: 'Port', name: 'port', type: 'number', default: 1883 },
        { displayName: 'Username', name: 'username', type: 'string', default: '' },
        { displayName: 'Password', name: 'password', type: 'string', typeOptions: { password: true }, default: '' },
        { displayName: 'SSL', name: 'ssl', type: 'boolean', default: false },
        // Conditional fields via displayOptions:
        { displayName: 'CA Certificates', name: 'ca', type: 'string',
          typeOptions: { password: true },
          displayOptions: { show: { ssl: [true] } }, default: '' },
        { displayName: 'Client Certificate', name: 'cert', type: 'string',
          typeOptions: { password: true },
          displayOptions: { show: { ssl: [true], passwordless: [true] } }, default: '' },
        { displayName: 'Client Key', name: 'key', type: 'string',
          typeOptions: { password: true },
          displayOptions: { show: { ssl: [true], passwordless: [true] } }, default: '' },
    ];
}
```

### 2.3 How Nodes Declare + Consume Credentials

**Declaration** — in the node's `description.credentials[]`:

```typescript
credentials: [
    {
        name: 'mqtt',          // Must match ICredentialType.name
        required: true,
        testedBy: 'mqttConnectionTest',  // Optional: method name in methods.credentialTest
    },
]
```

**Credential Test** — in node's `methods.credentialTest`:

```typescript
methods = {
    credentialTest: {
        async mqttConnectionTest(
            this: ICredentialTestFunctions,
            credential: ICredentialsDecrypted,
        ): Promise<INodeCredentialTestResult> {
            const credentials = credential.data as unknown as MqttCredential;
            const client = await createClient(credentials);
            client.end();
            return { status: 'OK', message: 'Connection successful!' };
        },
    },
};
```

**Consumption at runtime** — via `this.getCredentials()` in `execute()`:

```typescript
async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const credentials = await this.getCredentials<MqttCredential>('mqtt');
    const client = await createClient(credentials);
    // ... use client
}
```

### 2.4 Credential Types Registry

**Source**: [`packages/cli/src/credential-types.ts`](https://github.com/n8n-io/n8n/blob/master/packages/cli/src/credential-types.ts)

```typescript
@Service()
export class CredentialTypes implements ICredentialTypes {
    constructor(private loadNodesAndCredentials: LoadNodesAndCredentials) {}

    recognizes(type: string): boolean { ... }
    getByName(credentialType: string): ICredentialType { ... }
    getSupportedNodes(type: string): string[] { ... }
    getParentTypes(typeName: string): string[] { ... }  // ← Resolves extends chain
}
```

The `ICredentialTypes` interface:

**Source**: [`packages/workflow/src/interfaces.ts#L405-L410`](https://github.com/n8n-io/n8n/blob/master/packages/workflow/src/interfaces.ts#L405-L410)

```typescript
export interface ICredentialTypes {
    recognizes(credentialType: string): boolean;
    getByName(credentialType: string): ICredentialType;
    getSupportedNodes(type: string): string[];
    getParentTypes(typeName: string): string[];
}
```

### 2.5 Credential Injection Summary

```
                         Node Description
                         ┌──────────────────────┐
                         │ credentials: [        │
                         │   { name: 'mqtt',     │
                         │     required: true }  │
                         │ ]                     │
                         └──────────┬───────────┘
                                    │ references by name
                                    ▼
┌──────────────────────────────────────────────┐
│              ICredentialType                  │
│  name: 'mqtt'                                 │
│  properties: [...]    ← field definitions     │
│  authenticate: {...}  ← how to use it         │
│  test: {...}          ← test endpoint         │
└──────────────────────────────────────────────┘
                                    │
       runtime ─────────────────────┤
       this.getCredentials('mqtt')  │
                                    ▼
                         ┌──────────────────────┐
                         │ Decrypted credential │
                         │ object { host, port, │
                         │   username, cert... } │
                         └──────────────────────┘
```

---

## 3. Repo's Existing Registry Pattern

### 3.1 Current Implementation

The existing `packages/runtime-drivers` already implements a clean registry pattern:

**Source**: [`packages/runtime-drivers/src/registry.ts`](https://github.com/controlai-web/controlai-web/blob/main/packages/runtime-drivers/src/registry.ts)

```typescript
const registry = new Map<string, BrokerDriverDef>();

export function registerBrokerDriver(driver: unknown): BrokerDriverDef {
    const parsed = BrokerDriverSchema.parse(driver);
    if (registry.has(parsed.id)) {
        throw new Error(`Duplicate broker-driver id: ${parsed.id}.`);
    }
    registry.set(parsed.id, parsed);
    return parsed;
}

export function getBrokerDriver(id: string): BrokerDriverDef { ... }
export function listBrokerDrivers(opts?: { capability?: BrokerSupportedCapability }): BrokerDriverDef[] { ... }
export function __resetBrokerDriverRegistryForTests(): void { ... }
```

### 3.2 The Driver Schema

**Source**: [`packages/runtime-drivers/src/schema.ts`](https://github.com/controlai-web/controlai-web/blob/main/packages/runtime-drivers/src/schema.ts)

```typescript
export const BrokerDriverSchema = z.object({
    id: BrokerDriverIdSchema,                           // regex: /^[a-z][a-z0-9-]*$/
    displayName: z.string().min(1),
    supportedSiteCapabilities: z.array(BrokerSupportedCapability).min(1),
    configSchema: z.custom<z.ZodTypeAny>(...),           // ← Zod schema per driver
    factory: z.custom<(config: unknown) => BrokerDriverInstance>(...),
}).strict();

export interface BrokerDriverInstance {
    connect(): Promise<void>;
    subscribe(topics: string[], handler: (msg: NormalizedMessage) => void): Promise<void>;
    publish(topic: string, payload: unknown): Promise<void>;
    healthCheck(): Promise<{ ok: boolean; lastSeenAt?: Date; details?: Record<string, unknown> }>;
    validateConfig(config: unknown): { ok: boolean; errors?: string[] };
    close(): Promise<void>;
}
```

### 3.3 Concrete Driver Registration

Drivers register themselves via **side-effect imports**:

**Source**: [`packages/runtime-drivers/drivers/mqtt-driver/index.ts`](https://github.com/controlai-web/controlai-web/blob/main/packages/runtime-drivers/drivers/mqtt-driver/index.ts)

```typescript
import { registerBrokerDriver, type BrokerDriverInstance } from '../../src';

export const MqttDriverConfigSchema = z.object({
    host: z.string().min(1),
    port: z.number().int().positive(),
    tls: z.object({ ca: z.string().optional(), cert: z.string().optional(), key: z.string().optional() }).optional(),
    clientIdPrefix: z.string().optional(),
    qos: z.union([z.literal(0), z.literal(1), z.literal(2)]).default(1),
});

function createMqttDriverInstance(config: unknown): BrokerDriverInstance {
    return {
        connect: async () => { MqttDriverConfigSchema.parse(config); },
        healthCheck: async () => ({ ok: true }),
        validateConfig: (cfg) => { const r = MqttDriverConfigSchema.safeParse(cfg); ... },
        close: async () => {},
        subscribe: async () => {},
        publish: async () => {},
    };
}

registerBrokerDriver({
    id: 'mqtt-driver',
    displayName: 'MQTT Driver',
    supportedSiteCapabilities: ['mqtt-ingest'],
    configSchema: MqttDriverConfigSchema,
    factory: createMqttDriverInstance,
});
```

All side-effect imports are aggregated in a barrel:

**Source**: [`packages/runtime-drivers/drivers/index.ts`](https://github.com/controlai-web/controlai-web/blob/main/packages/runtime-drivers/drivers/index.ts)

```typescript
// Side-effect aggregator — importing this triggers driver registrations.
import './mqtt-driver';
import './kafka-driver';
import './http-webhook-driver';
import './tsdb-direct-driver';
```

### 3.4 Pattern Summary

| Aspect | Current Repo Pattern |
|--------|---------------------|
| Registry storage | `Map<string, BrokerDriverDef>` (module-level singleton) |
| Key type | Flat string id (e.g. `'mqtt-driver'`) |
| Schema per entry | Zod schema (`configSchema`) |
| Instance creation | Factory function `(config) => BrokerDriverInstance` |
| Registration | Side-effect at import time |
| Listing | By capability filter or all |
| Instance interface | `BrokerDriverInstance` with lifecycle methods |

---

## 4. Generalized TS Registry Patterns

### 4.1 The Factory + Registry Pattern (NeuroLink Example)

From a production codebase that solved circular dependency issues:

```
┌──────────────────┐     ┌─────────────────────┐     ┌────────────────────┐
│   ProviderRegistry │───▶│   ProviderFactory    │───▶│   Provider          │
│   (knows WHAT      │    │   (knows HOW to      │    │   (concrete impl)   │
│    exists)         │    │    create)           │    │                     │
└──────────────────┘     └─────────────────────┘     └────────────────────┘
         │                         │
         │ Dynamic import()        │ Map<name, factory>
         ▼                         ▼
   providerRegistry.ts       providerFactory.ts
```

**Key ideas**:
- **Zero knowledge of concrete implementations**: Factory stores constructor/factory functions, not imported classes
- **Dynamic import()**: Providers are registered as async factory functions wrapping `await import('./impl')` — never imported statically
- **Idempotent registration**: `registerAllProviders()` can be called safely multiple times
- **Aliases**: One provider can have multiple lookup names

### 4.2 Plugin Lifecycle Manager Pattern

Common production pattern from open-source architectures:

```typescript
interface Plugin<TConfig = unknown> {
    name: string;
    version?: string;
    dependencies?: string[];
    initialize(context: PluginContext): Promise<void>;
    activate(config: TConfig): Promise<void>;
    deactivate(): Promise<void>;
    healthCheck?(): Promise<HealthStatus>;
}

class PluginManager {
    private plugins = new Map<string, ManagedPlugin>();

    async register<TConfig>(plugin: Plugin<TConfig>, config: TConfig): Promise<void>;
    async unregister(name: string): Promise<void>;
    get<T extends Plugin>(name: string): T | undefined;
    list(): PluginMetadata[];
    resolveDependencyOrder(): string[];  // Topological sort
}
```

### 4.3 Common Registry Pattern Elements Across Ecosystems

| Pattern | n8n | Repo (`runtime-drivers`) | General Plugin Systems |
|---------|-----|--------------------------|----------------------|
| Storage | `INodeTypeData` (Map) | `Map<string, BrokerDriverDef>` | `Map<string, Plugin>` |
| Schema | `INodeProperties[]` | Zod `configSchema` | Varies (JSON Schema, Zod, custom) |
| Instance creation | `new Class()` via loader | Factory function | Constructor or async factory |
| Registration | File-system discovery + DI | Side-effect import | Dynamic import + registry |
| Lifecycle | `execute/trigger/poll/webhook` | `connect/close/healthCheck` | `initialize/activate/deactivate` |
| Credentials/Auth | Separate `ICredentialType` | In config tls fields | Plugin-specific config |
| Lookup | `getByNameAndVersion()` | `getBrokerDriver(id)` | `get(name)` |
| Listing | `getKnownTypes()` | `listBrokerDrivers({capability})` | `list()`, `search()` |

---

## 5. Namespace Conventions

### 5.1 The Problem: From Flat IDs to Namespaced Keys

The current repo uses flat IDs: `'mqtt-driver'`, `'kafka-driver'`. For the provisioning library we need hierarchical names like `'mqtt/emqx'`, `'mqtt/mosquitto'`, `'kafka'` (where kafka has no sub-variant, or could be `'kafka/confluent'`).

### 5.2 Recommended Key Convention

Use `'<category>/<implementation>'` with a strict regex:

```typescript
export const ModuleIdSchema = z.string()
    .regex(/^[a-z][a-z0-9-]*(\/[a-z][a-z0-9-]*)?$/);
    // Valid:   'mqtt', 'mqtt/emqx', 'mqtt/mosquitto', 'kafka', 'kafka/confluent'
    // Invalid: 'MQTT', 'mqtt/', '/emqx', 'mqtt/emqx/v2'
```

### 5.3 Category-Based Discovery

```typescript
// List all MQTT implementations:
listProvisionerModules({ category: 'mqtt' })
// → ['mqtt/emqx', 'mqtt/mosquitto']

// List all provisioners:
listProvisionerModules()
// → ['mqtt/emqx', 'mqtt/mosquitto', 'kafka']
```

Implementation approach — parse the ID to extract category:

```typescript
function parseModuleId(id: string): { category: string; implementation?: string } {
    const parts = id.split('/');
    if (parts.length === 2) return { category: parts[0], implementation: parts[1] };
    return { category: parts[0] };
}

// For listing by category:
function listProvisionerModules(opts?: { category?: string }) {
    const all = Array.from(registry.values());
    if (!opts?.category) return all;
    return all.filter((m) => parseModuleId(m.id).category === opts.category);
}
```

### 5.4 Filesystem Layout Convention (mirrors npm scoping)

```
packages/broker-provisioner/
├── src/
│   ├── registry.ts
│   ├── schema.ts
│   ├── types.ts
│   └── index.ts
├── modules/
│   ├── index.ts                          (side-effect aggregator)
│   ├── mqtt.emqx/
│   │   └── index.ts
│   ├── mqtt.mosquitto/
│   │   └── index.ts
│   └── kafka/
│       └── index.ts
```

The directory names can use dots (e.g., `mqtt.emqx`) and the registration call maps to the namespaced key:

```typescript
// modules/mqtt.emqx/index.ts
registerProvisionerModule({
    id: 'mqtt/emqx',
    displayName: 'EMQX MQTT Broker',
    category: 'mqtt',
    ...
});
```

---

## 6. Recommended Library API Surface

### 6.1 Core Types for BrokerProvisionerModule

```typescript
// ── packages/broker-provisioner/src/types.ts ──

import { z } from 'zod';

/**
 * Lifecycle events a provisioner module receives.
 */
export interface ProvisionerContext {
    projectId: string;
    environment: 'development' | 'staging' | 'production';
    logger: { info: (msg: string) => void; error: (msg: string) => void; };
    // Allow tRPC or node layer to pass project-scoped info
    secrets: (key: string) => Promise<string | undefined>;
}

/**
 * The runtime instance returned by a provisioner factory.
 */
export interface BrokerProvisionerInstance {
    /** Provision the broker (create tenant, configure ACLs, etc.) */
    provision(ctx: ProvisionerContext, config: unknown): Promise<{ brokerId: string; endpoints: Record<string, string> }>;
    /** Destroy the broker/tenant */
    deprovision(ctx: ProvisionerContext, brokerId: string): Promise<void>;
    /** Get connectivity status */
    healthCheck(brokerId: string): Promise<{ ok: boolean; details?: Record<string, unknown> }>;
    /** Pause/resume broker (for maintenance windows) */
    pause?(brokerId: string): Promise<void>;
    resume?(brokerId: string): Promise<void>;
    /** Validate configuration without provisioning */
    validateConfig(config: unknown): { ok: boolean; errors?: string[] };
}

/**
 * The static definition registered into the registry.
 */
export interface BrokerProvisionerDef<TConfig extends z.ZodTypeAny = z.ZodTypeAny> {
    /** Namespaced ID, e.g. 'mqtt/emqx', 'mqtt/mosquitto', 'kafka' */
    id: string;
    /** Human-readable name */
    displayName: string;
    /** Category for discovery */
    category: string;
    /** Short description */
    description?: string;
    /** Zod schema for this module's config */
    configSchema: TConfig;
    /** Factory: accepts validated config, returns a runtime instance */
    factory: (config: z.infer<TConfig>) => BrokerProvisionerInstance;
    /** Optional: list of other module IDs this depends on */
    dependencies?: string[];
}
```

### 6.2 Registry

```typescript
// ── packages/broker-provisioner/src/registry.ts ──

import { z } from 'zod';
import type { BrokerProvisionerDef, BrokerProvisionerInstance } from './types';

export const ProvisionerIdSchema = z.string().regex(/^[a-z][a-z0-9-]*(\/[a-z][a-z0-9-]*)?$/);

const registry = new Map<string, BrokerProvisionerDef>();

export function registerProvisionerModule(def: BrokerProvisionerDef): void {
    ProvisionerIdSchema.parse(def.id);                    // Validate key format
    if (registry.has(def.id)) {
        throw new Error(`Duplicate provisioner module id: ${def.id}`);
    }
    registry.set(def.id, def);
}

export function getProvisionerModule(id: string): BrokerProvisionerDef {
    const def = registry.get(id);
    if (!def) throw new ObjectNotFoundError(`Unknown provisioner module: ${id}`);
    return def;
}

export function listProvisionerModules(opts?: {
    category?: string;
}): BrokerProvisionerDef[] {
    const all = Array.from(registry.values());
    if (!opts?.category) return all;
    return all.filter((d) => d.category === opts.category);
}

/** High-level convenience: provision in one call */
export async function provisionBroker(
    moduleId: string,
    ctx: ProvisionerContext,
    config: unknown,
): Promise<{ brokerId: string; endpoints: Record<string, string> }> {
    const def = getProvisionerModule(moduleId);
    const parsed = def.configSchema.parse(config);        // Validate at call site
    const instance = def.factory(parsed);
    return instance.provision(ctx, parsed);
}

/** Test-only reset */
export function __resetProvisionerRegistryForTests(): void {
    registry.clear();
}
```

### 6.3 Concrete Module Example

```typescript
// ── packages/broker-provisioner/modules/mqtt.emqx/index.ts ──

import { z } from 'zod';
import { registerProvisionerModule, type BrokerProvisionerInstance } from '../../src';

const EmqxConfigSchema = z.object({
    apiEndpoint: z.string().url(),
    apiKey: z.string().min(1),
    apiSecret: z.string().min(1),
    defaultPermissions: z.object({
        pub: z.array(z.string()).default(['#']),
        sub: z.array(z.string()).default(['#']),
    }).default({}),
});

function createEmqxInstance(config: z.infer<typeof EmqxConfigSchema>): BrokerProvisionerInstance {
    // Return lifecycle object — implementation details encapsulated
    return {
        provision: async (ctx, rawConfig) => {
            // ctx provides projectId, secrets(), logger
            // actual EMQX REST API calls here
            return { brokerId: `emqx-${ctx.projectId}`, endpoints: { mqtt: 'mqtts://...', dashboard: 'https://...' } };
        },
        deprovision: async (ctx, brokerId) => { /* ... */ },
        healthCheck: async (brokerId) => ({ ok: true }),
        validateConfig: (cfg) => {
            const r = EmqxConfigSchema.safeParse(cfg);
            return r.success ? { ok: true } : { ok: false, errors: r.error.issues.map(i => i.message) };
        },
    };
}

registerProvisionerModule({
    id: 'mqtt/emqx',
    displayName: 'EMQX MQTT Broker',
    category: 'mqtt',
    description: 'Provision tenants on EMQX Enterprise via REST API',
    configSchema: EmqxConfigSchema,
    factory: createEmqxInstance,
});
```

```typescript
// ── packages/broker-provisioner/modules/mqtt.mosquitto/index.ts ──

// Similar pattern, different config fields, different API calls
// id: 'mqtt/mosquitto', category: 'mqtt'
```

### 6.4 How a Future "Node" Layer Would Call This

The public API surface is intentionally thin so it's callable from both tRPC routers and future n8n-style nodes:

```typescript
import {
    provisionBroker,
    listProvisionerModules,
    getProvisionerModule,
} from '@controlai-web/broker-provisioner';

// Usage in a tRPC resolver:
async function handleProvision(input: { moduleId: string; projectId: string; config: unknown }) {
    const ctx: ProvisionerContext = {
        projectId: input.projectId,
        environment: 'production',
        logger: logger.child({ project: input.projectId }),
        secrets: async (key) => secretsManager.get(key),
    };
    return provisionBroker(input.moduleId, ctx, input.config);
}

// Usage in a future n8n-style node's execute():
async execute(this: IExecuteFunctions) {
    const moduleId = this.getNodeParameter('moduleId', 0) as string;
    const config = this.getNodeParameter('config', 0) as unknown;
    const result = await provisionBroker(moduleId, this.createProvisionerContext(), config);
    return [{ json: result }];
}
```

### 6.5 Module Interface Contract Summary

```
BrokerProvisionerDef (static, registered once)
 ├── id: string                    ← 'mqtt/emqx'
 ├── displayName: string
 ├── category: string              ← 'mqtt'
 ├── configSchema: ZodTypeAny      ← validation + types
 └── factory: (config) → Instance  ← lazy creation

BrokerProvisionerInstance (per-call, created by factory)
 ├── provision(ctx, config)        ← Returns { brokerId, endpoints }
 ├── deprovision(ctx, brokerId)    ← Tears down
 ├── healthCheck(brokerId)         ← Status
 ├── validateConfig(config)        ← Pre-flight validation
 └── pause? / resume?             ← Optional lifecycle
```

---

## 7. Key Takeaways for Design

### 7.1 What to Borrow from n8n

| n8n Pattern | Application to Broker-Provisioner |
|-------------|----------------------------------|
| **Self-contained nodes** with `description` (schema) + `execute` (logic) | Each module owns its config schema + factory; the registry is just the lookup |
| **Framework-injected dependencies** via context objects (`this.getCredentials()`) | Pass `ProvisionerContext` (secrets, logger, project context) to `provision()` — modules don't import env/DI directly |
| **Side-effect registration** via `import './module'` | Barrel file aggregating all module side-effect imports |
| **Separate credential types** for sensitive data | `ProvisionerContext.secrets()` for credential resolution; config schema for structural fields |
| **Typed registry facade** (`NodeTypes` / `CredentialTypes` services) | `getProvisionerModule()`, `listProvisionerModules()`, `provisionBroker()` as the public API |
| **Display options** for conditional UI | Zod's `.optional()`, `.default()`, discriminated unions — already present in driver schemas |

### 7.2 What to Borrow from the Existing Repo Pattern

| Existing Pattern | Carry Forward |
|-----------------|---------------|
| `Map<string, Def>` registry | Keep — proven pattern with tests |
| Zod `configSchema` per entry | Keep — already works, provides type inference |
| Factory function pattern | Keep — but make factory take `ProvisionerContext` as well as config |
| `register*()` + `get*()` + `list*()` + `__reset*ForTests()` | Keep as the stable API surface |
| Side-effect aggregator `drivers/index.ts` | Keep as `modules/index.ts` |
| Duplicate detection with error at registration | Keep |
| Capability-based filtering | Keep but generalize to `category` |

### 7.3 What's New for the Provisioning Library

| New Concern | Design Decision |
|-------------|-----------------|
| Namespaced IDs (`mqtt/emqx`) | Regex key format, `parseModuleId()` helper, `category` filter |
| Multi-lifecycle (provision/deprovision/healthCheck) | `BrokerProvisionerInstance` expands beyond `BrokerDriverInstance` |
| Project context injection | `ProvisionerContext` object passed to each lifecycle method |
| Async factory for lazy loading | Support both sync factory and async `() => Promise<Instance>` |
| Secrets resolution | `ProvisionerContext.secrets(key)` — modules never touch env directly |
| Environment awareness | `ProvisionerContext.environment` for dev/staging/prod branching |
| Dependency declaration | Optional `dependencies: string[]` for cross-module coordination |

### 7.4 Architecture Diagram

```
┌──────────────────────────────────────────────────────────────────┐
│                    @controlai-web/broker-provisioner              │
│                                                                  │
│  public API:                                                      │
│    provisionBroker(moduleId, ctx, config)                         │
│    deprovisionBroker(moduleId, ctx, brokerId)                     │
│    listProvisionerModules({category})                             │
│    getProvisionerModule(id)                                       │
│    healthCheck(moduleId, brokerId)                                │
│                                                                  │
│  ┌─────────────────────────────────────────────────────────────┐ │
│  │  Registry (Map<string, BrokerProvisionerDef>)                │ │
│  │  ┌──────────────┐  ┌──────────────────┐  ┌───────────────┐ │ │
│  │  │ mqtt/emqx    │  │ mqtt/mosquitto   │  │ kafka         │ │ │
│  │  │ configSchema │  │ configSchema     │  │ configSchema  │ │ │
│  │  │ factory      │  │ factory          │  │ factory       │ │ │
│  │  └──────────────┘  └──────────────────┘  └───────────────┘ │ │
│  └─────────────────────────────────────────────────────────────┘ │
│                                                                  │
│  Each module produces: BrokerProvisionerInstance                  │
│    { provision, deprovision, healthCheck, validateConfig }        │
└──────────────────────────────────────────────────────────────────┘
         ▲                    ▲                    ▲
         │ provisionBroker()  │ listModules()     │ getModule()
         │ (tRPC)             │ (UI dropdown)     │ (future n8n node)
         ▼                    ▼                    ▼
    tRPC router          Frontend config      n8n-style node
```

---

## 8. Source Index

### n8n Source (via `npx opensrc n8n-io/n8n`)

| File | Purpose |
|------|---------|
| [`packages/workflow/src/interfaces.ts#L2089-L2146`](https://github.com/n8n-io/n8n/blob/master/packages/workflow/src/interfaces.ts#L2089-L2146) | `INodeType` interface |
| [`packages/workflow/src/interfaces.ts#L2616-L2662`](https://github.com/n8n-io/n8n/blob/master/packages/workflow/src/interfaces.ts#L2616-L2662) | `INodeTypeDescription` interface |
| [`packages/workflow/src/interfaces.ts#L1804-L1843`](https://github.com/n8n-io/n8n/blob/master/packages/workflow/src/interfaces.ts#L1804-L1843) | `INodeProperties` (field schema) |
| [`packages/workflow/src/interfaces.ts#L2265-L2272`](https://github.com/n8n-io/n8n/blob/master/packages/workflow/src/interfaces.ts#L2265-L2272) | `INodeCredentialDescription` (node declares credential need) |
| [`packages/workflow/src/interfaces.ts#L367-L403`](https://github.com/n8n-io/n8n/blob/master/packages/workflow/src/interfaces.ts#L367-L403) | `ICredentialType` interface |
| [`packages/workflow/src/interfaces.ts#L405-L410`](https://github.com/n8n-io/n8n/blob/master/packages/workflow/src/interfaces.ts#L405-L410) | `ICredentialTypes` registry interface |
| [`packages/workflow/src/interfaces.ts#L2816-L2820`](https://github.com/n8n-io/n8n/blob/master/packages/workflow/src/interfaces.ts#L2816-L2820) | `INodeTypes` registry interface |
| [`packages/nodes-base/nodes/MQTT/Mqtt.node.ts`](https://github.com/n8n-io/n8n/blob/master/packages/nodes-base/nodes/MQTT/Mqtt.node.ts) | Concrete MQTT node example |
| [`packages/nodes-base/nodes/MQTT/MqttTrigger.node.ts`](https://github.com/n8n-io/n8n/blob/master/packages/nodes-base/nodes/MQTT/MqttTrigger.node.ts) | Concrete MQTT trigger node example |
| [`packages/nodes-base/nodes/MQTT/GenericFunctions.ts`](https://github.com/n8n-io/n8n/blob/master/packages/nodes-base/nodes/MQTT/GenericFunctions.ts) | MQTT credential types and client factory |
| [`packages/nodes-base/credentials/Mqtt.credentials.ts`](https://github.com/n8n-io/n8n/blob/master/packages/nodes-base/credentials/Mqtt.credentials.ts) | MQTT credential declaration |
| [`packages/cli/src/load-nodes-and-credentials.ts`](https://github.com/n8n-io/n8n/blob/master/packages/cli/src/load-nodes-and-credentials.ts) | Node/credential loading and registration |
| [`packages/cli/src/node-types.ts`](https://github.com/n8n-io/n8n/blob/master/packages/cli/src/node-types.ts) | `NodeTypes` service (typed registry facade) |
| [`packages/cli/src/credential-types.ts`](https://github.com/n8n-io/n8n/blob/master/packages/cli/src/credential-types.ts) | `CredentialTypes` service |
| [`packages/core/src/nodes-loader/directory-loader.ts`](https://github.com/n8n-io/n8n/blob/master/packages/core/src/nodes-loader/directory-loader.ts) | Base `DirectoryLoader` class |

### Repo Source (controlai-web)

| File | Purpose |
|------|---------|
| [`packages/runtime-drivers/src/registry.ts`](https://github.com/controlai-web/controlai-web/blob/main/packages/runtime-drivers/src/registry.ts) | Existing `registerBrokerDriver` registry |
| [`packages/runtime-drivers/src/schema.ts`](https://github.com/controlai-web/controlai-web/blob/main/packages/runtime-drivers/src/schema.ts) | `BrokerDriverSchema`, `BrokerDriverInstance` |
| [`packages/runtime-drivers/drivers/mqtt-driver/index.ts`](https://github.com/controlai-web/controlai-web/blob/main/packages/runtime-drivers/drivers/mqtt-driver/index.ts) | Concrete MQTT driver registration |
| [`packages/runtime-drivers/drivers/kafka-driver/index.ts`](https://github.com/controlai-web/controlai-web/blob/main/packages/runtime-drivers/drivers/kafka-driver/index.ts) | Concrete Kafka driver registration |
| [`packages/runtime-drivers/drivers/index.ts`](https://github.com/controlai-web/controlai-web/blob/main/packages/runtime-drivers/drivers/index.ts) | Side-effect aggregator barrel |
| [`packages/runtime-drivers/src/__tests__/registry.test.ts`](https://github.com/controlai-web/controlai-web/blob/main/packages/runtime-drivers/src/__tests__/registry.test.ts) | Registry test suite |
