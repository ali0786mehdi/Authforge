import { Router } from 'express';
import { passwordResetController } from '../controllers/password-reset.controller';
import { asyncHandler } from '../utils/asyncHandler';
import { sensitiveEndpointLimiter } from '../middleware/rateLimit.middleware';

import { validateRequest } from '../middleware/validate.middleware';
import { emailRequestSchema, resetRequestSchema } from '../validators/auth.validator';

const router = Router();

// Public Routes — both rate-limited
router.post('/forgot-password', sensitiveEndpointLimiter, validateRequest(emailRequestSchema), asyncHandler(passwordResetController.forgotPassword));
router.post('/reset-password', sensitiveEndpointLimiter, validateRequest(resetRequestSchema), asyncHandler(passwordResetController.resetPassword));

export const passwordResetRoutes = router;
