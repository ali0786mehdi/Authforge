jest.mock('../dist/repositories/org.repository', () => ({ orgRepository: { getMember: jest.fn() } }));
const { orgRepository } = require('../dist/repositories/org.repository');
const { requireOrganization, requireRole } = require('../dist/middleware/rbac.middleware');
const { registerSchema, resetRequestSchema, emailRequestSchema, organizationCreateSchema, organizationMemberSchema } = require('../dist/validators/auth.validator');
const response = () => { const res = {}; res.status = jest.fn().mockReturnValue(res); res.json = jest.fn().mockReturnValue(res); return res; };
const token = 'a'.repeat(64);
test('registration rejects passwords exceeding bcrypt UTF-8 byte limit', () => {
  expect(registerSchema.safeParse({ body: { email: 'test@example.test', password: 'é'.repeat(37) } }).success).toBe(false);
  expect(registerSchema.safeParse({ body: { email: 'test@example.test', password: 'é'.repeat(36) } }).success).toBe(true);
});
test('recovery requires valid token and bounded password', () => {
  expect(resetRequestSchema.safeParse({body:{token,newPassword:'valid-password'}}).success).toBe(true);
  expect(resetRequestSchema.safeParse({body:{token:'bad',newPassword:'valid-password'}}).success).toBe(false);
  expect(resetRequestSchema.safeParse({body:{token,newPassword:'a'.repeat(73)}}).success).toBe(false);
  expect(emailRequestSchema.safeParse({body:{email:{invalid:true}}}).success).toBe(false);
});
test('organization input rejects invalid role and empty slug', () => {
  expect(organizationMemberSchema.safeParse({body:{email:'test@example.test',role:'SUPERADMIN'}}).success).toBe(false);
  expect(organizationCreateSchema.safeParse({body:{name:'---'}}).success).toBe(false);
  expect(organizationCreateSchema.safeParse({body:{name:' Test team '}}).data.body.name).toBe('Test team');
});
test('organization path/header mismatch is rejected before membership lookup', async () => {
  const req = {params:{id:'org-a'},header:()=> 'org-b',user:{userId:'user-1'}};
  const res = response(); const next = jest.fn();
  await requireOrganization(req,res,next);
  expect(res.status).toHaveBeenCalledWith(400);
  expect(orgRepository.getMember).not.toHaveBeenCalled();
  expect(next).not.toHaveBeenCalled();
});
test('matching organization requires actual membership', async () => {
  orgRepository.getMember.mockResolvedValueOnce(null);
  const req = {params:{id:'org-a'},header:()=> 'org-a',user:{userId:'user-1'}};
  const res=response(); const next=jest.fn();
  await requireOrganization(req,res,next);
  expect(res.status).toHaveBeenCalledWith(403);
  expect(next).not.toHaveBeenCalled();
});
test('member cannot perform administrator operation', () => {
  const res=response(); const next=jest.fn();
  requireRole(['OWNER','ADMIN'])({organization:{id:'org-a',role:'MEMBER'}},res,next);
  expect(res.status).toHaveBeenCalledWith(403);
  expect(next).not.toHaveBeenCalled();
});
