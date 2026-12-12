import { Router } from 'express';
import { orgController } from '../controllers/org.controller';
import { authenticate } from '../middleware/auth.middleware';
import { requireOrganization, requireRole } from '../middleware/rbac.middleware';
import { asyncHandler } from '../utils/asyncHandler';

import { validateRequest } from '../middleware/validate.middleware';
import { organizationCreateSchema, organizationMemberSchema } from '../validators/auth.validator';

const router = Router();

// All organization routes require authentication
router.use(authenticate);

// Global routes (do not require specific org context)
router.post('/', validateRequest(organizationCreateSchema), asyncHandler(orgController.create));
router.get('/', asyncHandler(orgController.list));

// Context-aware routes (require X-Organization-Id header)
router.get(
  '/:id/members', 
  requireOrganization, 
  asyncHandler(orgController.getMembers)
);

router.post(
  '/:id/members', 
  requireOrganization, 
  requireRole(['OWNER', 'ADMIN']),
  validateRequest(organizationMemberSchema), 
  asyncHandler(orgController.addMember)
);

export const orgRoutes = router;
