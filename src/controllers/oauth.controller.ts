import { Request, Response, CookieOptions } from 'express';
import { randomBytes, timingSafeEqual } from 'crypto';
import { oauthService } from '../services/oauth.service';
import { env } from '../config/env';
import { redis } from '../utils/redis';

type Provider = 'google' | 'github';
const stateOptions: CookieOptions = {
  httpOnly: true, secure: env.NODE_ENV === 'production', sameSite: 'lax',
  path: '/auth/oauth', maxAge: 10 * 60 * 1000,
};
const mfaOptions: CookieOptions = {
  httpOnly: true, secure: env.NODE_ENV === 'production', sameSite: 'strict',
  path: '/auth/mfa/login', maxAge: 5 * 60 * 1000,
};

async function start(provider: Provider, res: Response) {
  const state = randomBytes(32).toString('hex');
  const url = provider === 'google' ? oauthService.getGoogleAuthUrl(state) : oauthService.getGithubAuthUrl(state);
  await redis.set(`oauth:state:${provider}:${state}`, '1', 'EX', 600);
  res.cookie(`oauth_state_${provider}`, state, stateOptions);
  res.redirect(url);
}

async function callback(provider: Provider, req: Request, res: Response) {
  const { code, state } = req.query;
  const saved = req.cookies?.[`oauth_state_${provider}`];
  res.clearCookie(`oauth_state_${provider}`, { ...stateOptions, maxAge: undefined });
  res.set('Referrer-Policy', 'no-referrer');
  try {
    if (typeof code !== 'string' || !code ||
        typeof state !== 'string' || typeof saved !== 'string' ||
        !/^[a-f0-9]{64}$/.test(state) || !/^[a-f0-9]{64}$/.test(saved) ||
        !timingSafeEqual(Buffer.from(state), Buffer.from(saved)) ||
        await redis.del(`oauth:state:${provider}:${state}`) !== 1) {
      return res.redirect(`${env.FRONTEND_URL}/login?error=Invalid+OAuth+State`);
    }
    const clientInfo = { ipAddress: req.ip, userAgent: req.headers['user-agent'] };
    const result = provider === 'google'
      ? await oauthService.handleGoogleCallback(code, clientInfo)
      : await oauthService.handleGithubCallback(code, clientInfo);
    if (result.mfaRequired) {
      res.clearCookie('refreshToken', { path: '/' });
      res.cookie('oauthMfaToken', result.mfaToken, mfaOptions);
      return res.redirect(`${env.FRONTEND_URL}/login?mfa=1`);
    }
    res.clearCookie('oauthMfaToken', { ...mfaOptions, maxAge: undefined });
    res.cookie('refreshToken', result.refreshToken, {
      httpOnly: true, secure: env.NODE_ENV === 'production',
      sameSite: 'strict', maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    return res.redirect(`${env.FRONTEND_URL}/dashboard`);
  } catch {
    return res.redirect(`${env.FRONTEND_URL}/login?error=OAuth+Sign-in+Failed`);
  }
}

export class OAuthController {
  async googleAuth(_req: Request, res: Response) { await start('google', res); }
  async githubAuth(_req: Request, res: Response) { await start('github', res); }
  async googleCallback(req: Request, res: Response) { return callback('google', req, res); }
  async githubCallback(req: Request, res: Response) { return callback('github', req, res); }
}

export const oauthController = new OAuthController();
