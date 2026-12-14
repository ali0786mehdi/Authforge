import { test, expect } from '@playwright/test';

test('login handles rejected credentials', async ({ page }) => {
  await page.route('**/auth/login', route => route.fulfill({
    status: 401, json: { status: 'error', message: 'Invalid credentials' },
  }));
  await page.goto('/login');
  await page.getByLabel('Email').fill('test@example.test');
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Invalid credentials', { exact: true })).toBeVisible();
});

test('password login handles MFA challenge before creating session', async ({ page }) => {
  await page.route('**/auth/login', route => route.fulfill({
    json: { status: 'success', data: { mfaRequired: true, mfaToken: 'test-challenge' } },
  }));
  await page.route('**/auth/mfa/login', async route => {
    expect(route.request().postDataJSON()).toEqual({ mfaToken: 'test-challenge', code: '123456' });
    await route.fulfill({ status: 401, json: { status: 'error', message: 'Invalid MFA code' } });
  });
  await page.goto('/login');
  await page.getByLabel('Email').fill('test@example.test');
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Two-Factor Authentication')).toBeVisible();
  await page.getByLabel('Authentication Code').fill('123456');
  await page.getByRole('button', { name: 'Verify Code' }).click();
  await expect(page.getByText('Invalid MFA code', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('accessToken'))).toBeNull();
});

test('OAuth MFA redirect uses cookie-based challenge without URL token', async ({ page }) => {
  await page.route('**/auth/mfa/login', async route => {
    expect(route.request().postDataJSON()).toEqual({ code: '123456' });
    await route.fulfill({ status: 401, json: { status: 'error', message: 'Invalid MFA code' } });
  });
  await page.goto('/login?mfa=1');
  await expect(page.getByText('Two-Factor Authentication')).toBeVisible();
  await page.getByLabel('Authentication Code').fill('123456');
  await page.getByRole('button', { name: 'Verify Code' }).click();
  await expect(page.getByText('Invalid MFA code', { exact: true })).toBeVisible();
});

test('successful login never persists access token and reload restores session from cookie', async ({ page }) => {
  let refreshed = false;
  await page.route('**/auth/login', route => route.fulfill({
    json: {status:'success',data:{user:{id:'u1',email:'test@example.test'},accessToken:'initial-access'}},
  }));
  await page.route('**/auth/refresh', route => {
    refreshed = true;
    return route.fulfill({json:{status:'success',data:{accessToken:'restored-access'}}});
  });
  await page.route('**/auth/profile', async route => {
    expect(route.request().headers().authorization).toBe(refreshed ? 'Bearer restored-access' : 'Bearer initial-access');
    await route.fulfill({json:{status:'success',data:{id:'u1',email:'test@example.test',firstName:'Test',lastName:'User',isEmailVerified:true,mfaEnabled:false}}});
  });
  await page.route('**/orgs', route => route.fulfill({json:{status:'success',data:[]}}));
  await page.goto('/login');
  await page.evaluate(()=>localStorage.setItem('accessToken','legacy-token'));
  await page.getByLabel('Email').fill('test@example.test');
  await page.getByLabel('Password',{exact:true}).fill('test-password');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('button',{name:/log\s*out|sign out/i})).toBeVisible();
  expect(await page.evaluate(()=>[localStorage.getItem('accessToken'),sessionStorage.getItem('accessToken')])).toEqual([null,null]);
  expect(refreshed).toBe(false);
  await page.reload();
  await expect(page.getByRole('button',{name:/log\s*out|sign out/i})).toBeVisible();
  expect(refreshed).toBe(true);
  expect(await page.evaluate(()=>localStorage.getItem('accessToken'))).toBeNull();
});
