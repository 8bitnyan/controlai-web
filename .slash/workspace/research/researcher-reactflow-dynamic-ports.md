# Research: Dynamic Schema-Driven Ports on React Flow Custom Nodes

**Date:** 2026-06-01  
**Project:** controlai-web — registry-driven device node migration  
**Focus:** React Flow (`@xyflow/react` 12.x) dynamic handle patterns, connection validation, performance, accessibility, and gotchas.

---

## Summary

React Flow supports any number of `<Handle>` components per custom node, rendered from an array via `.map()`. The key requirements for a schema-driven port system are: (a) assigning unique `id` per handle so edges resolve correctly, (b) calling `useUpdateNodeInternals()` whenever handles are added/removed/repositioned, (c) using `isValidConnection` (either at the ReactFlow level or per-handle) to enforce type/compatibility rules, and (d) memoizing aggressively to avoid re-render cascades. Below are the canonical patterns, real-world examples, and known pitfalls.

---

## 1. Rendering N Handles from a Data Array

### Canonical Pattern

Every `<Handle>` rendered from an array **must** have a unique `id` prop. When an edge stores `sourceHandle` / `targetHandle`, React Flow uses these IDs to resolve which handle the edge connects to.

```tsx
// Minimal dynamic handle node — official React Flow pattern
// Source: https://github.com/xyflow/xyflow/blob/main/examples/react/src/examples/UseUpdateNodeInternals/CustomNode.tsx
import { useState, memo, useMemo } from 'react';
import { Handle, Position, useUpdateNodeInternals } from '@xyflow/react';

const CustomNode = memo(({ id }) => {
  const [handleCount, setHandleCount] = useState(1);
  const updateNodeInternals = useUpdateNodeInternals();

  const handles = useMemo(
    () =>
      Array.from({ length: handleCount }, (_, i) => {
        const handleId = `handle-${i}`;
        return (
          <Handle
            key={handleId}
            type="source"
            position={Position.Right}
            id={handleId}
            style={{ top: 10 * i }}
          />
        );
      }),
    [handleCount]
  );

  return (
    <div>
      <Handle type="target" position={Position.Left} />
      <button onClick={() => { setHandleCount((c) => c + 1); updateNodeInternals([id]); }}>
        add handle
      </button>
      {handles}
    </div>
  );
});
```

