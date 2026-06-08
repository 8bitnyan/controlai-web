/**
 * @controlai-web/broker-provisioning
 *
 * Broker provisioning library built on `@controlai-web/provisioning-kernel`.
 * Importing this package registers all broker modules with the kernel registry.
 *
 * Modules registered:
 *  - mqtt/emqx     — fully implemented (EMQX 5.x on ECS + NLB)
 *  - mqtt/mosquitto — stub (NOT_IMPLEMENTED)
 *  - kafka         — stub (NOT_IMPLEMENTED)
 */

// Side-effect: register all modules
import './modules/index';

// Re-export module schemas for consumers that need to validate config
export { EmqxConfigSchema } from './modules/mqtt-emqx/index';
export type { EmqxConfig } from './modules/mqtt-emqx/index';

export { MosquittoConfigSchema } from './modules/mqtt-mosquitto/index';
export type { MosquittoConfig } from './modules/mqtt-mosquitto/index';

export { KafkaConfigSchema } from './modules/kafka/index';
export type { KafkaConfig } from './modules/kafka/index';

// Re-export REST client for direct usage (e.g. admin tools)
export { makeEmqxClient, EmqxRestClient } from './lib/emqx-rest';
export type { EmqxClientConfig, MqttUser, AclRule } from './lib/emqx-rest';

// Re-export ECS helper utilities (for testing + the tRPC router)
export { generateInstanceId } from './lib/ecs-helper';
