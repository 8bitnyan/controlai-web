#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import { DnsStack } from '../lib/dns-stack';
import { EcsStack } from '../lib/ecs-stack';
import { IngressStack } from '../lib/ingress-stack';
import { MonitoringStack } from '../lib/monitoring-stack';
import { NetworkStack } from '../lib/network-stack';

const app = new cdk.App();
const env = {
  account: process.env.CDK_DEFAULT_ACCOUNT,
  region: 'ap-northeast-2',
};

const networkStack = new NetworkStack(app, 'controlai-network', { env });

const ecsStack = new EcsStack(app, 'controlai-ecs', {
  env,
  vpc: networkStack.vpc,
});

const dnsStack = new DnsStack(app, 'controlai-dns', { env });

const ingressStack = new IngressStack(app, 'controlai-ingress', {
  env,
  vpc: networkStack.vpc,
  certificate: dnsStack.cert,
  hostedZone: dnsStack.hostedZone,
  cluster: ecsStack.cluster,
  daemonSg: ecsStack.daemonSg,
});

new MonitoringStack(app, 'controlai-monitoring', {
  env,
  cluster: ecsStack.cluster,
  alb: ingressStack.alb,
});

new ssm.StringParameter(ingressStack, 'EcsClusterNameParam', {
  parameterName: '/controlai/infra/ECS_CLUSTER_NAME',
  stringValue: ecsStack.cluster.clusterName,
});

new ssm.StringParameter(ingressStack, 'EcsTaskRoleArnParam', {
  parameterName: '/controlai/infra/ECS_TASK_ROLE_ARN',
  stringValue: ecsStack.taskRole.roleArn,
});

new ssm.StringParameter(ingressStack, 'EcsExecutionRoleArnParam', {
  parameterName: '/controlai/infra/ECS_EXECUTION_ROLE_ARN',
  stringValue: ecsStack.executionRole.roleArn,
});

new ssm.StringParameter(ingressStack, 'EcsSecurityGroupIdParam', {
  parameterName: '/controlai/infra/ECS_SECURITY_GROUP_ID',
  stringValue: ecsStack.daemonSg.securityGroupId,
});

new ssm.StringParameter(ingressStack, 'EcsSubnetsParam', {
  parameterName: '/controlai/infra/ECS_SUBNETS',
  stringValue: cdk.Fn.join(
    ',',
    networkStack.vpc.privateSubnets.map((subnet) => subnet.subnetId),
  ),
});

new ssm.StringParameter(ingressStack, 'CaddyAdminEndpointParam', {
  parameterName: '/controlai/infra/CADDY_ADMIN_ENDPOINT',
  stringValue: ingressStack.caddyAdminEndpoint,
});

new ssm.StringParameter(ingressStack, 'SecretsKmsKeyArnParam', {
  parameterName: '/controlai/infra/SECRETS_KMS_KEY_ARN',
  stringValue: ecsStack.kmsKey.keyArn,
});

new ssm.StringParameter(ingressStack, 'DaemonLogGroupParam', {
  parameterName: '/controlai/infra/DAEMON_LOG_GROUP',
  stringValue: ecsStack.logGroup.logGroupName,
});

new ssm.StringParameter(ingressStack, 'CloudMapNamespaceIdParam', {
  parameterName: '/controlai/infra/CLOUD_MAP_NAMESPACE_ID',
  stringValue: ingressStack.cloudMapNamespaceId,
});

new ssm.StringParameter(ingressStack, 'CloudMapServiceIdParam', {
  parameterName: '/controlai/infra/CLOUD_MAP_SERVICE_ID',
  stringValue: ingressStack.cloudMapServiceId,
});

// ─── MQTT NLB SSM parameters ─────────────────────────────────────────────────
// Used by the broker-provisioning module to create per-broker target groups
// and to expose the NLB DNS name as the MQTT endpoint.
// Cost note: NLBs are billed per LCU-hour; the MQTT NLB is separate from the
// existing ALB so ALB costs are unchanged.

new ssm.StringParameter(ingressStack, 'MqttNlbArnParam', {
  parameterName: '/controlai/infra/MQTT_NLB_ARN',
  stringValue: ingressStack.mqttNlb.loadBalancerArn,
  description: 'ARN of the Network Load Balancer serving MQTT TCP traffic',
});

new ssm.StringParameter(ingressStack, 'MqttNlbDnsParam', {
  parameterName: '/controlai/infra/MQTT_NLB_DNS',
  stringValue: ingressStack.mqttNlb.loadBalancerDnsName,
  description: 'DNS name of the MQTT NLB (set MQTT_NLB_DNS env var to this value)',
});

new ssm.StringParameter(ingressStack, 'MqttListenerArnParam', {
  parameterName: '/controlai/infra/MQTT_NLB_LISTENER_1883_ARN',
  stringValue: ingressStack.mqttListenerArn,
  description: 'ARN of the NLB TCP listener on port 1883 (plain MQTT)',
});

new ssm.StringParameter(ingressStack, 'MqttsListenerArnParam', {
  parameterName: '/controlai/infra/MQTT_NLB_LISTENER_8883_ARN',
  stringValue: ingressStack.mqttsListenerArn,
  description: 'ARN of the NLB TCP listener on port 8883 (MQTT over TLS)',
});

app.synth();
