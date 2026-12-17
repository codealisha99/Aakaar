import { answerUpToPhotos, errorBox, expect, next, PNG, test } from './fixtures';

test.beforeEach(async ({ page, api: _api }) => {
  await page.goto('/discover');
  await expect(page.getByTestId('question-screen-q_business_identity')).toBeVisible();
});

test('required questions block progress with a specific message', async ({ page }) => {
  await next(page).click();
  await expect(errorBox(page)).toContainText('business name');
  await expect(page.getByTestId('question-screen-q_business_identity')).toBeVisible();

  await page.fill('#identity-name', 'Morrow & Crumb');
  await page.fill('#identity-industry', 'Bakery');
  await next(page).click();
  await page.getByRole('textbox').first().fill('too short');
  await next(page).click();
  await expect(errorBox(page)).toContainText('at least 30 characters');
  // Required questions offer no skip
  await expect(page.getByRole('button', { name: 'Skip for now' })).toHaveCount(0);
});

test('cannot finish without an uploaded photo; a failed upload offers retry', async ({ page, api }) => {
  await answerUpToPhotos(page);
  await next(page).click();
  await expect(errorBox(page)).toContainText('photo or your logo');

  api.failUploads = true;
  await page.setInputFiles('input[type=file]', { name: 'shop.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('[data-testid=material-thumb][data-status=error]')).toBeVisible();
  await next(page).click();
  await expect(errorBox(page)).toContainText('Retry');

  api.failUploads = false;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('[data-testid=material-thumb][data-status=uploaded]')).toBeVisible();
  await next(page).click();
  await expect(page.getByTestId('question-screen-q_visual_style')).toBeVisible();
  expect(api.uploads).toBe(1);
});

test('full flow reaches the review screen with the photo and the logo marked', async ({ page }) => {
  await answerUpToPhotos(page);
  await page.setInputFiles('input[type=file]', { name: 'logo.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('[data-testid=thumb-role][aria-pressed=true]')).toHaveText(/Logo/); // "logo" in the name → logo role
  await next(page).click();
  await page.locator('[data-choice]').first().click();
  await next(page).click();
  await next(page).click(); // optional final notes
  await expect(page.getByTestId('questionnaire-summary')).toBeVisible();
  await expect(page.getByTestId('questionnaire-summary')).toContainText('Morrow & Crumb');
  await expect(page.getByTestId('questionnaire-summary')).toContainText('(Logo)');
  await expect(page.getByTestId('generate-website')).toBeEnabled();
});

test('a refresh keeps answers and position', async ({ page }) => {
  await page.fill('#identity-name', 'Morrow & Crumb');
  await page.fill('#identity-industry', 'Bakery');
  await next(page).click();
  await expect(page.getByTestId('question-screen-q_business_overview')).toBeVisible();
  // Autosave is debounced (350 ms): let the save for this step land before reloading.
  await page.waitForTimeout(900);
  await expect(page.getByTestId('autosave-status')).toHaveText('Saved in this browser');
  await page.reload();
  await expect(page.getByText('Welcome back.')).toBeVisible();
  await expect(page.getByTestId('question-screen-q_business_overview')).toBeVisible();
  await page.getByTestId('nav-back').click(); // back
  await expect(page.locator('#identity-name')).toHaveValue('Morrow & Crumb');
});

test('Hindi switches the questions and the error messages', async ({ page }) => {
  await page.getByRole('button', { name: 'हिं' }).click();
  await expect(page.locator('h1')).toHaveText('सबसे पहले, आपके बिज़नेस का नाम क्या है?');
  await next(page).click();
  await expect(errorBox(page)).toContainText('बिज़नेस का नाम');
});

test('details imported from an existing website are confirmed before use', async ({ page }) => {
  await page.getByRole('button', { name: /Already have a website/ }).click();
  await page.getByLabel('Already have a website?').fill('morrow.example');
  await page.getByRole('button', { name: 'Fill in from my website' }).click();
  await expect(page.getByText('Here’s what we found')).toBeVisible();
  // The owner unticks the email before applying
  await page.getByRole('checkbox').nth(3).uncheck();
  await page.getByRole('button', { name: 'Use selected details' }).click();
  await expect(page.locator('#identity-name')).toHaveValue('Morrow & Crumb');
  await page.fill('#identity-industry', 'Bakery');
  await next(page).click();
  await expect(page.getByRole('textbox').first()).toHaveValue('Slow-fermented sourdough, baked every morning in Mysuru.');
});

test('follow-up hints appear after a pause in a written answer', async ({ page }) => {
  await page.fill('#identity-name', 'Morrow & Crumb');
  await page.fill('#identity-industry', 'Bakery');
  await next(page).click();
  await page.getByRole('textbox').first().fill('We are a small bakery that makes bread and cakes for people nearby.');
  await expect(page.getByText('What does a loaf cost?')).toBeVisible({ timeout: 8000 });
});

test('a continue-on-another-device link restores answers and uploaded photos in a fresh browser', async ({ page, api, browser }) => {
  await answerUpToPhotos(page);
  await page.setInputFiles('input[type=file]', { name: 'shop.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('[data-testid=material-thumb][data-status=uploaded]')).toBeVisible();
  await page.getByRole('button', { name: /Continue on another device/ }).click();
  const link = await page.locator('dialog[open] input').inputValue();
  expect(link).toMatch(/\/discover\?draft=[A-Za-z0-9_-]{22}$/);

  const other = await browser.newContext();
  const page2 = await other.newPage();
  const { signInBrowser, stubApi } = await import('./fixtures');
  await signInBrowser(page2); // the owner signs in on the other device too
  const api2 = await stubApi(page2);
  api.drafts.forEach((v, k) => api2.drafts.set(k, v)); // same server, new device
  await page2.goto(link);
  await expect(page2.getByTestId('question-screen-q_business_materials')).toBeVisible();
  await expect(page2.locator('[data-testid=material-thumb][data-status=uploaded] img')).toHaveAttribute('src', /api\.e2e\.test\/uploads\//);
  await other.close();
});
