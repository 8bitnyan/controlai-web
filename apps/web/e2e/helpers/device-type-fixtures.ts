import { expect, type Page, type APIRequestContext } from '@playwright/test';

type DeviceTypeSeedInput = {
  id: string;
  displayName: string;
  manufacturer: string;
  model: string;
  category?: 'sensor' | 'gateway' | 'broker' | 'ingest' | 'tsdb' | 'monitoring';
  ports?: Array<{
    id: string;
    direction: 'in' | 'out' | 'bidir';
    portType: string;
    maxCount: number;
    provides?: string[];
    accepts?: string[];
  }>;
};

const BOOTSTRAP_URL = process.env.TEST_BOOTSTRAP;

function requireBootstrapUrl(): string {
  expect(BOOTSTRAP_URL, 'TEST_BOOTSTRAP must be configured for fixture seeding').toBeTruthy();
  return BOOTSTRAP_URL!;
}

async function postBootstrap(request: APIRequestContext, body: Record<string, unknown>) {
  const response = await request.post(requireBootstrapUrl(), { data: body });
  expect(response.ok(), `bootstrap request failed: ${response.status()} ${response.statusText()}`).toBeTruthy();
  return response;
}

export async function seedDeviceType(request: APIRequestContext, input: DeviceTypeSeedInput) {
  await postBootstrap(request, { action: 'seedDeviceType', payload: input });
}

export async function seedDeviceWithType(
  request: APIRequestContext,
  input: DeviceTypeSeedInput & { deviceKey?: string; name?: string }
) {
  await postBootstrap(request, { action: 'seedDeviceWithType', payload: input });
}

export async function bumpDeviceTypeVersion(
  request: APIRequestContext,
  input: { id: string; mutate?: 'non-breaking-display-name' | 'remove-port' | 'rename-port'; changeNote?: string }
) {
  await postBootstrap(request, { action: 'bumpDeviceTypeVersion', payload: input });
}

export async function ensureSystemAdminSession(page: Page) {
  testBootstrapSkipIfMissing();
  await page.goto('/admin/device-types');
}

export function testBootstrapSkipIfMissing() {
  if (!BOOTSTRAP_URL) {
    return {
      skip: true,
      reason: 'TEST_BOOTSTRAP not configured for e2e bootstrap seeding',
    };
  }
  return { skip: false as const };
}
