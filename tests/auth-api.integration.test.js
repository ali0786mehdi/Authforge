const mockDelivered = new Map();
jest.mock('../dist/utils/email', () => ({
  sendVerificationEmail: jest.fn(async (email, token) => { mockDelivered.set('verify:' + email, token); }),
  sendPasswordResetEmail: jest.fn(async (email, token) => { mockDelivered.set('reset:' + email, token); }),
}));
const { createHash } = require('node:crypto');
const digest = token => createHash('sha256').update(token).digest('hex');
const enabled = process.env.RUN_STORAGE_INTEGRATION === '1';
const suite = enabled ? describe : describe.skip;

suite('HTTP authentication lifecycle with real PostgreSQL and Redis', () => {
  jest.setTimeout(30000);
  const { randomUUID } = require('node:crypto');
  const email = () => randomUUID() + '@example.test';
  const password = 'integration-password-123';
  const addresses = [];
  let app, prisma, redis, request, hashPassword, authenticator;
  const bearer = token => 'Bearer ' + token;
  const register = async agent => {
    const address = email();
    addresses.push(address);
    const res = await agent.post('/auth/register').send({email:address,password,firstName:'Integration'}).expect(201);
    return {address,id:res.body.data.id};
  };
  const seed = async () => {
    const address = email();
    addresses.push(address);
    const user = await prisma.user.create({data:{email:address,passwordHash:await hashPassword(password),isEmailVerified:true}});
    return {address,id:user.id};
  };
  const login = async (agent,address,pass=password) =>
    (await agent.post('/auth/login').send({email:address,password:pass}).expect(200)).body.data;

  beforeAll(async () => {
    const database = new URL(process.env.DATABASE_URL || 'postgresql://invalid/invalid');
    const cache = new URL(process.env.REDIS_URL || 'redis://invalid/invalid');
    if (process.env.NODE_ENV !== 'test' || database.pathname !== '/authforge_test' ||
        !['localhost','127.0.0.1'].includes(database.hostname) ||
        !['localhost','127.0.0.1'].includes(cache.hostname)) {
      throw new Error('HTTP integration tests require a disposable local authforge_test database');
    }
    app = require('../dist/app').default;
    ({prisma} = require('../dist/utils/prisma'));
    ({redis} = require('../dist/utils/redis'));
    ({hashPassword} = require('../dist/utils/hash'));
    ({authenticator} = require('otplib'));
    request = require('supertest');
    await prisma.$connect();
    await redis.ping();
  });

  // Supertest requests from all lifecycle cases share the same loopback
  // IP. Reset only these test-client counters between cases, not the
  // production limits or the Redis database. CI uses disposable services.
  async function resetLoopbackLimits() {
    const { ipKeyGenerator } = require('express-rate-limit');
    const loopbackKeys = [...new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'].map(ip => ipKeyGenerator(ip)))];
    const keys = ['auth', 'sensitive', 'api'].flatMap(scope =>
      loopbackKeys.map(key => 'authforge:limit:' + scope + ':' + key));
    await redis.del(...keys);
  }
  beforeEach(resetLoopbackLimits);

  afterAll(async () => {
    try {
      if (prisma) await prisma.user.deleteMany({where:{email:{in:addresses}}});
    } finally {
      if (prisma) await prisma.$disconnect();
      if (redis) { await resetLoopbackLimits(); await redis.quit(); }
    }
  });

  test('register, verify email, sign in, rotate session, sign out', async () => {
    const agent = request.agent(app);
    const {address,id} = await register(agent);
    // Registration sends the verification email asynchronously.
    let verification;
    for (let i=0; i<40 && (!verification || !mockDelivered.has('verify:' + address)); i++) {
      verification = await prisma.verificationToken.findFirst({where:{userId:id}});
      if (!verification || !mockDelivered.has('verify:' + address)) await new Promise(resolve=>setTimeout(resolve,50));
    }
    expect(verification).toBeTruthy();
    const rawVerification = mockDelivered.get('verify:' + address);
    expect(verification.token).toBe(digest(rawVerification));
    expect(verification.token).not.toBe(rawVerification);
    await agent.post('/auth/verify-email').send({token:rawVerification}).expect(200);
    const res = await agent.post('/auth/login').send({email:address,password}).expect(200);
    expect(res.headers['set-cookie'].join(';')).toMatch(/refreshToken=.*HttpOnly/i);
    const oldAccess = res.body.data.accessToken;
    const profile = await agent.get('/auth/profile').set('Authorization',bearer(oldAccess)).expect(200);
    expect(profile.body.data).toMatchObject({id,email:address,isEmailVerified:true});
    expect(profile.body.data).not.toHaveProperty('passwordHash');
    expect(profile.body.data).not.toHaveProperty('mfaSecret');
    const refresh = await agent.post('/auth/refresh').expect(200);
    const newAccess = refresh.body.data.accessToken;
    expect(newAccess).not.toBe(oldAccess);
    await agent.get('/auth/profile').set('Authorization',bearer(oldAccess)).expect(401);
    await agent.get('/auth/profile').set('Authorization',bearer(newAccess)).expect(200);
    await agent.post('/auth/logout').set('Authorization',bearer(newAccess)).expect(200);
    await agent.get('/auth/profile').set('Authorization',bearer(newAccess)).expect(401);
  });

  test('reset invalidates sessions and accepts the new password only', async () => {
    const agent = request.agent(app);
    const {address,id} = await seed();
    const first = await login(agent,address);
    await agent.post('/auth/forgot-password').send({email:address}).expect(200);
    const reset = await prisma.passwordResetToken.findFirst({where:{userId:id}});
    expect(reset).toBeTruthy();
    const rawReset = mockDelivered.get('reset:' + address);
    expect(reset.token).toBe(digest(rawReset));
    expect(reset.token).not.toBe(rawReset);
    const nextPassword = 'new-integration-password-456';
    await agent.post('/auth/reset-password').send({token:rawReset,newPassword:nextPassword}).expect(200);
    await agent.get('/auth/profile').set('Authorization',bearer(first.accessToken)).expect(401);
    await agent.post('/auth/reset-password').send({token:rawReset,newPassword:nextPassword}).expect(400);
    await agent.post('/auth/login').send({email:address,password}).expect(401);
    expect((await login(agent,address,nextPassword)).accessToken).toBeTruthy();
  });

  test('MFA-enabled account cannot obtain full session until TOTP verification', async () => {
    const agent = request.agent(app);
    const {address,id} = await seed();
    const secret = authenticator.generateSecret();
    await prisma.user.update({where:{id},data:{mfaEnabled:true,mfaSecret:secret}});
    const challenge = await login(agent,address);
    expect(challenge.mfaRequired).toBe(true);
    expect(challenge.mfaToken).toBeTruthy();
    expect(challenge.accessToken).toBeUndefined();
    const complete = await agent.post('/auth/mfa/login').send({mfaToken:challenge.mfaToken,code:authenticator.generate(secret)}).expect(200);
    expect(complete.body.data.accessToken).toBeTruthy();
    const migrated = await prisma.user.findUnique({where:{id}});
    expect(migrated.mfaSecret).toMatch(/^v1:/);
    expect(migrated.mfaSecret).not.toContain(secret);
    await agent.get('/auth/profile').set('Authorization',bearer(complete.body.data.accessToken)).expect(200);
    await agent.post('/auth/mfa/login').send({mfaToken:challenge.mfaToken,code:authenticator.generate(secret)}).expect(401);
  });

  test('a password reset invalidates a previously issued MFA challenge', async () => {
    const agent = request.agent(app);
    const {address,id} = await seed();
    const secret = authenticator.generateSecret();
    await prisma.user.update({where:{id},data:{mfaEnabled:true,mfaSecret:secret}});
    const challenge = await login(agent,address);
    await agent.post('/auth/forgot-password').send({email:address}).expect(200);
    const replacement = 'mfa-reset-password-789';
    await agent.post('/auth/reset-password').send({
      token:mockDelivered.get('reset:' + address),newPassword:replacement,
    }).expect(200);
    await agent.post('/auth/mfa/login').send({
      mfaToken:challenge.mfaToken,code:authenticator.generate(secret),
    }).expect(401);
    expect(await prisma.session.count({where:{userId:id,isRevoked:false}})).toBe(0);
    const fresh = await login(agent,address,replacement);
    await agent.post('/auth/mfa/login').send({
      mfaToken:fresh.mfaToken,code:authenticator.generate(secret),
    }).expect(200);
    expect(await prisma.session.count({where:{userId:id,isRevoked:false}})).toBe(1);
  });

  test('password change revokes existing sessions and outstanding recovery tokens', async () => {
    const agent = request.agent(app);
    const {address,id} = await seed();
    const {generateAccessToken,generateRefreshToken}=require('../dist/utils/jwt');
    const expiresAt=new Date(Date.now()+600000);
    const a=await prisma.session.create({data:{userId:id,expiresAt}});
    const b=await prisma.session.create({data:{userId:id,expiresAt}});
    const first=generateAccessToken({userId:id,sessionId:a.id});
    const other=generateAccessToken({userId:id,sessionId:b.id});
    const refresh=generateRefreshToken({userId:id,sessionId:b.id});
    await prisma.passwordResetToken.create({data:{userId:id,token:digest('obsolete'),expiresAt}});
    const replacement='changed-password-987';
    const result=await agent.patch('/auth/password').set('Authorization',bearer(first))
      .send({currentPassword:password,newPassword:replacement}).expect(200);
    expect(result.headers['set-cookie'].join(';')).toMatch(/refreshToken=;/);
    await agent.get('/auth/profile').set('Authorization',bearer(first)).expect(401);
    await agent.get('/auth/profile').set('Authorization',bearer(other)).expect(401);
    await agent.post('/auth/refresh').set('Cookie','refreshToken='+refresh).expect(401);
    expect(await prisma.passwordResetToken.count({where:{userId:id}})).toBe(0);
    expect((await login(agent,address,replacement)).accessToken).toBeTruthy();
  });

  test('malformed JSON is rejected without a server error', async () => {
    await request(app).post('/auth/login').set('Content-Type','application/json').send('{').expect(400);
  });
});
