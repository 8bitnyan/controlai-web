/**
 * Client-safe re-export of Prisma-generated types AND runtime enums.
 *
 * Unlike `@controlai-web/db` (the package root), this entry point never imports
 * `./client`, so it does NOT instantiate a Prisma Pool. Browser/client bundles
 * ('use client' components) can safely value-import generated enums (e.g.
 * `DeviceRegistrationState`) from here without triggering the server-only
 * `DATABASE_URL is required` evaluation.
 */
export * from '@prisma/client';
