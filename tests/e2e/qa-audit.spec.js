import { test, expect } from '@playwright/test';
import { CREDS } from '../backend/_helpers.js';

function attachErrorCollectors(page) {
  const pageErrors = [];
  const consoleErrors = [];
  const failedRequests = [];

  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const locUrl = msg.location()?.url || '';
      if (!locUrl.includes('favicon.ico')) {
        consoleErrors.push(`${msg.text()} @ ${locUrl}`);
      }
    }
  });
  page.on('response', (res) => {
    if (res.status() >= 500) {
      failedRequests.push(`${res.status()} ${res.url()}`);
    }
  });

  return { pageErrors, consoleErrors, failedRequests };
}

async function loginViaUi(page, email, password) {
  await page.goto('/login');
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 20_000 });
}

test.describe('Public storefront, gallery, reviews, about us & responsiveness', () => {
  test('home, catalog, login, signup render cleanly on desktop and mobile with gallery & reviews', async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#gallery')).toBeVisible();
    await expect(page.locator('#reviews')).toBeVisible();
    await expect(page.locator('#about')).toBeVisible();

    // Ensure gallery images load cleanly
    const brokenImages = await page.evaluate(() =>
      Array.from(document.querySelectorAll('img'))
        .filter((img) => img.complete && img.naturalWidth === 0)
        .map((img) => img.src),
    );
    expect(brokenImages).toEqual([]);

    for (const route of ['/', '/catalog', '/login', '/signup']) {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(route);
      await page.waitForLoadState('networkidle');
      const desktopOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(desktopOverflow, `Desktop horizontal overflow on ${route}`).toBe(false);

      await page.setViewportSize({ width: 390, height: 844 });
      const mobileOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(mobileOverflow, `Mobile horizontal overflow on ${route}`).toBe(false);
    }

    expect(errors.pageErrors).toEqual([]);
    expect(errors.consoleErrors).toEqual([]);
    expect(errors.failedRequests).toEqual([]);
  });

  test('unauthenticated users are redirected from protected routes to /login', async ({ page }) => {
    for (const route of ['/bookings', '/vehicles', '/cashier', '/attendant', '/owner']) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/login/);
    }
  });
});

test.describe('Pre-login booking intent & Sign-Up form validation', () => {
  test('preserves package & vehicleType from /catalog through /login <-> /signup and lands on /bookings/new', async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);
    await page.goto('/catalog');
    await page.waitForLoadState('networkidle');

    // Pick SUV tab if visible and click Continue to pick time
    const suvBtn = page.getByRole('button', { name: 'SUV', exact: true });
    if (await suvBtn.isVisible()) {
      await suvBtn.click();
    }
    await page.getByRole('button', { name: /Continue to pick time/i }).click();

    // Redirected to /login with saved selection notice
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByText(/Your wash selection is saved/i)).toBeVisible();

    // Switch to /signup and verify separate First name + Surname inputs & preserved selection banner
    await page.getByRole('link', { name: /Create a customer account/i }).click();
    await expect(page).toHaveURL(/\/signup/);
    await expect(page.getByText(/Your wash selection is saved/i)).toBeVisible();
    await expect(page.locator('#signup-first-name')).toBeVisible();
    await expect(page.locator('#signup-surname')).toBeVisible();

    // Verify inline PH mobile validation
    await page.locator('#signup-first-name').fill('Maria');
    await page.locator('#signup-surname').fill('Santos');
    await page.locator('#signup-phone').fill('12345');
    await page.locator('#signup-email').fill('maria.santos@gmail.com');
    await page.locator('#signup-password').fill('ValidPass123');
    await page.locator('button[type="submit"]').click();
    await expect(page.getByRole('alert')).toContainText(/Philippine mobile number/i);

    // Switch back to /login and sign in as customerA -> must land on /bookings/new?service=...&vehicleType=...
    await page.getByRole('link', { name: /^Sign in$/i }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.locator('input[type="email"]').fill(CREDS.customerA[0]);
    await page.locator('input[type="password"]').fill(CREDS.customerA[1]);
    await page.locator('button[type="submit"]').click();

    await page.waitForURL(/\/bookings\/new/, { timeout: 20_000 });
    expect(page.url()).toContain('service=');
    expect(page.url()).toContain('vehicleType=');

    expect(errors.pageErrors).toEqual([]);
    expect(errors.consoleErrors).toEqual([]);
    expect(errors.failedRequests).toEqual([]);
  });
});

test.describe('Customer & Staff roles E2E smoke + RBAC', () => {
  test('customer can sign in, view core pages including First/Surname profile, and is blocked from staff routes', async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);
    await loginViaUi(page, CREDS.customerA[0], CREDS.customerA[1]);

    for (const route of ['/bookings', '/vehicles', '/bookings/new', '/notifications', '/profile']) {
      await page.goto(route);
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow, `Overflow on customer route ${route}`).toBe(false);
    }

    await expect(page.locator('#prof-first-name')).toBeVisible();
    await expect(page.locator('#prof-surname')).toBeVisible();

    await page.goto('/owner');
    await expect(page).not.toHaveURL(/\/owner/);

    await page.goto('/cashier');
    await expect(page).not.toHaveURL(/\/cashier/);

    expect(errors.pageErrors).toEqual([]);
    expect(errors.consoleErrors).toEqual([]);
    expect(errors.failedRequests).toEqual([]);
  });

  test('cashier can sign in, open Walk-in intake with separate First/Surname fields, and load board cleanly', async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);
    await loginViaUi(page, CREDS.cashier[0], CREDS.cashier[1]);
    await expect(page).toHaveURL(/\/cashier/);
    await page.waitForLoadState('networkidle');

    const walkinBtn = page.getByRole('button', { name: /Walk-in/i }).first();
    await walkinBtn.click();
    await expect(page.locator('#wi-first-name')).toBeVisible();
    await expect(page.locator('#wi-surname')).toBeVisible();

    expect(errors.pageErrors).toEqual([]);
    expect(errors.consoleErrors).toEqual([]);
    expect(errors.failedRequests).toEqual([]);
  });

  test('attendant can sign in and load mobile bay view cleanly', async ({ page }) => {
    const errors = attachErrorCollectors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await loginViaUi(page, CREDS.attendant1[0], CREDS.attendant1[1]);
    await expect(page).toHaveURL(/\/attendant/);
    await page.waitForLoadState('networkidle');

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow, 'Mobile horizontal overflow on /attendant').toBe(false);
    expect(errors.pageErrors).toEqual([]);
    expect(errors.consoleErrors).toEqual([]);
    expect(errors.failedRequests).toEqual([]);
  });

  test('owner can sign in and load reports, settings, staff, and inventory', async ({ page }) => {
    const errors = attachErrorCollectors(page);
    await loginViaUi(page, CREDS.owner[0], CREDS.owner[1]);
    await expect(page).toHaveURL(/\/owner/);

    for (const route of ['/owner', '/owner/settings', '/owner/staff', '/owner/inventory']) {
      await page.goto(route);
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow, `Overflow on owner route ${route}`).toBe(false);
    }

    expect(errors.pageErrors).toEqual([]);
    expect(errors.consoleErrors).toEqual([]);
    expect(errors.failedRequests).toEqual([]);
  });
});
