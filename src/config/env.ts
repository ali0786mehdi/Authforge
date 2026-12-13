import { z } from 'zod';
import dotenv from 'dotenv';

dotenv.config();

const envSchema = z.object({
  PORT: z.string().default('5000'),
  TRUST_PROXY_HOPS: z.enum(['0', '1']).default('0'),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters long"),
  JWT_REFRESH_SECRET: z.string().min(32, "JWT_REFRESH_SECRET must be at least 32 characters long"),
  MFA_ENCRYPTION_KEY: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_CALLBACK_URL: z.string().optional(),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  GITHUB_CALLBACK_URL: z.string().optional(),
  FRONTEND_URL: z.string().default('http://localhost:3000'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.string().default('587'),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().default('AuthForge <noreply@authforge.dev>'),
}).refine(values => values.JWT_SECRET !== values.JWT_REFRESH_SECRET, {
  message: 'JWT secrets must be different', path: ['JWT_REFRESH_SECRET'],
}).refine(values => values.NODE_ENV !== 'production' || Boolean(values.MFA_ENCRYPTION_KEY), {
  message: 'MFA_ENCRYPTION_KEY is required in production', path: ['MFA_ENCRYPTION_KEY'],
});

const _env = envSchema.safeParse(process.env);

if (!_env.success) {
  console.error('❌ Invalid environment variables:', _env.error.format());
  process.exit(1);
}

export const env = _env.data;
