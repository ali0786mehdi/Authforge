import { Request, Response, NextFunction } from 'express';
import { ApiError } from '../utils/ApiError';
import { verifyAccessToken } from '../utils/jwt';
import { redis } from '../utils/redis';
import { sessionRepository } from '../repositories/session.repository';

export const authenticate = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const authHeader = req.headers.authorization;
    const match = authHeader?.match(/^Bearer ([^\s]+)$/i);
    if (!match) {
      throw new ApiError(401, 'Unauthorized: Missing or invalid token');
    }

    const token = match[1];
    const payload = verifyAccessToken(token);
    const isBlacklisted = await redis.get(`blacklist:${token}`);
    if (isBlacklisted) {
      throw new ApiError(401, 'Unauthorized: Token has been revoked');
    }

    const session = await sessionRepository.findById(payload.sessionId);
    if (!session || session.userId !== payload.userId || session.isRevoked ||
        session.expiresAt.getTime() <= Date.now()) {
      throw new ApiError(401, 'Unauthorized: Session is no longer valid');
    }

    (req as any).user = payload;
    next();
  } catch (error: unknown) {
    next(error instanceof ApiError ? error : new ApiError(503, 'Authentication service unavailable'));
  }
};
