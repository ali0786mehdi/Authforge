const enabled = process.env.RUN_STORAGE_INTEGRATION === '1';
const suite = enabled ? describe : describe.skip;

suite('real PostgreSQL and Redis', () => {
  let prisma, redis, sessionRepository, passwordResetTokenRepository, user;
  const { randomUUID } = require('node:crypto');
  const redisKey = 'authforge:integration:' + randomUUID();

  beforeAll(async () => {
    if (process.env.NODE_ENV !== 'test' || !process.env.DATABASE_URL?.includes('/authforge_test')) {
      throw new Error('Integration tests require the dedicated authforge_test database');
    }
    ({ prisma } = require('../dist/utils/prisma'));
    ({ redis } = require('../dist/utils/redis'));
    ({ sessionRepository } = require('../dist/repositories/session.repository'));
    ({ passwordResetTokenRepository } = require('../dist/repositories/password-reset-token.repository'));
    await prisma.$connect();
    await redis.ping();
    user = await prisma.user.create({ data: { email: randomUUID() + '@example.test', passwordHash: 'original-hash' } });
  });

  afterAll(async () => {
    try {
      if (user) await prisma.user.delete({ where: { id: user.id } });
      if (redis) await redis.del(redisKey);
    } finally {
      if (prisma) await prisma.$disconnect();
      if (redis) await redis.quit();
    }
  });

  test('concurrent session rotation creates exactly one replacement', async () => {
    const data = { userId: user.id, expiresAt: new Date(Date.now() + 600000) };
    const original = await sessionRepository.create(data, user.authVersion);
    const results = await Promise.all([
      sessionRepository.rotate(original.id, user.id, data),
      sessionRepository.rotate(original.id, user.id, data),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await sessionRepository.findById(original.id)).isRevoked).toBe(true);
    expect(await prisma.session.count({ where: { userId: user.id, isRevoked: false } })).toBe(1);
  });

  test('concurrent password reset consumes token once and revokes sessions', async () => {
    const token = await passwordResetTokenRepository.create({
      userId: user.id, token: randomUUID(), expiresAt: new Date(Date.now() + 600000),
    });
    const results = await Promise.all([
      passwordResetTokenRepository.consumeAndReset(token.id, user.id, 'hash-a'),
      passwordResetTokenRepository.consumeAndReset(token.id, user.id, 'hash-b'),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await prisma.user.findUnique({ where: { id: user.id } })).passwordHash).toBe(results[0] ? 'hash-a' : 'hash-b');
    expect(await prisma.session.count({ where: { userId: user.id, isRevoked: false } })).toBe(0);
    expect(await prisma.passwordResetToken.count({ where: { userId: user.id } })).toBe(0);
  });

  test('password reset and refresh racing never leave a live replacement session', async () => {
    for (let attempt = 0; attempt < 6; attempt++) {
      const current = await prisma.user.findUnique({ where: { id: user.id } });
      const data = { userId: user.id, expiresAt: new Date(Date.now() + 600000) };
      const original = await sessionRepository.create(data, current.authVersion);
      const token = await passwordResetTokenRepository.create({
        userId: user.id, token: randomUUID(), expiresAt: data.expiresAt,
      });
      const reset = () => passwordResetTokenRepository.consumeAndReset(token.id, user.id, 'race-hash-' + attempt);
      const rotate = () => sessionRepository.rotate(original.id, user.id, data);
      const outcomes = await Promise.all(attempt % 2 ? [reset(), rotate()] : [rotate(), reset()]);
      expect(outcomes[attempt % 2 ? 0 : 1]).toBe(true);
      expect(await prisma.session.count({ where: { userId: user.id, isRevoked: false } })).toBe(0);
      expect((await prisma.user.findUnique({ where: { id: user.id } })).authVersion).toBe(current.authVersion + 1);
    }
  });

  test('stale credential proof cannot create a fresh session after password change', async () => {
    const { userRepository } = require('../dist/repositories/user.repository');
    const before = await prisma.user.findUnique({ where: { id: user.id } });
    const data = { userId: user.id, expiresAt: new Date(Date.now() + 600000) };
    expect(await userRepository.changePasswordAndRevokeSessions(user.id, before.passwordHash, 'newer-hash')).toBe(true);
    expect(await sessionRepository.create(data, before.authVersion)).toBeNull();
    expect(await prisma.session.count({ where: { userId: user.id, isRevoked: false } })).toBe(0);
    expect(await sessionRepository.create(data, before.authVersion + 1)).not.toBeNull();
  });

  test('concurrent password reset and password change share one credential mutation lock', async () => {
    const { userRepository } = require('../dist/repositories/user.repository');
    const current = await prisma.user.findUnique({ where: { id: user.id } });
    const token = await passwordResetTokenRepository.create({
      userId: user.id, token: randomUUID(), expiresAt: new Date(Date.now() + 600000),
    });
    const results = await Promise.all([
      passwordResetTokenRepository.consumeAndReset(token.id, user.id, 'reset-winner'),
      userRepository.changePasswordAndRevokeSessions(user.id, current.passwordHash, 'change-winner'),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const fresh = await prisma.user.findUnique({ where: { id: user.id } });
    expect(fresh.authVersion).toBe(current.authVersion + 1);
    expect(fresh.passwordHash).toBe(results[0] ? 'reset-winner' : 'change-winner');
    expect(await prisma.session.count({ where: { userId: user.id, isRevoked: false } })).toBe(0);
  });

  test('concurrent email verification consumes the same token once', async () => {
    const { verificationTokenRepository } = require('../dist/repositories/verification-token.repository');
    const token = await verificationTokenRepository.create({
      userId: user.id, token: randomUUID(), expiresAt: new Date(Date.now() + 600000),
    });
    const outcomes = await Promise.all([
      verificationTokenRepository.consumeAndVerify(token.id, user.id),
      verificationTokenRepository.consumeAndVerify(token.id, user.id),
    ]);
    expect(outcomes.filter(Boolean)).toHaveLength(1);
    expect((await prisma.user.findUnique({where:{id:user.id}})).isEmailVerified).toBe(true);
    expect(await prisma.verificationToken.count({where:{id:token.id}})).toBe(0);
  });

  test('independent limiter instances share one expiring counter in Redis', async () => {
    const { RedisRateLimitStore } = require('../dist/utils/redis-rate-limit-store');
    const prefix = redisKey + ':rate:';
    const first = new RedisRateLimitStore(prefix);
    const second = new RedisRateLimitStore(prefix);
    first.init({windowMs:60000});
    second.init({windowMs:60000});
    try {
      const hits = await Promise.all(Array.from({length:12}, (_,i)=>(i%2?first:second).increment('client')));
      expect(hits.map(x=>x.totalHits).sort((a,b)=>a-b)).toEqual(Array.from({length:12},(_,i)=>i+1));
      expect(await redis.pttl(prefix+'client')).toBeGreaterThan(0);
      await first.decrement('client');
      expect((await second.increment('client')).totalHits).toBe(12);
      await second.resetKey('client');
      expect((await first.increment('client')).totalHits).toBe(1);
    } finally { await first.resetKey('client'); }
  });

  test('Redis atomically accepts exactly one challenge claim', async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => redis.set(redisKey, '1', 'EX', 60, 'NX')));
    expect(results.filter(value => value === 'OK')).toHaveLength(1);
    expect(await redis.ttl(redisKey)).toBeGreaterThan(0);
  });
});
