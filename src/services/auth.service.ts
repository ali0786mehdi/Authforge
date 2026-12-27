import { userRepository } from '../repositories/user.repository';
import { sessionRepository } from '../repositories/session.repository';
import { hashPassword, verifyPassword } from '../utils/hash';
import { generateAccessToken, generateRefreshToken, verifyRefreshToken, generateMfaToken, verifyMfaToken } from '../utils/jwt';
import { ApiError } from '../utils/ApiError';
import { redis } from '../utils/redis';
import { emailVerificationService } from './email-verification.service';
import crypto from 'crypto';
import { authenticator } from 'otplib';
import { decryptMfaSecret, encryptMfaSecret, isLegacyMfaSecret } from '../utils/mfa-crypto';

export class AuthService {
  async register(data: any) {
    const existingUser = await userRepository.findByEmail(data.email);
    if (existingUser) {
      throw new ApiError(409, 'User with this email already exists');
    }

    const passwordHash = await hashPassword(data.password);
    const user = await userRepository.create({
      email: data.email,
      passwordHash,
      firstName: data.firstName,
      lastName: data.lastName,
    });

    // Send verification email (non-blocking — don't fail registration if email fails)
    emailVerificationService.sendVerification(user.id).catch((err) => {
      console.error('Failed to send verification email:', err);
    });

    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
    };
  }

  async login(data: any, clientInfo: any) {
    const user = await userRepository.findByEmail(data.email);
    if (!user || !user.passwordHash) {
      throw new ApiError(401, 'Invalid credentials');
    }

    const isPasswordValid = await verifyPassword(data.password, user.passwordHash);
    if (!isPasswordValid) {
      throw new ApiError(401, 'Invalid credentials');
    }

    // Handle MFA
    if (user.mfaEnabled) {
      const jti = crypto.randomUUID();
      const mfaToken = generateMfaToken({ userId: user.id, authVersion: user.authVersion }, jti);
      return { mfaRequired: true as const, mfaToken };
    }

    return this.createFullSession(user, clientInfo);
  }

  async mfaLogin(mfaToken: string, code: string, clientInfo: any) {
    const payload = verifyMfaToken(mfaToken);

    // 1. Check if token is blacklisted (Single-Use enforcement)
    const isBlacklisted = await redis.get(`blacklist:${payload.jti}`);
    if (isBlacklisted) {
      throw new ApiError(401, 'MFA Token has already been used');
    }

    const user = await userRepository.findById(payload.userId);
    if (!user || !user.mfaEnabled || !user.mfaSecret) {
      throw new ApiError(400, 'Invalid MFA state');
    }

    if (payload.authVersion !== user.authVersion) {
      throw new ApiError(401, 'Credentials changed; sign in again');
    }

    // 2. Verify TOTP code using otplib
    const secret = decryptMfaSecret(user.mfaSecret, user.id);
    const isValid = authenticator.verify({ token: code, secret });

    if (!isValid) {
      throw new ApiError(401, 'Invalid MFA code');
    }

    if (isLegacyMfaSecret(user.mfaSecret)) {
      const upgraded = await userRepository.upgradeMfaSecret(user.id, user.mfaSecret, encryptMfaSecret(secret, user.id));
      if (!upgraded) throw new ApiError(409, 'MFA state changed; sign in again');
    }

    // Atomically consume the challenge so concurrent requests cannot reuse it.
    const consumed = await redis.set(`blacklist:${payload.jti}`, 'true', 'EX', 5 * 60, 'NX');
    if (consumed !== 'OK') {
      throw new ApiError(401, 'MFA Token has already been used');
    }

    // 4. Issue full session
    return this.createFullSession(user, clientInfo);
  }

  private async createFullSession(user: any, clientInfo: any) {
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    const session = await sessionRepository.create({
      userId: user.id,
      ipAddress: clientInfo.ipAddress,
      userAgent: clientInfo.userAgent,
      expiresAt,
    }, user.authVersion);
    if (!session) throw new ApiError(401, 'Credentials changed; sign in again');

    const accessToken = generateAccessToken({ userId: user.id, sessionId: session.id });
    const refreshToken = generateRefreshToken({ userId: user.id, sessionId: session.id });

    return {
      mfaRequired: false as const,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
      },
      accessToken,
      refreshToken,
    };
  }

  async logout(userId: string, sessionId: string, accessToken: string) {
    await sessionRepository.revoke(sessionId);
    await redis.setex(`blacklist:${accessToken}`, 15 * 60, 'true');
  }

  async refresh(token: string, clientInfo: any) {
    const payload = verifyRefreshToken(token);

    const session = await sessionRepository.findById(payload.sessionId);
    if (!session || session.userId !== payload.userId) {
      throw new ApiError(401, 'Session not found');
    }

    if (session.isRevoked) {
      await sessionRepository.revokeAllForUser(payload.userId);
      throw new ApiError(401, 'Session has been revoked due to suspicious activity');
    }

    if (new Date() >= session.expiresAt) {
      throw new ApiError(401, 'Session expired');
    }

    const newExpiresAt = new Date();
    newExpiresAt.setDate(newExpiresAt.getDate() + 7);

    const newSession = await sessionRepository.rotate(session.id, payload.userId, {
      userId: payload.userId,
      ipAddress: clientInfo.ipAddress,
      userAgent: clientInfo.userAgent,
      expiresAt: newExpiresAt,
    });

    if (!newSession) {
      throw new ApiError(401, 'Session is no longer valid');
    }

    const newAccessToken = generateAccessToken({ userId: payload.userId, sessionId: newSession.id });
    const newRefreshToken = generateRefreshToken({ userId: payload.userId, sessionId: newSession.id });

    return {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
    };
  }
}

export const authService = new AuthService();
