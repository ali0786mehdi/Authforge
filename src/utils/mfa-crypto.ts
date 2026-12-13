import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { env } from '../config/env';
import { ApiError } from './ApiError';

const prefix = 'v1:';
const key = () => {
  if (!env.MFA_ENCRYPTION_KEY || !/^[0-9a-f]{64}$/i.test(env.MFA_ENCRYPTION_KEY)) {
    throw new ApiError(503, 'MFA encryption is not configured');
  }
  return Buffer.from(env.MFA_ENCRYPTION_KEY, 'hex');
};

export function encryptMfaSecret(secret: string, userId: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from('authforge:mfa:v1:' + userId));
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return prefix + [iv, cipher.getAuthTag(), ciphertext].map(value => value.toString('hex')).join(':');
}

export function decryptMfaSecret(stored: string, userId: string): string {
  // A legacy base32 value is accepted only for migration after successful TOTP verification.
  if (/^[A-Z2-7]+$/i.test(stored)) return stored;
  const encryptionKey = key();
  try {
    const parts = stored.split(':');
    if (parts.length !== 4 || parts[0] !== 'v1' || !/^[0-9a-f]{24}$/.test(parts[1]) ||
        !/^[0-9a-f]{32}$/.test(parts[2]) || !/^(?:[0-9a-f]{2})+$/.test(parts[3])) throw new Error('Invalid ciphertext');
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey, Buffer.from(parts[1], 'hex'));
    decipher.setAAD(Buffer.from('authforge:mfa:v1:' + userId));
    decipher.setAuthTag(Buffer.from(parts[2], 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(parts[3], 'hex')), decipher.final()]).toString('utf8');
  } catch {
    throw new ApiError(503, 'MFA secret cannot be decrypted');
  }
}
export const isLegacyMfaSecret = (stored: string) => /^[A-Z2-7]+$/i.test(stored);
