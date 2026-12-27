process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
process.env.REDIS_URL = 'redis://localhost:6379';
process.env.JWT_SECRET = 'test-access-secret-not-for-production-1234';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-not-for-production-1234';

jest.mock('../dist/utils/redis', () => ({ redis: { get: jest.fn(), set: jest.fn() } }));
jest.mock('../dist/repositories/session.repository', () => ({
  sessionRepository: { findById: jest.fn() },
}));

const jwt = require('jsonwebtoken');
const tokens = require('../dist/utils/jwt');
const { authenticate } = require('../dist/middleware/auth.middleware');
const { redis } = require('../dist/utils/redis');
const { sessionRepository } = require('../dist/repositories/session.repository');
const claims = { userId: 'user-1', sessionId: 'session-1' };

describe('JWT purpose and validation', () => {
  test('valid access and refresh tokens round trip', () => {
    expect(tokens.verifyAccessToken(tokens.generateAccessToken(claims))).toEqual(claims);
    expect(tokens.verifyRefreshToken(tokens.generateRefreshToken(claims))).toEqual(claims);
  });

  test('valid MFA token round trips', () => {
    const token = tokens.generateMfaToken({ userId: claims.userId, authVersion: 2 }, 'challenge-1');
    expect(tokens.verifyMfaToken(token)).toEqual({ userId: claims.userId, authVersion: 2, jti: 'challenge-1' });
  });

  test('legacy or malformed MFA challenges fail closed', () => {
    for (const authVersion of [undefined, -1, 1.5, '0']) {
      const token = jwt.sign({ userId: claims.userId, kind: 'mfa', authVersion }, process.env.JWT_SECRET,
        { expiresIn: '5m', jwtid: 'old-challenge' });
      expect(() => tokens.verifyMfaToken(token)).toThrow();
    }
  });

  test('token types cannot be substituted', () => {
    const mfa = tokens.generateMfaToken({ userId: claims.userId, authVersion: 2 }, 'challenge-1');
    expect(() => tokens.verifyAccessToken(mfa)).toThrow();
    expect(() => tokens.verifyMfaToken(tokens.generateAccessToken(claims))).toThrow();
    expect(() => tokens.verifyAccessToken(tokens.generateRefreshToken(claims))).toThrow();
    expect(() => tokens.verifyRefreshToken(tokens.generateAccessToken(claims))).toThrow();
  });

  test('invalid, expired and incomplete claims produce 401', () => {
    const bad = [
      'not-a-token',
      jwt.sign({ userId: claims.userId, kind: 'access' }, process.env.JWT_SECRET, { expiresIn: '15m' }),
      jwt.sign({ ...claims, kind: 'access' }, process.env.JWT_SECRET, { expiresIn: -1 }),
      jwt.sign({ ...claims, kind: 'access' }, process.env.JWT_SECRET, { expiresIn: '15m', algorithm: 'HS384' }),
      jwt.sign({ ...claims, kind: 'access' }, process.env.JWT_SECRET),
      jwt.sign(claims, process.env.JWT_SECRET, { expiresIn: '15m' }),
    ];
    for (const token of bad) {
      try {
        tokens.verifyAccessToken(token);
        throw new Error('Unexpected token acceptance');
      } catch (error) {
        expect(error.statusCode).toBe(401);
      }
    }
  });
});

describe('protected route session enforcement', () => {
  const active = () => ({ ...claims, id: claims.sessionId, isRevoked: false, expiresAt: new Date(Date.now() + 60000) });
  const request = () => ({ headers: { authorization: 'Bearer ' + tokens.generateAccessToken(claims) } });
  beforeEach(() => {
    jest.resetAllMocks();
    redis.get.mockResolvedValue(null);
    sessionRepository.findById.mockResolvedValue(active());
  });
  test('active session authenticates', async () => {
    const req = request();
    const next = jest.fn();
    await authenticate(req, {}, next);
    expect(req.user).toEqual(claims);
    expect(next).toHaveBeenCalledWith();
  });
  test.each([
    ['missing', null],
    ['revoked', { ...active(), isRevoked: true }],
    ['expired', { ...active(), expiresAt: new Date(0) }],
    ['wrong owner', { ...active(), userId: 'another-user' }],
  ])('rejects %s session', async (_, session) => {
    sessionRepository.findById.mockResolvedValue(session);
    const next = jest.fn();
    await authenticate(request(), {}, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
  });
  test('rejects blacklisted token', async () => {
    redis.get.mockResolvedValue('true');
    const next = jest.fn();
    await authenticate(request(), {}, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
    expect(sessionRepository.findById).not.toHaveBeenCalled();
  });
  test('fails closed when session storage is unavailable', async () => {
    sessionRepository.findById.mockRejectedValue(new Error('database unavailable'));
    const next = jest.fn();
    await authenticate(request(), {}, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 503 }));
  });
});
