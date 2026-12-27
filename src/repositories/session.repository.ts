import { prisma } from '../utils/prisma';
import { Prisma, Session } from '@prisma/client';
import { lockUserAuthVersion } from './user-auth-lock';

export class SessionRepository {
  async create(data: Prisma.SessionUncheckedCreateInput, expectedAuthVersion: number): Promise<Session | null> {
    return prisma.$transaction(async (tx) => {
      // The credential check and insertion share the same user-row lock
      // as password changes and resets. No stale login can escape revocation.
      const current = await lockUserAuthVersion(tx, data.userId);
      if (current === null || current !== expectedAuthVersion) return null;
      return tx.session.create({ data });
    });
  }

  async findById(id: string): Promise<Session | null> {
    return prisma.session.findUnique({ where: { id } });
  }

  async revoke(id: string): Promise<Session> {
    return prisma.session.update({
      where: { id },
      data: { isRevoked: true },
    });
  }

  async rotate(id: string, userId: string, data: Prisma.SessionUncheckedCreateInput): Promise<Session | null> {
    return prisma.$transaction(async (tx) => {
      // Always acquire user before session, matching credential mutations.
      if (await lockUserAuthVersion(tx, userId) === null) return null;
      if (data.userId !== userId) return null;
      const claimed = await tx.session.updateMany({
        where: { id, userId, isRevoked: false, expiresAt: { gt: new Date() } },
        data: { isRevoked: true },
      });
      if (claimed.count !== 1) return null;
      return tx.session.create({ data });
    });
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await prisma.$transaction(async tx => {
      if (await lockUserAuthVersion(tx, userId) === null) return;
      await tx.session.updateMany({
        where: { userId, isRevoked: false },
        data: { isRevoked: true },
      });
    });
  }
}

export const sessionRepository = new SessionRepository();
