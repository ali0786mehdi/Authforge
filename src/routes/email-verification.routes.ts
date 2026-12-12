import { Router } from 'express';
import { emailVerificationController } from '../controllers/email-verification.controller';
import { asyncHandler } from '../utils/asyncHandler';
import { sensitiveEndpointLimiter } from '../middleware/rateLimit.middleware';

import { validateRequest } from '../middleware/validate.middleware';
import { emailRequestSchema, verificationRequestSchema } from '../validators/auth.validator';

const router = Router();

// Public Routes
router.post('/verify-email', sensitiveEndpointLimiter, validateRequest(verificationRequestSchema), asyncHandler(emailVerificationController.verify));
router.post('/resend-verification', sensitiveEndpointLimiter, validateRequest(emailRequestSchema), asyncHandler(emailVerificationController.resend));

export const emailVerificationRoutes = router;
