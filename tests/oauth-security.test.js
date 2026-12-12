process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
process.env.REDIS_URL = 'redis://localhost:6379';
process.env.JWT_SECRET = 'test-access-secret-not-for-production-1234';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-not-for-production-1234';

jest.mock('../dist/utils/redis', () => ({ redis: { set: jest.fn(), del: jest.fn() } }));
jest.mock('../dist/services/oauth.service', () => ({
  oauthService: {
    getGoogleAuthUrl: jest.fn(state => 'https://example.test/?state=' + state),
    handleGoogleCallback: jest.fn(),
    handleGithubCallback: jest.fn(),
  },
}));
const { redis } = require('../dist/utils/redis');
const { oauthService } = require('../dist/services/oauth.service');
const { oauthController } = require('../dist/controllers/oauth.controller');
const state = 'a'.repeat(64);
const response = () => {
  const res = {};
  for (const method of ['cookie', 'clearCookie', 'redirect', 'set']) res[method] = jest.fn().mockReturnValue(res);
  return res;
};
const request = (query = { code: 'code', state }, cookies = { oauth_state_google: state }) => ({ query, cookies, headers: {} });

beforeEach(() => {
  jest.clearAllMocks();
  redis.del.mockResolvedValue(1);
  oauthService.handleGoogleCallback.mockResolvedValue({ mfaRequired: false, refreshToken: 'refresh' });
});

test('initiation creates expiring browser-bound state', async () => {
  const res = response();
  await oauthController.googleAuth({}, res);
  const generated = res.cookie.mock.calls[0][1];
  expect(generated).toMatch(/^[a-f0-9]{64}$/);
  expect(redis.set).toHaveBeenCalledWith('oauth:state:google:' + generated, '1', 'EX', 600);
  expect(res.cookie).toHaveBeenCalledWith('oauth_state_google', generated, expect.objectContaining({ httpOnly: true, sameSite: 'lax' }));
  expect(res.redirect).toHaveBeenCalledWith('https://example.test/?state=' + generated);
});

test.each([
  ['missing state', { code: 'code' }, { oauth_state_google: state }],
  ['mismatched state', { code: 'code', state: 'b'.repeat(64) }, { oauth_state_google: state }],
  ['missing browser cookie', { code: 'code', state }, {}],
  ['missing code', { state }, { oauth_state_google: state }],
])('rejects %s without contacting the provider', async (_, query, cookies) => {
  await oauthController.googleCallback(request(query, cookies), response());
  expect(oauthService.handleGoogleCallback).not.toHaveBeenCalled();
});

test('rejects a replayed or expired state', async () => {
  redis.del.mockResolvedValue(0);
  await oauthController.googleCallback(request(), response());
  expect(oauthService.handleGoogleCallback).not.toHaveBeenCalled();
});

test('valid state issues a refresh cookie only after provider success', async () => {
  const res = response();
  await oauthController.googleCallback(request(), res);
  expect(redis.del).toHaveBeenCalledWith('oauth:state:google:' + state);
  expect(res.cookie).toHaveBeenCalledWith('refreshToken', 'refresh', expect.objectContaining({ httpOnly: true }));
});

test('MFA-required OAuth account receives only an MFA cookie', async () => {
  oauthService.handleGoogleCallback.mockResolvedValue({ mfaRequired: true, mfaToken: 'challenge' });
  const res = response();
  await oauthController.googleCallback(request(), res);
  expect(res.cookie).toHaveBeenCalledWith('oauthMfaToken', 'challenge', expect.objectContaining({ httpOnly: true }));
  expect(res.cookie.mock.calls.some(([name]) => name === 'refreshToken')).toBe(false);
  expect(res.redirect).toHaveBeenCalledWith(expect.stringContaining('/login?mfa=1'));
});
