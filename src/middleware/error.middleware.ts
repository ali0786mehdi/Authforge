import { Request, Response, NextFunction } from 'express';
import { ApiError } from '../utils/ApiError';
import { logger } from '../utils/logger';
import { env } from '../config/env';

export const errorMiddleware = (err: Error, req: Request, res: Response, next: NextFunction) => {
  let statusCode = 500;
  let message = 'Internal Server Error';

  if (err instanceof ApiError) {
    statusCode = err.statusCode;
    message = err.message;
  }

  if (!(err instanceof ApiError) && 'type' in err) {
    if (err.type === 'entity.parse.failed') {
      statusCode = 400;
      message = 'Malformed JSON request';
    } else if (err.type === 'entity.too.large') {
      statusCode = 413;
      message = 'Request body too large';
    }
  }

  if (statusCode === 500) {
    logger.error(`[Unhandled Error] ${err.message}`, { stack: err.stack });
  }

  if (res.headersSent) return next(err);

  res.status(statusCode).json({
    status: 'error',
    message,
    ...(env.NODE_ENV === 'development' && { stack: err.stack }),
  });
};
