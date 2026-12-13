process.env.NODE_ENV='test';
process.env.DATABASE_URL='postgresql://test:test@localhost:5432/test';
process.env.REDIS_URL='redis://localhost:6379';
process.env.JWT_SECRET='test-access-secret-not-for-production-1234';
process.env.JWT_REFRESH_SECRET='test-refresh-secret-not-for-production-1234';
process.env.MFA_ENCRYPTION_KEY='11'.repeat(32);
const {encryptMfaSecret,decryptMfaSecret,isLegacyMfaSecret}=require('../dist/utils/mfa-crypto');
const secret='JBSWY3DPEHPK3PXP';
test('MFA ciphertext round trips and uses a unique IV',()=>{
  const first=encryptMfaSecret(secret,'user-a');
  const second=encryptMfaSecret(secret,'user-a');
  expect(first).not.toBe(second);
  expect(first).not.toContain(secret);
  expect(decryptMfaSecret(first,'user-a')).toBe(secret);
});
test('MFA ciphertext is bound to its user',()=>{
  expect(()=>decryptMfaSecret(encryptMfaSecret(secret,'user-a'),'user-b')).toThrow();
});
test('tampered ciphertext fails closed',()=>{
  const encoded=encryptMfaSecret(secret,'user-a');
  const last=encoded.slice(-1);
  expect(()=>decryptMfaSecret(encoded.slice(0,-1)+(last==='0'?'1':'0'),'user-a')).toThrow();
});
test('legacy base32 is identifiable for lazy migration',()=>{
  expect(isLegacyMfaSecret(secret)).toBe(true);
  expect(decryptMfaSecret(secret,'user-a')).toBe(secret);
  expect(isLegacyMfaSecret(encryptMfaSecret(secret,'user-a'))).toBe(false);
});
