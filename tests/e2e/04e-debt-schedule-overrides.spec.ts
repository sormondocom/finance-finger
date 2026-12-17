/**
 * Amortization Schedule — editable per-period payment overrides.
 *
 * Covers the "what if I paid $1,000 in April and $2,000 in June" scenario-planning
 * grid: each schedule row's Payment cell is an editable input that defaults to the
 * minimum + flat extra payment, but a literal typed amount for one period replaces
 * it entirely and recalculates every period after it — independent of the flat
 * "Extra payment" field and independent of the Payoff Strategy panel's own extra
 * payment, so two separate scenarios can be modelled side by side.
 *
 * Also covers "Reset to minimum payments" — one click clears both the flat extra
 * payment and every custom per-period amount for the selected account, back to
 * the plain pre-calculated (minimum-only) schedule.
 *
 * Account: Scenario Card — $10,000 · 20% APR · $200 fixed minimum (monthly).
 */
import { test, expect } from '@playwright/test';
import { launchExtensionContext } from '../helpers/extension';
import { completeSetupWizard, navigateTo } from '../helpers/setup-wizard';
import type { BrowserContext, Page } from '@playwright/test';

let context: BrowserContext;
let page: Page;
let cleanup: () => Promise<void>;

function paymentInputs() {
  return page.locator('[data-testid="schedule-payment-input"]');
}

function resetBtn() {
  return page.locator('[data-testid="schedule-reset-all"]');
}

async function selectScheduleAccount(nameSubstring: string): Promise<void> {
  const value = await page
    .locator('#schedule-select option')
    .filter({ hasText: nameSubstring })
    .first()
    .getAttribute('value');
  await page.selectOption('#schedule-select', value!);
}

test.beforeAll(async () => {
  const ext = await launchExtensionContext();
  context = ext.context;
  cleanup = ext.cleanup;
  page = await context.newPage();
  await page.goto(ext.extUrl);
  await completeSetupWizard(page);
  await navigateTo(page, 'debt');

  await page.click('[data-testid="add-debt-btn"]');
  await page.fill('#da-name', 'Scenario Card');
  await page.fill('#da-balance', '10000');
  await page.fill('#da-apr', '20');
  await page.fill('#da-limit', '15000');
  await page.click('[data-testid="modal-submit"]');
  await expect(page.locator('[data-testid="modal-dialog"]')).not.toBeVisible();

  // Minimum payment only renders in edit mode.
  const row = page.locator('[data-testid="debt-row"]').filter({ hasText: 'Scenario Card' });
  await row.locator('[data-testid="debt-edit"]').click();
  await page.check('[name="da-min-type"][value="fixed"]');
  await page.fill('#da-min-value', '200');
  await page.click('[data-testid="modal-submit"]');
  await expect(page.locator('[data-testid="modal-dialog"]')).not.toBeVisible();
  await page.locator('#schedule-select').scrollIntoViewIfNeeded();
});

test.afterAll(async () => {
  await cleanup();
});

test('each row defaults to the minimum payment, editable in place', async () => {
  await expect(paymentInputs().nth(0)).toHaveValue('200.00');
  await expect(paymentInputs().nth(1)).toHaveValue('200.00');
  await expect(paymentInputs().nth(0)).not.toBeDisabled();
});

test('the reset control is hidden while nothing has been customized', async () => {
  await expect(resetBtn()).toBeHidden();
});

test('typing a custom payment for one period recalculates every period after it', async () => {
  const baselinePeriod3 = await paymentInputs().nth(2).inputValue();
  const baselineRow3Balance = await page.locator('.schedule-table tbody tr').nth(2).locator('.balance-cell').innerText();

  await paymentInputs().nth(1).fill('1000'); // period 2
  await paymentInputs().nth(1).blur();

  await expect(paymentInputs().nth(1)).toHaveValue('1000.00');
  // Period 1 (before the override) is untouched.
  await expect(paymentInputs().nth(0)).toHaveValue('200.00');
  // Period 3's default payment amount is unchanged (still $200)...
  await expect(paymentInputs().nth(2)).toHaveValue(baselinePeriod3);
  // ...but its resulting balance is now lower, since it inherited a smaller
  // balance from period 2's larger paydown.
  const newRow3Balance = await page.locator('.schedule-table tbody tr').nth(2).locator('.balance-cell').innerText();
  expect(newRow3Balance).not.toBe(baselineRow3Balance);
});

