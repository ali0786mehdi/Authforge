import { authenticator } from 'otplib';
import { encryptMfaSecret, decryptMfaSecret, isLegacyMfaSecret } from '../utils/mfa-crypto';
import QRCode from 'qrcode';
import { userRepository } from '../repositories/user.repository';
import { ApiError } from '../utils/ApiError';

export class MfaService {
  async setupMfa(userId: string) {
    const user = await userRepository.findById(userId);
    if (!user) throw new ApiError(404, 'User not found');

    if (user.mfaEnabled) {
      throw new ApiError(400, 'MFA is already enabled');
    }

    // Generate a secure base32 secret
    const secret = authenticator.generateSecret();
    
    // Create the otpauth URI for the authenticator app
    const otpauth = authenticator.keyuri(user.email, 'AuthForge', secret);

    // Save the secret temporarily, but do not enable MFA yet
    const saved = await userRepository.storeMfaEnrollment(userId, encryptMfaSecret(secret, userId));
    if (!saved) throw new ApiError(409, 'MFA is already enabled');

    // Generate the QR code data URL
    const qrCodeUrl = await QRCode.toDataURL(otpauth);

    return { secret, qrCodeUrl };
  }

  async verifyMfaSetup(userId: string, code: string) {
    const user = await userRepository.findById(userId);
    if (!user || !user.mfaSecret) {
      throw new ApiError(400, 'MFA setup not initiated');
    }

    if (user.mfaEnabled) throw new ApiError(409, 'MFA is already enabled');
    const secret = decryptMfaSecret(user.mfaSecret, userId);
    const isValid = authenticator.verify({ token: code, secret });

    if (!isValid) {
      throw new ApiError(400, 'Invalid verification code');
    }

    // Mark MFA as fully enabled
    const encrypted = isLegacyMfaSecret(user.mfaSecret) ? encryptMfaSecret(secret, userId) : user.mfaSecret;
    const enabled = await userRepository.enableMfa(userId, user.mfaSecret, encrypted);
    if (!enabled) throw new ApiError(409, 'MFA enrollment changed; restart setup');

    return { message: 'MFA enabled successfully' };
  }
}

export const mfaService = new MfaService();
