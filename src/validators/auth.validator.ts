import { z } from 'zod';

const email = z.string().max(254).email();
const password = z.string().min(8).refine(value => Buffer.byteLength(value, 'utf8') <= 72, 'Password must not exceed 72 UTF-8 bytes');
const token = z.string().regex(/^[a-f0-9]{64}$/);

export const emailRequestSchema = z.object({ body: z.object({ email }) });
export const verificationRequestSchema = z.object({ body: z.object({ token }) });
export const resetRequestSchema = z.object({ body: z.object({ token, newPassword: password }) });
export const organizationCreateSchema = z.object({ body: z.object({ name: z.string().trim().min(1).max(100).refine(value => /[a-z0-9]/i.test(value), 'Name requires a letter or digit') }) });
export const organizationMemberSchema = z.object({ body: z.object({ email, role: z.enum(['OWNER', 'ADMIN', 'MEMBER']) }) });

export const registerSchema = z.object({
  body: z.object({
    email,
    password: password,
    firstName: z.string().min(1).max(50).optional(),
    lastName: z.string().min(1).max(50).optional(),
  }),
});

export const loginSchema = z.object({
  body: z.object({
    email,
    password: z.string().min(1).max(1024),
  }),
});

export const updateProfileSchema = z.object({
  body: z.object({
    firstName: z.string().min(1).max(50).optional(),
    lastName: z.string().min(1).max(50).optional(),
  }),
});

export const changePasswordSchema = z.object({
  body: z.object({
    currentPassword: z.string().min(1).max(1024),
    newPassword: password,
  }),
});
