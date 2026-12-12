import { prisma } from '../utils/prisma';
import { VerificationToken, Prisma } from '@prisma/client';

export class VerificationTokenRepository {
  async create(data: Prisma.VerificationTokenUncheckedCreateInput): Promise<VerificationToken> {
    return prisma.verificationToken.create({ data });
  }

  async findByToken(token: string): Promise<VerificationToken | null> {
    return prisma.verificationToken.findUnique({ where: { token } });
  }

  async consumeAndVerify(id: string, userId: string): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      const claimed = await tx.verificationToken.deleteMany({
        where: { id, userId, expiresAt: { gt: new Date() } },
      });
      if (claimed.count !== 1) return false;
      await tx.user.update({ where: { id: userId }, data: { isEmailVerified: true } });
      return true;
    });
  }

  async deleteAllForUser(userId: string): Promise<void> {
    await prisma.verificationToken.deleteMany({ where: { userId } });
  }

  async delete(id: string): Promise<void> {
    await prisma.verificationToken.delete({ where: { id } });
  }
}

export const verificationTokenRepository = new VerificationTokenRepository();
