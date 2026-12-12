import { prisma } from '../utils/prisma';
import { Prisma, Session } from '@prisma/client';

export class SessionRepository {
  async create(data: Prisma.SessionUncheckedCreateInput): Promise<Session> {
    return prisma.session.create({ data });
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
      const claimed = await tx.session.updateMany({
        where: { id, userId, isRevoked: false, expiresAt: { gt: new Date() } },
        data: { isRevoked: true },
      });
      if (claimed.count !== 1) return null;
      return tx.session.create({ data });
    });
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await prisma.session.updateMany({
      where: { userId, isRevoked: false },
      data: { isRevoked: true },
    });
  }
}

export const sessionRepository = new SessionRepository();
