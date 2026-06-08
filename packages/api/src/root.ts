import { router } from './trpc';
import { orgRouter } from './routers/org';
import { projectRouter } from './routers/project';
import { siteRouter } from './routers/site';
import { brokerRouter } from './routers/broker';
import { instanceRouter } from './routers/instance';
import { auditRouter } from './routers/audit';
import { nodeConfigRouter } from './routers/nodeConfig';
import { applyRouter } from './routers/apply';
import { streamRouter } from './routers/stream';
import { telemetryRouter } from './routers/telemetry';
import { dashboardRouter } from './routers/dashboard';
import { gatewayRouter } from './routers/gateway';
import { deviceRouter } from './routers/device';
import { adminRouter } from './routers/admin';
import { floorPlanRouter } from './routers/floorPlan';
import { buildingRouter } from './routers/building';
import { devicePlacementRouter } from './routers/devicePlacement';
import { projectDashboardRouter } from './routers/projectDashboard';
import { systemDefaultsRouter } from './routers/systemDefaults';
import { incomingDeviceRouter } from './routers/incomingDevice';
import { deviceTypeRouter } from './routers/deviceType';
import { provisioningRouter } from './routers/provisioning';

export const appRouter = router({
  org: orgRouter,
  project: projectRouter,
  site: siteRouter,
  broker: brokerRouter,
  floorPlan: floorPlanRouter,
  building: buildingRouter,
  devicePlacement: devicePlacementRouter,
  projectDashboard: projectDashboardRouter,
  // Backward compatibility: retain siteGroup namespace as an alias of site.
  siteGroup: siteRouter,
  instance: instanceRouter,
  audit: auditRouter,
  nodeConfig: nodeConfigRouter,
  provision: applyRouter,
  stream: streamRouter,
  telemetry: telemetryRouter,
  dashboard: dashboardRouter,
  gateway: gatewayRouter,
  device: deviceRouter,
  admin: adminRouter,
  systemDefaults: systemDefaultsRouter,
  incomingDevice: incomingDeviceRouter,
  deviceType: deviceTypeRouter,
  provisioning: provisioningRouter,
});

export type AppRouter = typeof appRouter;
