/**
 * Reusable ECS orchestration helper for broker provisioning.
 *
 * This helper is a NEW wrapper that does NOT change the existing
 * `Ec2ContainerProvisioner` daemon-path signatures in `packages/api`.
 * The daemon-path functions remain untouched and are tested separately.
 */

import crypto from 'node:crypto';
import {
  ECSClient,
  RegisterTaskDefinitionCommand,
  CreateServiceCommand,
  UpdateServiceCommand,
  DeleteServiceCommand,
  DescribeServicesCommand,
  DescribeTasksCommand,
  ListTasksCommand,
  DeregisterTaskDefinitionCommand,
  type ContainerDefinition,
  type KeyValuePair,
  type Secret,
} from '@aws-sdk/client-ecs';
import {
  ElasticLoadBalancingV2Client,
  CreateTargetGroupCommand,
  DeleteTargetGroupCommand,
  RegisterTargetsCommand,
  DeregisterTargetsCommand,
  type TargetDescription,
} from '@aws-sdk/client-elastic-load-balancing-v2';
import {
  SecretsManagerClient,
  CreateSecretCommand,
  UpdateSecretCommand,
  DeleteSecretCommand,
  GetSecretValueCommand,
} from '@aws-sdk/client-secrets-manager';

export interface EcsConfig {
  region: string;
  accountId: string;
  cluster: string;
  taskRoleArn: string;
  executionRoleArn: string;
  securityGroupId: string;
  subnets: string[];
  secretsKmsKeyArn: string;
  logGroup: string;
  /** ARN of the NLB listener for port 1883 */
  mqttListenerArn: string;
  /** ARN of the NLB listener for port 8883 */
  mqttsListenerArn: string;
  /** VPC id — required for NLB target group creation */
  vpcId: string;
}

export interface RegisterTaskDefInput {
  family: string;
  cpu: string;
  memory: string;
  containerDefinitions: ContainerDefinition[];
  secrets?: Secret[];
  environment?: KeyValuePair[];
}

export interface CreateBrokerServiceInput {
  serviceName: string;
  taskDefinitionArn: string;
  desiredCount?: number;
}

export interface NlbTargetGroupResult {
  targetGroupArn: string;
}

// ---------------------------------------------------------------------------
// Client factories — lazy singletons scoped to the module
// ---------------------------------------------------------------------------
let _ecs: ECSClient | undefined;
let _elbv2: ElasticLoadBalancingV2Client | undefined;
let _sm: SecretsManagerClient | undefined;

export function getEcsClient(region: string): ECSClient {
  return (_ecs ??= new ECSClient({ region }));
}

export function getElbv2Client(region: string): ElasticLoadBalancingV2Client {
  return (_elbv2 ??= new ElasticLoadBalancingV2Client({ region }));
}

export function getSmClient(region: string): SecretsManagerClient {
  return (_sm ??= new SecretsManagerClient({ region }));
}

/** Reset singletons — test-only */
export function __resetEcsHelperClientsForTests(): void {
  _ecs = undefined;
  _elbv2 = undefined;
  _sm = undefined;
}

// ---------------------------------------------------------------------------
// Task definition
// ---------------------------------------------------------------------------

export async function registerTaskDef(
  cfg: EcsConfig,
  input: RegisterTaskDefInput,
): Promise<string> {
  const ecs = getEcsClient(cfg.region);
  // Merge task-level secrets into each container definition so they are available as env vars.
  // ECS secrets (valueFrom) inject the Secrets Manager value as an environment variable at
  // container startup; callers can then reference $EMQX_LISTENER_SSL_DEFAULT_SSL_OPTIONS__CERTFILE etc.
  const containerDefs = input.secrets && input.secrets.length > 0
    ? input.containerDefinitions.map((cd) => ({
        ...cd,
        secrets: [...(cd.secrets ?? []), ...input.secrets!],
      }))
    : input.containerDefinitions;

  const resp = await ecs.send(
    new RegisterTaskDefinitionCommand({
      family: input.family,
      networkMode: 'bridge',
      requiresCompatibilities: ['EC2'],
      cpu: input.cpu,
      memory: input.memory,
      taskRoleArn: cfg.taskRoleArn,
      executionRoleArn: cfg.executionRoleArn,
      containerDefinitions: containerDefs,
    }),
  );
  const arn = resp.taskDefinition?.taskDefinitionArn;
  if (!arn) throw new Error('ECS RegisterTaskDefinition did not return an ARN');
  return arn;
}

export async function deregisterTaskDef(cfg: EcsConfig, taskDefArn: string): Promise<void> {
  const ecs = getEcsClient(cfg.region);
  await ecs.send(new DeregisterTaskDefinitionCommand({ taskDefinition: taskDefArn }));
}

// ---------------------------------------------------------------------------
// ECS Service CRUD
// ---------------------------------------------------------------------------

export async function createEcsService(
  cfg: EcsConfig,
  input: CreateBrokerServiceInput,
): Promise<void> {
  const ecs = getEcsClient(cfg.region);
  await ecs.send(
    new CreateServiceCommand({
      cluster: cfg.cluster,
      serviceName: input.serviceName,
      taskDefinition: input.taskDefinitionArn,
      desiredCount: input.desiredCount ?? 1,
      launchType: 'EC2',
      capacityProviderStrategy: [{ capacityProvider: 'controlai-daemons-cp', weight: 1 }],
      placementStrategy: [{ type: 'binpack', field: 'memory' }],
    }),
  );
}

export async function scaleEcsService(
  cfg: EcsConfig,
  serviceName: string,
  desiredCount: number,
): Promise<void> {
  const ecs = getEcsClient(cfg.region);
  await ecs.send(
    new UpdateServiceCommand({
      cluster: cfg.cluster,
      service: serviceName,
      desiredCount,
    }),
  );
}

