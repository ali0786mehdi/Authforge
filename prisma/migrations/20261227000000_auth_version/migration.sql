-- Bind in-flight login and MFA challenges to the credential state.
ALTER TABLE "User" ADD COLUMN "authVersion" INTEGER NOT NULL DEFAULT 0;
