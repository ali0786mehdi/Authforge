const tx = {
  $queryRaw: jest.fn(),
  passwordResetToken: { updateMany: jest.fn(), deleteMany: jest.fn() },
  user: { update: jest.fn() },
  session: { updateMany: jest.fn() },
};
jest.mock('../dist/utils/prisma', () => ({
  prisma: { $transaction: jest.fn() },
}));
const { prisma } = require('../dist/utils/prisma');
const { passwordResetTokenRepository } = require('../dist/repositories/password-reset-token.repository');

beforeEach(() => {
  jest.resetAllMocks();
  prisma.$transaction.mockImplementation(async (callback) => callback(tx));
  tx.$queryRaw.mockResolvedValue([{ authVersion: 0 }]);
  tx.passwordResetToken.updateMany.mockResolvedValue({ count: 1 });
});

test('a valid reset updates the password and revokes all existing sessions', async () => {
  await expect(passwordResetTokenRepository.consumeAndReset('token-1', 'user-1', 'new-hash')).resolves.toBe(true);
  expect(tx.passwordResetToken.updateMany).toHaveBeenCalledWith({
    where: { id: 'token-1', userId: 'user-1', isUsed: false, expiresAt: { gt: expect.any(Date) } },
    data: { isUsed: true },
  });
  expect(tx.user.update).toHaveBeenCalledWith({ where: { id: 'user-1' }, data: { passwordHash: 'new-hash', authVersion: { increment: 1 } } });
  expect(tx.session.updateMany).toHaveBeenCalledWith({ where: { userId: 'user-1', isRevoked: false }, data: { isRevoked: true } });
  expect(tx.passwordResetToken.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
  expect(prisma.$transaction).toHaveBeenCalledTimes(1);
});

test('an expired or previously consumed token changes nothing', async () => {
  tx.passwordResetToken.updateMany.mockResolvedValue({ count: 0 });
  await expect(passwordResetTokenRepository.consumeAndReset('token-1', 'user-1', 'new-hash')).resolves.toBe(false);
  expect(tx.user.update).not.toHaveBeenCalled();
  expect(tx.session.updateMany).not.toHaveBeenCalled();
  expect(tx.passwordResetToken.deleteMany).not.toHaveBeenCalled();
});

test('a failed password update does not proceed to session revocation or cleanup', async () => {
  tx.user.update.mockRejectedValue(new Error('database failure'));
  await expect(passwordResetTokenRepository.consumeAndReset('token-1', 'user-1', 'new-hash')).rejects.toThrow('database failure');
  expect(tx.session.updateMany).not.toHaveBeenCalled();
  expect(tx.passwordResetToken.deleteMany).not.toHaveBeenCalled();
});
