-- Add Session.activeOrganizationId for better-auth organization plugin
-- (tracks the user's currently-selected org per session).
ALTER TABLE "Session" ADD COLUMN "activeOrganizationId" TEXT;