export async function deleteEcsService(cfg: EcsConfig, serviceName: string): Promise<void> {
  const ecs = getEcsClient(cfg.region);
  // Must scale to 0 before force-delete
  try {
    await scaleEcsService(cfg, serviceName, 0);
  } catch {
    // ignore if service doesn't exist
  }
  await ecs.send(
    new DeleteServiceCommand({
      cluster: cfg.cluster,
      service: serviceName,
      force: true,
    }),
  );
}

export interface ServiceStatus {
  runningCount: number;
  desiredCount: number;
  lastStatus?: string;
  taskArn?: string;
}

export async function describeEcsService(
  cfg: EcsConfig,
  serviceName: string,
): Promise<ServiceStatus | null> {
  const ecs = getEcsClient(cfg.region);
  const resp = await ecs.send(
    new DescribeServicesCommand({ cluster: cfg.cluster, services: [serviceName] }),
  );
  const svc = resp.services?.[0];
  if (!svc || svc.status === 'INACTIVE') return null;

  // Fetch the first running task ARN for this service (if any)
  let taskArn: string | undefined;
  try {
    // List tasks that are RUNNING in this service
    const listResp = await ecs.send(
      new ListTasksCommand({
        cluster: cfg.cluster,
        serviceName,
        desiredStatus: 'RUNNING',
      }),
    );
    const taskArns = listResp.taskArns ?? [];
    if (taskArns.length > 0) {
      // Describe to get the full task ARN (ListTasks already returns ARNs)
      taskArn = taskArns[0];
    }
  } catch {
    // Non-fatal — service status is still useful without task ARN
  }

  return {
    runningCount: svc.runningCount ?? 0,
    desiredCount: svc.desiredCount ?? 0,
    lastStatus: svc.status,
    taskArn,
  };
}

// ---------------------------------------------------------------------------
// NLB target groups
// ---------------------------------------------------------------------------

export async function createNlbTargetGroup(
  cfg: EcsConfig,
  name: string,
  port: number,
): Promise<string> {
  const elbv2 = getElbv2Client(cfg.region);
  const resp = await elbv2.send(
    new CreateTargetGroupCommand({
      Name: name.slice(0, 32), // max 32 chars
      Protocol: 'TCP',
      Port: port,
      VpcId: cfg.vpcId,
      TargetType: 'instance',
      HealthCheckProtocol: 'TCP',
      HealthCheckPort: String(port),
    }),
  );
  const tg = resp.TargetGroups?.[0];
  if (!tg?.TargetGroupArn) throw new Error('CreateTargetGroup did not return an ARN');
  return tg.TargetGroupArn;
}

export async function deleteNlbTargetGroup(cfg: EcsConfig, targetGroupArn: string): Promise<void> {
  const elbv2 = getElbv2Client(cfg.region);
  await elbv2.send(new DeleteTargetGroupCommand({ TargetGroupArn: targetGroupArn }));
}

export async function registerNlbTarget(
  cfg: EcsConfig,
  targetGroupArn: string,
  instanceId: string,
  port: number,
): Promise<void> {
  const elbv2 = getElbv2Client(cfg.region);
  const target: TargetDescription = { Id: instanceId, Port: port };
  await elbv2.send(new RegisterTargetsCommand({ TargetGroupArn: targetGroupArn, Targets: [target] }));
}

export async function deregisterNlbTarget(
  cfg: EcsConfig,
  targetGroupArn: string,
  instanceId: string,
  port: number,
): Promise<void> {
  const elbv2 = getElbv2Client(cfg.region);
  const target: TargetDescription = { Id: instanceId, Port: port };
  await elbv2.send(
    new DeregisterTargetsCommand({ TargetGroupArn: targetGroupArn, Targets: [target] }),
  );
}

// ---------------------------------------------------------------------------
// Secrets Manager helpers
// ---------------------------------------------------------------------------

export interface TlsMaterial {
  cert: string;
  key: string;
  ca: string;
}

export async function storeTlsSecret(
  cfg: EcsConfig,
  secretName: string,
  tls: TlsMaterial,
): Promise<string> {
  const sm = getSmClient(cfg.region);
  const secretValue = JSON.stringify(tls);
  try {
    const resp = await sm.send(
      new CreateSecretCommand({
        Name: secretName,
        SecretString: secretValue,
        KmsKeyId: cfg.secretsKmsKeyArn,
      }),
    );
    if (!resp.ARN) throw new Error('CreateSecret did not return an ARN');
    return resp.ARN;
  } catch (err) {
    if ((err as { name?: string }).name === 'ResourceExistsException') {
      await sm.send(new UpdateSecretCommand({ SecretId: secretName, SecretString: secretValue }));
      return `arn:aws:secretsmanager:${cfg.region}:${cfg.accountId}:secret:${secretName}`;
    }
    throw err;
  }
}

export async function retrieveTlsSecret(cfg: EcsConfig, secretArn: string): Promise<TlsMaterial> {
  const sm = getSmClient(cfg.region);
  const resp = await sm.send(new GetSecretValueCommand({ SecretId: secretArn }));
  if (!resp.SecretString) throw new Error(`Secret ${secretArn} has no string value`);
  return JSON.parse(resp.SecretString) as TlsMaterial;
}

export async function deleteSecret(cfg: EcsConfig, secretArn: string): Promise<void> {
  const sm = getSmClient(cfg.region);
  try {
    await sm.send(new DeleteSecretCommand({ SecretId: secretArn, ForceDeleteWithoutRecovery: true }));
  } catch (err) {
    if ((err as { name?: string }).name === 'ResourceNotFoundException') return;
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

export function generateInstanceId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}
