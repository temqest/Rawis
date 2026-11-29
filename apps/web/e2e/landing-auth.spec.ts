import { expect, test } from '@playwright/test';

const DEV_EMAIL = process.env.RAWI_OPERATOR_EMAIL || 'operator@rawi.local';
const DEV_PASSWORD = process.env.RAWI_OPERATOR_PASSWORD || 'bicol-dev-2026';

test.describe('Rawi Landing Page & Dedicated Operator Sign-In', () => {
  test('renders story-driven Bicol-only landing page with Sign In button and no simulation controls', async ({
    page,
  }) => {
    await page.goto('/');

    await expect(
      page.getByRole('heading', { name: 'Storm outage cascades, mapped before landfall.' })
    ).toBeVisible();
    await expect(page.locator('header')).not.toContainText('Bicol Utility Storm Predictor');
    await expect(page.getByText('In Development', { exact: true })).toBeVisible();
    await expect(page.getByText('Built exclusively for Bicol right now.')).toBeVisible();
    await expect(page.getByTestId('header-auth-link')).toHaveAttribute('href', '/login');
    await expect(page.getByTestId('hero-auth-cta')).toHaveAttribute('href', '/login');
    await expect(page.getByTestId('login-card')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /sign up|register/i })).toHaveCount(0);
  });

  test('redirects unauthenticated /dashboard requests to /login', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByTestId('login-card')).toBeVisible();
    await expect(page.getByText('Public sign-up is closed')).toBeVisible();
  });

  test('navigates from / to /login, validates credentials, opens /dashboard, and signs out', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByTestId('hero-auth-cta').click();
    await expect(page).toHaveURL(/\/login$/);

    await page.getByLabel('Operator Email').fill(DEV_EMAIL);
    await page.getByLabel('Password').fill('wrong-password');
    await page.getByTestId('login-submit').click();

    await expect(page.getByTestId('login-error')).toContainText('Invalid operator credentials');

    await page.getByLabel('Password').fill(DEV_PASSWORD);
    await page.getByTestId('login-submit').click();

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { name: 'Rawi' })).toBeVisible();

    await page.getByTestId('sign-out-btn').click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId('hero-auth-cta')).toBeVisible();
  });
});
