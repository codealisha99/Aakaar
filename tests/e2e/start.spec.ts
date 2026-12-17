import { test, expect } from '@playwright/test';
import { stubApi } from './fixtures';

// Signed-out visitors: every way in goes through sign-up (or sign-in), then on to where they were going.

test.beforeEach(async ({ page }) => {
  await stubApi(page);
});

async function signUp(page: import('@playwright/test').Page) {
  await page.waitForLoadState('networkidle'); // the form works once React has hydrated it
  await page.fill('#acct-name', 'Asha');
  await page.fill('#acct-email', 'asha@example.com');
  await page.fill('#acct-password', 'chai-1234');
  await page.getByRole('button', { name: 'Create my account' }).click();
}

test('Start your website asks a new visitor to sign up, then opens the dashboard', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Sign in' })).toHaveCount(0);
  await page.getByRole('link', { name: /Start your website/ }).first().click();
  await expect(page).toHaveURL(/\/signin\?mode=signup/);
  await signUp(page);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText('Namaste, Asha.')).toBeVisible();
});

test('the questions need an account and pick up where the link pointed after signing up', async ({ page }) => {
  await page.goto('/discover?draft=abc');
  await expect(page).toHaveURL(/\/signin\?mode=signup&next=%2Fdiscover%3Fdraft%3Dabc/);
  await signUp(page);
  await expect(page).toHaveURL(/\/discover\?draft=abc$/);
  await expect(page.getByTestId('question-screen-q_business_identity')).toBeVisible();
});

test('a sign-in link cannot send someone to another site afterwards', async ({ page }) => {
  await page.goto('/signin?mode=signup&next=//evil.example/');
  await signUp(page);
  await expect(page).toHaveURL(/\/dashboard$/);
});