test('the overridden row is visually flagged as custom', async () => {
  const classes = await page.locator('.schedule-table tbody tr').nth(1).getAttribute('class');
  expect(classes).toContain('schedule-row-custom');
  const otherClasses = await page.locator('.schedule-table tbody tr').nth(0).getAttribute('class');
  expect(otherClasses ?? '').not.toContain('schedule-row-custom');
});

test('the reset control appears once a period is customized', async () => {
  await expect(resetBtn()).toBeVisible();
});

test('clearing a single input reverts just that period to the default payment', async () => {
  await paymentInputs().nth(1).fill('');
  await paymentInputs().nth(1).blur();
  await expect(paymentInputs().nth(1)).toHaveValue('200.00');
  await expect(resetBtn()).toBeHidden();
});

test('"Reset to minimum payments" clears both the flat extra payment and every custom row at once', async () => {
  // Set a flat $50/period extra AND a per-period override — two independent
  // sources of "not the plain minimum" at the same time.
  await page.fill('#schedule-extra-payment', '50');
  await expect(paymentInputs().nth(0)).toHaveValue('250.00');

  await paymentInputs().nth(1).fill('1000');
  await paymentInputs().nth(1).blur();
  await expect(paymentInputs().nth(1)).toHaveValue('1000.00');
  await expect(resetBtn()).toBeVisible();

  await resetBtn().click();

  // Back to the plain pre-calculated schedule: no flat extra, no overrides.
  await expect(page.locator('#schedule-extra-payment')).toHaveValue('');
  await expect(paymentInputs().nth(0)).toHaveValue('200.00');
  await expect(paymentInputs().nth(1)).toHaveValue('200.00');
  await expect(resetBtn()).toBeHidden();
});

test('the reset control also appears from the flat extra payment alone, with no per-period override', async () => {
  await page.fill('#schedule-extra-payment', '25');
  await expect(resetBtn()).toBeVisible();
  await resetBtn().click();
  await expect(page.locator('#schedule-extra-payment')).toHaveValue('');
  await expect(resetBtn()).toBeHidden();
});

test('the flat "Extra payment" default and per-period overrides are independent while both are set', async () => {
  // Set a flat $50/period extra — every row should now default to $250.
  await page.fill('#schedule-extra-payment', '50');
  await expect(paymentInputs().nth(0)).toHaveValue('250.00');

  // Override period 3 to $2,000 — period 1 and 2 keep the $250 flat default.
  await paymentInputs().nth(2).fill('2000');
  await paymentInputs().nth(2).blur();
  await expect(paymentInputs().nth(0)).toHaveValue('250.00');
  await expect(paymentInputs().nth(1)).toHaveValue('250.00');
  await expect(paymentInputs().nth(2)).toHaveValue('2000.00');

  await resetBtn().click();
  await expect(paymentInputs().nth(0)).toHaveValue('200.00');
});

test('a payment that exceeds what is owed is capped — the input reflects the actual amount applied', async () => {
  // The last row's remaining balance + interest is small; typing a huge
  // override for that period must still only show the real payoff amount.
  const lastInput = paymentInputs().last();
  await lastInput.fill('999999');
  await lastInput.blur();

  const applied = await lastInput.inputValue();
  expect(parseFloat(applied)).toBeLessThan(999_999);
  await expect(page.locator('.schedule-table tbody tr').last().locator('.balance-cell')).toContainText('$0.00');

  await resetBtn().click();
});

test('overrides are kept per-account when switching accounts and back', async () => {
  await page.click('[data-testid="add-debt-btn"]');
  await page.fill('#da-name', 'Second Card');
  await page.fill('#da-balance', '1000');
  await page.fill('#da-apr', '10');
  await page.fill('#da-limit', '2000');
  await page.click('[data-testid="modal-submit"]');
  await expect(page.locator('[data-testid="modal-dialog"]')).not.toBeVisible();
  await page.locator('#schedule-select').scrollIntoViewIfNeeded();

  // Still on Scenario Card (first account stays selected unless changed) — set an override.
  await paymentInputs().nth(0).fill('900');
  await paymentInputs().nth(0).blur();
  await expect(paymentInputs().nth(0)).toHaveValue('900.00');

  // Switch to Second Card — its own schedule has no overrides.
  await selectScheduleAccount('Second Card');
  await expect(resetBtn()).toBeHidden();

  // Switch back — Scenario Card's override is still there.
  await selectScheduleAccount('Scenario Card');
  await expect(paymentInputs().nth(0)).toHaveValue('900.00');
  await expect(resetBtn()).toBeVisible();

  await resetBtn().click();
});
