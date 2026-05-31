export const setup = {
  'setup.title': 'Name your organisation',
  'setup.orgName.label': 'Organisation name',
  'setup.orgName.placeholder': 'Acme',
  'setup.slugHint': "We'll use the slug",
  'setup.submit': 'Create organisation',
  'setup.slugTaken': 'Organisation slug already taken. Try a different name.',
  'setup.poolDisclosure':
    'Your organisation will share infrastructure with the system admin until your own daemon is provisioned.',
} as const;

export type SetupKey = keyof typeof setup;

export function t(key: SetupKey): string {
  return setup[key];
}