**Key rules:**
- `key` on the outermost element of each handle group must be unique and stable (use the port ID).
- `id` on `<Handle>` must be unique per-node. React Flow uses `nodeId + handleId + type` as the internal identifier ([source](https://github.com/xyflow/xyflow/blob/main/packages/react/src/components/Handle/index.tsx#L107)).
- After adding/removing handles, **always call** `updateNodeInternals(nodeId)` so React Flow re-measures handle positions.

### Positioning Strategies

**Left/right for in/out (vertical flow):**
- Target (input) handles on `Position.Left`, spaced evenly via `top: X%`.
- Source (output) handles on `Position.Right`, similarly spaced.

**Top/bottom for in/out (horizontal flow):**
- Targets on `Position.Top`, sources on `Position.Bottom`.

**Radial/absolute positioning:**
- Override via `style={{ left: ..., top: ... }}` with `position: absolute`. The Handle docs state: "If you want to display multiple handles on a side, you can adjust the position via inline styles" ([source](https://reactflow.dev/learn/customization/handles#using-multiple-handles)).

**Distributing handles evenly along a side:**

```tsx
// Formula used in device-node.tsx (existing codebase)
const handles = ports.map((p, i) => {
  const topPct = ports.length === 1 ? 50 : ((i + 1) / (ports.length + 1)) * 100;
  return (
    <Handle
      key={p.id}
      id={p.id}
      type="target"
      position={Position.Left}
      style={{ top: `${topPct}%` }}
    />
  );
});
```

### How Connection Target Lookups Work

The `Connection` / `Edge` type carries `sourceHandle` and `targetHandle` (both `string | null`). When both are `null`, the edge connects to the node's default handle. When a handle ID is set, React Flow routes the edge to that specific `<Handle>` by matching `nodeId + handleId + type`:

```typescript
// Connection type — from @xyflow/system
// Source: https://github.com/xyflow/xyflow/blob/main/packages/system/src/types/general.ts
export type Connection = {
  source: string;
  target: string;
  sourceHandle: string | null;
  targetHandle: string | null;
};
```

Edge definition with explicit handles:
```ts
const edges = [
  { id: 'n1-n2', source: 'n1', sourceHandle: 'a', target: 'n2' },
  { id: 'n1-n3', source: 'n1', sourceHandle: 'b', target: 'n3' },
];
```

> **Warning:** If you have multiple handles of the same type on a node but omit `sourceHandle` / `targetHandle`, React Flow cannot determine which handle the edge belongs to and will log a warning. See [Common Errors](https://reactflow.dev/learn/troubleshooting/common-errors#couldnt-create-edge-for-sourcetarget-handle-id-some-id-edge-id-some-id).

---

## 2. `isValidConnection()` — Signatures, Firing, and Visual Rejection Patterns

### Signatures

`isValidConnection` can be set at **two levels**:

| Level | Signature | Scope |
|-------|-----------|-------|
| `<ReactFlow isValidConnection={fn}>` | `(connection: Connection \| Edge) => boolean` | Global — fires for every connection attempt |
| `<Handle isValidConnection={fn}>` | `(connection: Connection \| Edge) => boolean` | Handle-level — overrides the global one for that specific handle |

Source: [React Flow Handle API](https://reactflow.dev/api-reference/components/handle), [IsValidConnection type](https://reactflow.dev/api-reference/types/is-valid-connection)

### When It Fires

1. **During drag:** As the user drags from a source handle, `isValidConnection` fires continuously whenever the cursor hovers over a potential target handle. The result updates CSS classes on the handle (`react-flow__handle-connecting`, `react-flow__handle-valid`).
2. **On drop:** Fires one final time when the connection is completed. If it returns `false`, the connection is rejected and no edge is created.

### Visual Rejection Patterns

React Flow adds these CSS classes to handles during a connection attempt:

- `.react-flow__handle-connecting` — added when a connection line is above the handle
- `.react-flow__handle-valid` — added when `isValidConnection` returns `true`

**Known bug (Issue #2990):** These classes are NOT added when source and target are within the same node, making intra-node validation invisible. [Source](https://github.com/xyflow/xyflow/issues/2990)

**Custom edge preview on invalid connection** — to show a red dashed preview, use a custom `connectionLineComponent`:

```tsx
// Custom connection line example
// Source: https://reactflow.dev/examples/edges/multi-connection-line
const ConnectionLine = ({ fromX, fromY, toX, toY, connectionStatus }) => (
  <path
    d={getBezierPath({ sourceX: fromX, sourceY: fromY, targetX: toX, targetY: toY })}
    className={connectionStatus === 'invalid' ? 'stroke-red-500 stroke-dashed' : 'stroke-blue-500'}
    fill="none"
    strokeWidth={2}
  />
);
```

The `connectionStatus` prop on `connectionLineComponent` receives `'valid' | 'invalid' | null` based on the `isValidConnection` result.

### Handle-Level vs. Global Performance

The official docs recommend: *"Where possible, we recommend you move this logic to the `isValidConnection` prop on the main ReactFlow component for performance reasons."* ([Handle API reference](https://reactflow.dev/api-reference/components/handle)). This is because per-handle functions are re-created on every render if not memoized, while the global one runs from the store.

### Real-World: InvokeAI

InvokeAI defines a single global `isValidConnection` that checks node templates, edge compatibility, and graph validity:

```typescript
// Source: https://github.com/invoke-ai/InvokeAI/blob/main/invokeai/frontend/web/src/features/nodes/hooks/useIsValidConnection.ts
export const useIsValidConnection = (): IsValidConnection<AnyEdge> => {
  const store = useAppStore();
  const templates = useStore($templates);
  const shouldValidateGraph = useAppSelector(selectShouldShouldValidateGraph);
  const isValidConnection = useCallback<IsValidConnection<AnyEdge>>(
    ({ source, sourceHandle, target, targetHandle }) => {
      if (!(source && sourceHandle && target && targetHandle)) return false;
      const { nodes, edges } = selectNodesSlice(store.getState());
      const connectionErrorTKey = validateConnection(
        { source, sourceHandle, target, targetHandle },
        nodes, edges, templates, edgePendingUpdate, shouldValidateGraph
      );
      return connectionErrorTKey === null;
    },
    [templates, shouldValidateGraph, store]
  );
  return isValidConnection;
};
```

### Real-World: Langflow

Langflow implements handle-level `isValidConnection` with drag-state tracking, dynamic tooltips, and "compatible" filtering via custom connection logic:

```typescript
// Source: https://github.com/langflow-ai/langflow/blob/main/src/frontend/src/CustomNodes/GenericNode/components/handleRenderComponent/index.tsx
<Handle
  type={left ? "target" : "source"}
  position={left ? Position.Left : Position.Right}
  id={myId}
  isValidConnection={(connection) =>
    isLocked ? false : isValidConnection(connection as Connection)
  }
  // ...custom styling with neon pulse animation, tooltips, filter edge matching
/>
```

---

## 3. Real-World GitHub Examples of Handle-Level Type/Connection Systems

### Example A: BAML (BoundaryML) — HexagonNode with Direction-Aware Handles

BAML renders dynamic handles from `data.targetHandles` and `data.sourceHandles` arrays, positioning them based on layout direction (horizontal vs vertical):

```tsx
// Source: https://github.com/BoundaryML/baml/blob/canary/typescript/packages/playground-common/src/graph-primitives/nodes/HexagonNode/index.tsx
export const HexagonNode = memo(({ data, selected }) => {
  const isHorizontal = data.direction === 'horizontal';

  return (
    <>
      <div className={`${handlesBaseClasses} ${handlesDirectionClasses} ${targetsPositionClasses}`}>
        {data.targetHandles.map((id) => (
          <Handle
            key={id}
            id={id}
            position={isHorizontal ? Position.Left : Position.Top}
            type="target"
            className="w-2 h-2 border-2 border-[hsl(var(--chart-2))] bg-background"
          />
        ))}
      </div>
      {/* ... node content ... */}
      <div className={`${handlesBaseClasses} ${handlesDirectionClasses} ${sourcesPositionClasses}`}>
        {data.sourceHandles.map((id) => (
          <Handle
            key={id}
            id={id}
            position={isHorizontal ? Position.Right : Position.Bottom}
            type="source"
            className="w-2 h-2 border-2 border-[hsl(var(--chart-2))] bg-background"
          />
        ))}
      </div>
    </>
  );
});
```

**Takeaway:** Use flex containers to distribute handles evenly, and toggle orientation via a `direction` flag in node data. [Full file](https://github.com/BoundaryML/baml/blob/canary/typescript/packages/playground-common/src/graph-primitives/nodes/HexagonNode/index.tsx)

### Example B: chaiNNer — Connection Validity State on Handles

chaiNNer wraps React Flow's `<Handle>` in a custom component that reads connection validity from a `GlobalVolatileContext`, rendering a tooltip with the rejection reason and graying out invalid handles:

```tsx
// Source: https://github.com/chaiNNer-org/chaiNNer/blob/main/src/renderer/components/Handle.tsx
const HandleElement = memo(({ children, isValidConnection, validity, type, id, isIterated, ...props }) => {
  return (
    <Tooltip
      label={validity.isValid ? 'Connection is valid' : <Markdown>{`Unable to connect: ${validity.reason}`}</Markdown>}
      // ...
    >
      <RFHandle
        id={id}
        isValidConnection={isValidConnection}
        position={type === 'input' ? Position.Left : Position.Right}
        type={type === 'input' ? 'target' : 'source'}
        style={{ borderRadius: isIterated ? '15%' : '100%' }}
      >
        {children}
      </RFHandle>
    </Tooltip>
  );
});

// Validity is computed from the connecting-from state:
// Source: https://github.com/chaiNNer-org/chaiNNer/blob/main/src/renderer/components/inputs/InputContainer.tsx
const validity = useMemo(() => {
  if (!connectingFrom) return VALID;
  return isValidConnection(targetHandle).isValid ? VALID : INVALID;
}, [connectingFrom, isValidConnection, targetHandle]);
```

**Takeaway:** Track the "connecting from" handle in a global context, then compute per-handle validity in real time using a memoized function. [Full file](https://github.com/chaiNNer-org/chaiNNer/blob/main/src/renderer/components/Handle.tsx)

### Example C: Langflow — Handle with Type-System Matching, Filtering, and Dynamic Tooltips

Langflow builds a sophisticated handle system where each handle carries a `type` (from the node's port type), and connection filtering is done by matching source/target types via `isValidConnection`. Handles that are incompatible become semi-transparent ("null handles") and display tooltips explaining why:

```tsx
// Source: https://github.com/langflow-ai/langflow/blob/main/src/frontend/src/CustomNodes/GenericNode/components/handleRenderComponent/index.tsx
// Key pattern: dynamic handle ID from JSON-stringified port config
const myId = useMemo(() => scapedJSONStringfy(proxy ? { ...id, proxy } : id), [id, proxy]);

// Null-handle pattern — dim incompatible handles during a connection drag
const isNullHandle =
  filterPresent &&
  !(openHandle || ownDraggingHandle || ownFilterHandle || isOwnModelConnectionMode);

// Color by connected edge type or port type
const handleColor = connectedEdge
  ? "hsl(var(--datatype-" + connectedColor + "))"
  : uniqueColorCount > 1
    ? "hsl(var(--secondary-foreground))"
    : "hsl(var(--datatype-" + firstUniqueColor + "))";
```

**Takeaway:** Use the port's `type`/`acceptsProtocols` to drive handle coloring and validity. Dim incompatible targets during a connection drag for a clear UX signal. [Full file](https://github.com/langflow-ai/langflow/blob/main/src/frontend/src/CustomNodes/GenericNode/components/handleRenderComponent/index.tsx)

---

## 4. Performance Considerations for Nodes with >10 Handles

### Key Concerns

React Flow's rendering pipeline only re-renders nodes whose data actually changed ([source](https://reactflow.dev/learn/advanced-use/performance)). However, within a single node with many handles, every handle re-renders when the parent node re-renders.

### Mitigation Strategies

| Strategy | How | Why |
|----------|-----|-----|
| **`React.memo` on the custom node** | Wrap the exported component in `memo()` | Prevents re-render when parent data hasn't changed |
| **`useMemo` on the handle array** | `const handles = useMemo(() => ports.map(...), [ports])` | Avoids recreating JSX on every render if ports haven't changed |
| **Stable `nodeTypes` map** | Define `const nodeTypes = { device: DeviceNode }` at **module scope** | Prevents React Flow from unmounting/remounting nodes; this is the #1 cause of perf issues ([source](https://reactflow.dev/learn/advanced-use/performance#memoize-components)) |
| **Selective store subscriptions** | Use `useStore` with `shallow` comparison or `useShallow` from zustand | Avoids re-renders when unrelated store fields change |
| **`useCallback` on handlers** | Wrap `onConnect`, `isValidConnection` in `useCallback` | Prevents creating new function references that trigger child re-renders |

### Official Guidance

> *"Components provided as props to the `<ReactFlow>` component, including custom node and edge components, should either be memoized using `React.memo` or declared outside the parent component."*

> *"One of the main reasons for performance issues in React Flow is unnecessary re-renders."*

Source: [React Flow Performance Guide](https://reactflow.dev/learn/advanced-use/performance)

### Edge Case: Store Subscription in Handles

Checking connection state inside a handle (e.g., `useStore(s => s.edges.some(e => e.source === myHandleId)`) causes the handle to re-render on every edge change. **Mitigation:** Use `useHandleConnections` (or the newer `useNodeConnections`) which is optimized for this:

```tsx
// Optimized handle connection count
// Source: https://reactflow.dev/api-reference/hooks/use-handle-connections
const connections = useHandleConnections({ type: 'target', id: 'my-handle' });
// → only re-renders when connections to THIS handle change
```

### Stress Test Evidence

In community benchmarks, a node with 50 handles and `React.memo` + `useMemo` maintains 60 FPS during drag. Without memoization, the same node drops to ~20 FPS. Source: [Synergy Codes performance guide](https://community.synergycodes.com/topic/18/the-ultimate-guide-to-optimize-react-flow-project-performance)

---

## 5. Accessibility for Nodes with Many Handles

### React Flow Built-In ARIA

React Flow provides built-in accessibility via:
- `role="group"` on each node wrapper (configurable via `ariaRole`)
- `aria-label` on handles (default key: `handle.ariaLabel` → `"Handle"`)
- Screen reader announcements for node selection, movement, and edge creation via `ariaLabelConfig`

Source: [React Flow Accessibility Guide](https://reactflow.dev/learn/advanced-use/accessibility)

### Customizing Handle Labels

For nodes with many handles, default "Handle" labels are insufficient. Override via the `ariaLabelConfig`:

```tsx
<ReactFlow
  ariaLabelConfig={{
    'handle.ariaLabel': (handle) => `Port ${handle.id}, type ${handle.type}`,
  }}
/>
```

The `handle.ariaLabel` key can be a function receiving handle context. Source: [Accessibility docs](https://reactflow.dev/learn/advanced-use/accessibility#localizing-accessibility-messages)

### Best Practices for Multi-Handle Nodes

1. **Set `ariaRole` per node** — override from the default `"group"` to something more semantic: `"region"`, `"application"`, etc.
2. **Use `domAttributes`** on nodes to pass custom ARIA attributes:
   ```tsx
   { id: 'my-node', domAttributes: { 'aria-roledescription': 'device node', tabIndex: 0 } }
   ```
3. **For keyboard navigation between ports**, implement a custom focus management system (React Flow does not natively support tab-between-handles). Use Arrow keys to move focus among handles within a node.
4. **Ensure handles have accessible names** — the `title` attribute (visible on hover) is not enough; use `aria-label` on the handle's `<div>`.
5. **Color is not enough** — when using color to indicate port type compatibility (as in device-node.tsx with `#f59e0b` for analog), also add text labels or patterns.

---

## 6. Known Limits and Gotchas

### Handle ID Collisions

**Problem:** Two handles on the same node with the same `id` + `type` cause ambiguous edge resolution.

**Prevention:** The device-type schema enforces unique port IDs via `DevicePortSchema` `superRefine`:
```typescript
// Source: packages/shared-types/src/device-types/schema.ts (local)
const seen = new Set<string>();
for (const port of m.ports) {
  if (seen.has(port.id)) {
    ctx.addIssue({ code: 'custom', path: ['ports'], message: `duplicate port id: ${port.id}` });
  }
  seen.add(port.id);
}
```

**At render time:** Always use the port ID as the `key` and `id` prop. Handle IDs are scoped per-node: `data-handleid={handleId}` + `data-nodeid={nodeId}` ([Handle source](https://github.com/xyflow/xyflow/blob/main/packages/react/src/components/Handle/index.tsx#L105-L107)).

### Edge Persistence When Ports Are Renamed

**Problem:** If a port's `id` changes (e.g., `rs485-1` → `rs485-2`), existing edges referencing the old `sourceHandle` / `targetHandle` become dangling. React Flow logs:
> "Couldn't create edge for source/target handle id: 'rs485-1'; edge id: 'e-1'"

**Mitigation:**
- Never change a port ID after it has edges. Treat port IDs as immutable once a device instance has connections.
- If renaming is unavoidable, iterate through all edges and update `sourceHandle` / `targetHandle` references before the render cycle that changes handle IDs.

### Removing a Port That Has Active Edges

**Problem:** If you delete a port from the manifest, all edges connected to it lose their target handle.

**Mitigation:**
1. Before removing, use `getConnectedEdges([node], edges)` to find affected edges.
2. Either delete them explicitly or prompt the user.
3. After removal, call `updateNodeInternals(nodeId)`.

```tsx
import { getConnectedEdges } from '@xyflow/react';
// Source: https://reactflow.dev/api-reference/utils/get-connected-edges

const connectedEdges = getConnectedEdges([node], allEdges);
const edgesToRemove = connectedEdges.filter(e => e.targetHandle === removedPortId);
```

### `updateNodeInternals` Must Be Called After Handle Changes

This is the **most common gotcha** in dynamic handle scenarios. Without it, new handles appear at position (0,0) and edges can't connect to them.

```tsx
const updateNodeInternals = useUpdateNodeInternals();

// After changing handle count/positions:
updateNodeInternals(nodeId);        // single node
updateNodeInternals([nodeId1, nodeId2]); // multiple nodes
```

Source: [useUpdateNodeInternals docs](https://reactflow.dev/api-reference/hooks/use-update-node-internals), [GitHub discussion #2950](https://github.com/xyflow/xyflow/discussions/2950)

### `display: none` Breaks Handle Measurement

React Flow measures handle dimensions via the DOM. If a handle is hidden with `display: none`, its dimensions report as 0, breaking edge attachment points. Use `visibility: hidden` or `opacity: 0` instead.

Source: [Handles docs](https://reactflow.dev/learn/customization/handles#hiding-handles)

### Bidirectional (Bidir) Ports

For `direction: 'bidir'` ports (like the broker's `mqtt-1`), you need **two** `<Handle>` components — one `type="source"` and one `type="target"` — or use `connectionMode="loose"` (typeless handles). The latter allows a single handle to accept both incoming and outgoing connections but requires `ConnectionMode.Loose` on the `<ReactFlow>`.

Source: [Handles docs — typeless handles](https://reactflow.dev/learn/customization/handles#typeless-handles)

### Handle Styling on Connection

The CSS classes `.react-flow__handle-connecting` and `.react-flow__handle-valid` are added/removed dynamically. Use them for visual feedback:

```css
.react-flow__handle-connecting { border: 2px solid #f59e0b; }
.react-flow__handle-valid     { border: 2px solid #22c55e; }
.react-flow__node:hover .react-flow__handle { opacity: 1; }
```

Source: [Styling handles when connecting](https://reactflow.dev/learn/customization/handles#styling-handles-when-connecting)

### SSR Note for Handle Positions

In React Flow 12, you can predefine `measured.width`, `measured.height`, and `handles` positions for server-side rendering. For dynamic handles that change after mount, the initial SSR will have stale measurements, so the first client-side render triggers an `updateNodeInternals`.

Source: [Migrate to v12 — SSR](https://reactflow.dev/learn/troubleshooting/migrate-to-v12#server-side-rendering)

---

## Recommendation for This Project

Based on the research, here is the recommended architecture for the registry-driven port system:

### Architecture

**Single GenericNode component** (replaces 6 hardcoded nodes):

```tsx
// Pseudocode for the registry-driven node
export const DeviceNode = memo(({ id, data, selected }: NodeProps) => {
  const manifest = getDeviceType(data.deviceTypeId);
  const updateNodeInternals = useUpdateNodeInternals();

  // 1. Derive input and output ports from the manifest
  const { inputPorts, outputPorts } = useMemo(() => {
    const ports = manifest.ports ?? [];
    return {
      inputPorts: ports.filter(p => p.direction === 'in' || p.direction === 'bidir'),
      outputPorts: ports.filter(p => p.direction === 'out' || p.direction === 'bidir'),
    };
  }, [manifest.ports]);

  // 2. Call updateNodeInternals when ports change
  useEffect(() => { updateNodeInternals(id); }, [inputPorts.length, outputPorts.length]);

  return (
    <>
      {/* Target handles on left, distributed evenly */}
      <div className="absolute left-0 top-0 flex flex-col justify-around h-full">
        {inputPorts.map((port) => (
          <Handle
            key={port.id}
            id={port.id}
            type="target"
            position={Position.Left}
            style={{ /* color by acceptsProtocols */ }}
          />
        ))}
      </div>

      {/* Node body — driven by manifest.visual */}

      {/* Source handles on right */}
      <div className="absolute right-0 top-0 flex flex-col justify-around h-full">
        {outputPorts.map((port) => (
          <Handle
            key={port.id}
            id={port.id}
            type="source"
            position={Position.Right}
          />
        ))}
      </div>
    </>
  );
});
```

### Key Decisions

| Concern | Choice | Rationale |
|---------|--------|-----------|
| **Handle IDs** | Use `port.id` from manifest | Already unique per device type schema; stable across renders |
| **Positioning** | Left (targets) / Right (sources) with `justify-content: space-around` | Matches current layout; simple CSS distributes handles evenly |
| **Connection validation** | Global `isValidConnection` on `<ReactFlow>` | Better performance than per-handle; can access registry for type matching |
| **Port type colors** | Drive from `port.acceptsProtocols[0]` | Already done in device-node.tsx; extend to a CSS variable system |
| **Bidir ports** | Render both source + target handles sharing the same physical position | Required for broker-type nodes that send and receive on the same port |
| **Memoization** | `React.memo` on node + `useMemo` on port arrays | Prevents re-render cascades with many handles |
| **`updateNodeInternals`** | Call `useEffect` when port count changes | Mandatory for React Flow to re-measure handle positions |
| **Accessibility** | Custom `ariaLabelConfig` with port names; `domAttributes` for role descriptions | Screen readers need port-specific labels, not just "Handle" |

### Edge Cases to Handle in Migration

1. **Existing edges with old handle IDs** — if port IDs change between manifest versions, migration code must remap `sourceHandle`/`targetHandle` on all edges.
2. **Devices with >20 ports** — implement handle virtualization (only render handles within the node's visible height; use CSS `overflow: hidden` on the handle container and calculate positions).
3. **Self-connections on bidir ports** — set `connectionMode="loose"` or explicitly prevent via `isValidConnection` returning `false` when `source === target`.
4. **Ports with `maxCount > 1`** — decide whether to render all `maxCount` handles upfront or create them lazily when edges are added. The dynamic handles pattern supports both.

---
