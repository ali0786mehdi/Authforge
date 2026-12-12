import { Request, Response, NextFunction } from 'express';
import { ZodType, ZodError } from 'zod';
import { ApiError } from '../utils/ApiError';

export const validateRequest = (schema: ZodType<{ body?: unknown; query?: unknown; params?: unknown }>) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = await schema.parseAsync({
        body: req.body,
        query: req.query,
        params: req.params,
      });
      if ('body' in parsed) req.body = parsed.body;
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const message = error.issues.map((e) => `${e.path.join('.')}: ${e.message}`).join(', ');
        next(new ApiError(400, `Validation Error: ${message}`));
      } else {
        next(error);
      }
    }
  };
};
