const { validateRequest } = require('../dist/middleware/validate.middleware');
const { updateProfileSchema } = require('../dist/validators/auth.validator');
test('profile validation strips fields outside the allowed schema', async () => {
  const req = { body: { firstName: 'Test', isEmailVerified: true, passwordHash: 'untrusted' }, query: {}, params: {} };
  const next = jest.fn();
  await validateRequest(updateProfileSchema)(req, {}, next);
  expect(req.body).toEqual({ firstName: 'Test' });
  expect(next).toHaveBeenCalledWith();
});
test('invalid profile fields return 400', async () => {
  const req = { body: { firstName: '' }, query: {}, params: {} };
  const next = jest.fn();
  await validateRequest(updateProfileSchema)(req, {}, next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({statusCode: 400}));
});
