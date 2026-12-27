import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { ApiError } from './ApiError';

export interface JwtPayload {
  userId: string;
  sessionId: string;
}

export interface MfaJwtPayload {
  userId: string;
  authVersion: number;
}

type TokenKind = 'access' | 'refresh' | 'mfa';

function verifyToken(token: string, secret: string, kind: TokenKind) {
  try {
    const payload = jwt.verify(token, secret, { algorithms: ['HS256'] });
    if (typeof payload === 'string' || payload.kind !== kind ||
        typeof payload.userId !== 'string' || !payload.userId ||
        typeof payload.exp !== 'number') {
      throw new Error('Invalid token claims');
    }
    return payload;
  } catch {
    throw new ApiError(401, 'Unauthorized: Invalid or expired token');
  }
}

function verifySessionToken(token: string, secret: string, kind: 'access' | 'refresh'): JwtPayload {
  const payload = verifyToken(token, secret, kind);
  if (typeof payload.sessionId !== 'string' || !payload.sessionId) {
    throw new ApiError(401, 'Unauthorized: Invalid session token');
  }
  return { userId: payload.userId, sessionId: payload.sessionId };
}

export const generateAccessToken = (payload: JwtPayload): string =>
  jwt.sign({ ...payload, kind: 'access' }, env.JWT_SECRET, {
    expiresIn: '15m',
    algorithm: 'HS256',
  });

export const generateRefreshToken = (payload: JwtPayload): string =>
  jwt.sign({ ...payload, kind: 'refresh' }, env.JWT_REFRESH_SECRET, {
    expiresIn: '7d',
    algorithm: 'HS256',
  });

export const verifyAccessToken = (token: string): JwtPayload =>
  verifySessionToken(token, env.JWT_SECRET, 'access');

export const verifyRefreshToken = (token: string): JwtPayload =>
  verifySessionToken(token, env.JWT_REFRESH_SECRET, 'refresh');

export const generateMfaToken = (payload: MfaJwtPayload, jti: string): string =>
  jwt.sign({ ...payload, kind: 'mfa' }, env.JWT_SECRET, {
    expiresIn: '5m',
    algorithm: 'HS256',
    jwtid: jti,
  });

export const verifyMfaToken = (token: string): MfaJwtPayload & { jti: string } => {
  const payload = verifyToken(token, env.JWT_SECRET, 'mfa');
  if (typeof payload.jti !== 'string' || !payload.jti ||
      !Number.isSafeInteger(payload.authVersion) || payload.authVersion < 0) {
    throw new ApiError(401, 'Unauthorized: Invalid MFA token');
  }
  return { userId: payload.userId, authVersion: payload.authVersion, jti: payload.jti };
};
