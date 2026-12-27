const tx = {
  $queryRaw: jest.fn(),
  session: { create: jest.fn(), updateMany: jest.fn() },
};
jest.mock('../dist/utils/prisma', () => ({ prisma: { $transaction: jest.fn() } }));
const { prisma } = require('../dist/utils/prisma');
const { sessionRepository } = require('../dist/repositories/session.repository');
const data = { userId: 'test-user', expiresAt: new Date(Date.now() + 600000) };

beforeEach(() => {
  jest.resetAllMocks();
  prisma.$transaction.mockImplementation(fn => fn(tx));
  tx.$queryRaw.mockResolvedValue([{ authVersion: 4 }]);
  tx.session.updateMany.mockResolvedValue({ count: 1 });
  tx.session.create.mockResolvedValue({ id: 'new-session' });
});

test('session issuance locks account and checks credential version before insertion', async () => {
  await expect(sessionRepository.create(data, 4)).resolves.toEqual({ id: 'new-session' });
  expect(tx.$queryRaw.mock.calls[0][0].join(' ')).toContain('FOR UPDATE');
  expect(tx.$queryRaw.mock.calls[0][1]).toBe(data.userId);
  expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.session.create.mock.invocationCallOrder[0]);
});

test('outdated credential version is denied before session insertion', async () => {
  await expect(sessionRepository.create(data, 3)).resolves.toBeNull();
  expect(tx.session.create).not.toHaveBeenCalled();
});

test('refresh locks user before consuming old session', async () => {
  await expect(sessionRepository.rotate('old-session', data.userId, data)).resolves.toEqual({ id: 'new-session' });
  expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.session.updateMany.mock.invocationCallOrder[0]);
  expect(tx.session.updateMany.mock.invocationCallOrder[0]).toBeLessThan(tx.session.create.mock.invocationCallOrder[0]);
});

test('revoked refresh creates no session', async () => {
  tx.session.updateMany.mockResolvedValue({ count: 0 });
  await expect(sessionRepository.rotate('old-session', data.userId, data)).resolves.toBeNull();
  expect(tx.session.create).not.toHaveBeenCalled();
});

test('account-wide revocation shares the lock with refresh', async () => {
  await sessionRepository.revokeAllForUser(data.userId);
  expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.session.updateMany.mock.invocationCallOrder[0]);
});
