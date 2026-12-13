import { Router } from 'express';
import { authController } from '../controllers/auth.controller';
import { validateRequest } from '../middleware/validate.middleware';
import { authenticate } from '../middleware/auth.middleware';
import { authLimiter } from '../middleware/rateLimit.middleware';
import { asyncHandler } from '../utils/asyncHandler';
import {
  registerSchema,
  loginSchema,
  updateProfileSchema,
  changePasswordSchema,
} from '../validators/auth.validator';

const router = Router();

// Public Routes (with rate limiting)
router.post('/register', authLimiter, validateRequest(registerSchema), asyncHandler(authController.register));
router.post('/login', authLimiter, validateRequest(loginSchema), asyncHandler(authController.login));
router.post('/refresh', asyncHandler(authController.refresh));

// Protected Routes
router.use(authenticate);
router.post('/logout', asyncHandler(authController.logout));
router.get('/profile', asyncHandler(authController.getProfile));
router.patch('/profile', validateRequest(updateProfileSchema), asyncHandler(authController.updateProfile));
router.patch('/password', authLimiter, validateRequest(changePasswordSchema), asyncHandler(authController.changePassword));
router.delete('/account', asyncHandler(authController.deleteAccount));

export const authRoutes = router;

