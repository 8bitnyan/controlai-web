/**
 * Exhaustiveness helper for discriminated-union switches.
 *
 * Place in the `default:` branch of any switch over a tagged union; TypeScript
 * will error at compile time if any variant is unhandled (because the narrowed
 * type won't satisfy `never`), and will throw at runtime for unexpected values
 * that slip through (e.g. data deserialized from an older schema version).
 */
export function assertNever(x: never): never {
  throw new Error('Unhandled variant: ' + JSON.stringify(x));
}
