import { prisma } from '../utils/prisma';
import { PasswordResetToken, Prisma } from '@prisma/client';

export class PasswordResetTokenRepository {
  async create(data: Prisma.PasswordResetTokenUncheckedCreateInput): Promise<PasswordResetToken> {
    return prisma.passwordResetToken.create({ data });
  }

  async findByToken(token: string): Promise<PasswordResetToken | null> {
    return prisma.passwordResetToken.findUnique({ where: { token } });
  }

  async markUsed(id: string): Promise<void> {
    await prisma.passwordResetToken.update({
      where: { id },
      data: { isUsed: true },
    });
  }

  async consumeAndReset(id: string, userId: string, passwordHash: string): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      const claimed = await tx.passwordResetToken.updateMany({
        where: { id, userId, isUsed: false, expiresAt: { gt: new Date() } },
        data: { isUsed: true },
      });
      if (claimed.count !== 1) return false;
      await tx.user.update({ where: { id: userId }, data: { passwordHash } });
      await tx.session.updateMany({ where: { userId, isRevoked: false }, data: { isRevoked: true } });
      await tx.passwordResetToken.deleteMany({ where: { userId } });
      return true;
    });
  }

  async deleteAllForUser(userId: string): Promise<void> {
    await prisma.passwordResetToken.deleteMany({ where: { userId } });
  }
}

export const passwordResetTokenRepository = new PasswordResetTokenRepository();
