import { expect, test } from '@playwright/test';

const email = process.env.E2E_OWNER_EMAIL ?? 'owner@localhost.test';
const password = process.env.E2E_OWNER_PASSWORD ?? 'ChangeMe12345';
const suffix = Date.now().toString(36).toUpperCase();

test('rejects wrong credentials', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email or mobile number').fill(email);
  await page.getByLabel('Password').fill('definitely-wrong-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Invalid credentials' })).toBeVisible();
});

test('owner sets up a course and batch, admits a student into it, and sees them on the roster', async ({
  page,
}) => {
  // Protected pages redirect to login.
  await page.goto('/students');
  await expect(page).toHaveURL(/\/login\?next=%2Fstudents/);

  await page.getByLabel('Email or mobile number').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/students$/);

  // Subject
  await page.getByRole('link', { name: 'Subjects' }).click();
  await page.getByLabel('Code').fill(`CHM${suffix}`);
  await page.getByLabel('Name').fill(`Chemistry ${suffix}`);
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByRole('cell', { name: `Chemistry ${suffix}` })).toBeVisible();

  // Course
  await page.getByRole('link', { name: 'Courses' }).click();
  await page.getByRole('button', { name: 'New course' }).click();
  await page.getByLabel('Code').fill(`NEET${suffix}`);
  await page.getByLabel('Title').fill(`NEET Foundation ${suffix}`);
  await page.getByLabel('Fee (₹)').fill('35000');
  await page.getByLabel(`CHM${suffix} — Chemistry ${suffix}`).check();
  await page.getByRole('button', { name: 'Create course' }).click();
  await page.getByRole('link', { name: `NEET Foundation ${suffix}` }).click();
  await expect(page.getByRole('heading', { name: `NEET Foundation ${suffix}` })).toBeVisible();
  await expect(page.getByText(`NEET${suffix} · ₹35,000.00`)).toBeVisible();
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText('published', { exact: true })).toBeVisible();

  // Batch
  await page.getByRole('link', { name: 'Batches' }).click();
  await page.getByRole('button', { name: 'New batch' }).click();
  await page.getByLabel('Code').fill(`B${suffix}`);
  await page.getByLabel('Name', { exact: true }).fill(`Evening ${suffix}`);
  await page
    .getByLabel('Course')
    .selectOption({ label: `NEET${suffix} — NEET Foundation ${suffix}` });
  await page.getByLabel('Capacity').fill('30');
  await page.getByLabel('Start date').fill('2030-06-01');
  await page.getByRole('button', { name: 'Create batch' }).click();
  await expect(page.getByRole('link', { name: `Evening ${suffix}` })).toBeVisible();

  // Admission with validation feedback, then success
  await page.getByRole('link', { name: 'Students' }).click();
  await page.getByRole('link', { name: 'New admission' }).click();
  await page.getByRole('button', { name: 'Create admission' }).click();
  await expect(page.getByText('Email or phone is required')).toBeVisible();

  await page.getByLabel('First name').fill('Priya');
  await page.getByLabel('Last name').fill(`Nair ${suffix}`);
  await page.getByLabel('Email').fill(`priya.${suffix.toLowerCase()}@example.test`);
  await page
    .getByLabel('Course')
    .selectOption({ label: `NEET${suffix} — NEET Foundation ${suffix}` });
  await page.getByLabel('Batch').selectOption({ label: `B${suffix} — Evening ${suffix}` });
  await page.getByLabel('Admission status').selectOption('ADMITTED');
  await page.getByRole('button', { name: 'Create admission' }).click();
  await expect(page.getByText('Admission created.')).toBeVisible();
  await expect(page.getByRole('heading', { name: `Priya Nair ${suffix}` })).toBeVisible();
  await expect(page.getByText(`Batch: Evening ${suffix}`)).toBeVisible();

  // Status workflow
  await page.getByRole('button', { name: 'Move to active' }).click();
  await expect(page.getByText('active', { exact: true }).first()).toBeVisible();

  // Roster
  await page.getByRole('link', { name: 'Batches' }).click();
  await page.getByRole('link', { name: `Evening ${suffix}` }).click();
  await expect(page.getByRole('link', { name: `Priya Nair ${suffix}` })).toBeVisible();

  // Sign out ends the session
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login/);
});
