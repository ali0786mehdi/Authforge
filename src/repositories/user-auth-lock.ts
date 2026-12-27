import { Prisma } from '@prisma/client';

/**
 * Serialize session creation/rotation and credential changes for a single
 * account. All callers hold this lock until their transaction commits.
 * A password UPDATE also acquires a conflicting row lock automatically.
 */
export async function lockUserAuthVersion(tx: Prisma.TransactionClient, userId: string): Promise<number | null> {
  const rows = await tx.$queryRaw<Array<{ authVersion: number }>>`
    SELECT "authVersion" FROM "User" WHERE "id" = ${userId} FOR UPDATE
  `;
  return rows[0]?.authVersion ?? null;
}
