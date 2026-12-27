import { prisma } from '../utils/prisma';
import { Prisma, User } from '@prisma/client';

export class UserRepository {
  async create(data: Prisma.UserCreateInput): Promise<User> {
    return prisma.user.create({ data });
  }

  async findByEmail(email: string): Promise<User | null> {
    return prisma.user.findUnique({ where: { email } });
  }

  async findById(id: string): Promise<User | null> {
    return prisma.user.findUnique({ where: { id } });
  }

  async update(id: string, data: Prisma.UserUpdateInput): Promise<User> {
    return prisma.user.update({ where: { id }, data });
  }

  async changePasswordAndRevokeSessions(id: string, expectedHash: string, passwordHash: string): Promise<boolean> {
    return prisma.$transaction(async tx => {
      const changed = await tx.user.updateMany({ where: { id, passwordHash: expectedHash }, data: { passwordHash, authVersion: { increment: 1 } } });
      if (changed.count !== 1) return false;
      await tx.session.updateMany({ where: { userId: id, isRevoked: false }, data: { isRevoked: true } });
      await tx.passwordResetToken.deleteMany({ where: { userId: id } });
      return true;
    });
  }

  async storeMfaEnrollment(id: string, secret: string): Promise<boolean> {
    const result = await prisma.user.updateMany({ where: { id, mfaEnabled: false }, data: { mfaSecret: secret } });
    return result.count === 1;
  }

  async enableMfa(id: string, expected: string, encrypted: string): Promise<boolean> {
    const result = await prisma.user.updateMany({
      where: { id, mfaEnabled: false, mfaSecret: expected },
      data: { mfaEnabled: true, mfaSecret: encrypted, authVersion: { increment: 1 } },
    });
    return result.count === 1;
  }

  async upgradeMfaSecret(id: string, expected: string, encrypted: string): Promise<boolean> {
    const result = await prisma.user.updateMany({
      where: { id, mfaEnabled: true, mfaSecret: expected },
      data: { mfaSecret: encrypted },
    });
    return result.count === 1;
  }

  async delete(id: string): Promise<User> {
    return prisma.user.delete({ where: { id } });
  }
}

export const userRepository = new UserRepository();
