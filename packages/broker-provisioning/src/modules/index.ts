/**
 * Side-effect aggregator — importing this module registers all broker provisioning
 * modules with the provisioning kernel registry.
 *
 * Usage:
 *   import '@controlai-web/broker-provisioning/modules'; // registers all
 *   import '@controlai-web/broker-provisioning';          // also registers via src/index.ts
 */

import { register } from '@controlai-web/provisioning-kernel';

import MqttEmqxModule from './mqtt-emqx/index';
import MqttMosquittoModule from './mqtt-mosquitto/index';
import KafkaModule from './kafka/index';

// Register all modules — duplicate registration throws (enforced by the kernel).
// Import order determines the catalog ordering but has no functional impact.
register(MqttEmqxModule);
register(MqttMosquittoModule);
register(KafkaModule);
