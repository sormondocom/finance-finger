import { describe, it, expect } from 'vitest';
import { computeBillStatus, computeNextDue } from './billStatus';
import type { Expense } from '@/types';

// ── Helpers ───────────────────────────────────────────────────────────────────

// Use local date constructors throughout — ISO strings parse as UTC midnight
// which resolves to the previous calendar day in UTC- timezones.

function makeExpense(overrides: Partial<Expense>): Expense {
  return {
    id: 'test',
    categoryId: 'cat',
    memberId: null,
    description: 'Test bill',
    amount: 100,
    date: new Date(2025, 11, 1).getTime(), // Dec 1, 2025
    recurring: true,
    recurringFrequency: 'monthly',
    createdAt: 0,
    ...overrides,
  };
}

// ── computeNextDue ────────────────────────────────────────────────────────────

describe('computeNextDue', () => {
  it('returns same month when dueDay is still ahead of lastPaid', () => {
    const lastPaid = new Date(2026, 0, 1); // Jan 1
    const result = computeNextDue(lastPaid, 15, 1);
    expect(result.getFullYear()).toBe(2026);
    expect(result.getMonth()).toBe(0); // January
    expect(result.getDate()).toBe(15);
  });

  it('advances to next month when dueDay has already passed', () => {
    const lastPaid = new Date(2026, 0, 20); // Jan 20
    const result = computeNextDue(lastPaid, 15, 1);
    expect(result.getFullYear()).toBe(2026);
    expect(result.getMonth()).toBe(1); // February
    expect(result.getDate()).toBe(15);
  });

  it('advances quarterly (interval=3)', () => {
    const lastPaid = new Date(2026, 0, 15); // Jan 15
    const result = computeNextDue(lastPaid, 1, 3);
    expect(result.getMonth()).toBe(3); // April
    expect(result.getDate()).toBe(1);
  });

  it('advances annual (interval=12)', () => {
    const lastPaid = new Date(2026, 0, 15); // Jan 15
    const result = computeNextDue(lastPaid, 1, 12);
    expect(result.getFullYear()).toBe(2027);
    expect(result.getMonth()).toBe(0); // January
    expect(result.getDate()).toBe(1);
  });

  it('clamps dueDay=31 to Feb 28 instead of overflowing to March', () => {
    // Quarterly bill with dueDay=31; lastPaid=Oct 31 → next due is Jan 31
    const lastPaid = new Date(2025, 9, 31); // Oct 31
    const result = computeNextDue(lastPaid, 31, 3);
    expect(result.getFullYear()).toBe(2026);
    expect(result.getMonth()).toBe(0); // January
    expect(result.getDate()).toBe(31);
  });

  it('clamps dueDay=31 when target month has 28 days', () => {
    // Annual bill due on 31st; lastPaid=Feb 28, 2025 → next due is Feb 28, 2026
    const lastPaid = new Date(2025, 1, 28); // Feb 28
    const result = computeNextDue(lastPaid, 31, 12);
    expect(result.getFullYear()).toBe(2026);
    expect(result.getMonth()).toBe(1); // February
    expect(result.getDate()).toBe(28);
  });

  it('does not overflow month when setMonth causes a carry', () => {
    // Monthly bill dueDay=31; Jan 31 → Feb should land on Feb 28, not March 3
    const lastPaid = new Date(2026, 0, 31); // Jan 31
    const result = computeNextDue(lastPaid, 31, 1);
    expect(result.getFullYear()).toBe(2026);
    expect(result.getMonth()).toBe(1); // February
    expect(result.getDate()).toBe(28);
  });
});

// ── computeBillStatus ─────────────────────────────────────────────────────────

describe('computeBillStatus', () => {
  it('returns ok for non-recurring expenses', () => {
    const expense = makeExpense({ recurring: false, dueDay: 10 });
    const result = computeBillStatus(expense, new Date(2026, 0, 15));
    expect(result.status).toBe('ok');
    expect(result.dueDayThisMonth).toBeNull();
  });

  it('returns ok when recurring has no dueDay', () => {
    const expense = makeExpense({ recurring: true });
    delete (expense as Partial<typeof expense>).dueDay;
    const result = computeBillStatus(expense, new Date(2026, 0, 15));
    expect(result.status).toBe('ok');
    expect(result.dueDayThisMonth).toBeNull();
  });

  it('returns paid when lastPaid is within the 14-day window before dueDay', () => {
    // dueDay=20; window starts Jan 6; lastPaid Jan 10 is inside the window
    const expense = makeExpense({
      dueDay: 20,
      date: new Date(2026, 0, 10).getTime(),
    });
    const result = computeBillStatus(expense, new Date(2026, 0, 15));
    expect(result.status).toBe('paid');
    expect(result.dueDayThisMonth?.getDate()).toBe(20);
  });

  it('returns past-due when due date already passed and not paid', () => {
    // dueDay=5; window starts Dec 22; lastPaid Dec 1 is outside window
    const expense = makeExpense({
      dueDay: 5,
      date: new Date(2025, 11, 1).getTime(),
    });
    // now=Jan 15 → dueDay 5 already passed
    const result = computeBillStatus(expense, new Date(2026, 0, 15));
    expect(result.status).toBe('past-due');
  });

  it('returns due-soon when due date is within 7 days and not paid', () => {
    // dueDay=18; now=Jan 15 → 3 days until due
    const expense = makeExpense({
      dueDay: 18,
      date: new Date(2025, 11, 1).getTime(),
    });
    const result = computeBillStatus(expense, new Date(2026, 0, 15));
    expect(result.status).toBe('due-soon');
  });

  it('returns ok when due date is far away', () => {
    // dueDay=28; now=Jan 5 → 23 days until due
    const expense = makeExpense({
      dueDay: 28,
      date: new Date(2025, 11, 1).getTime(),
    });
    const result = computeBillStatus(expense, new Date(2026, 0, 5));
    expect(result.status).toBe('ok');
  });

  it('quarterly bill in its due month returns a status other than ok', () => {
    // lastPaid=Oct 1, 2025; quarterly → nextDue=Jan 1, 2026; now=Jan 5 → past-due
    const expense = makeExpense({
      recurringFrequency: 'quarterly',
      dueDay: 1,
      date: new Date(2025, 9, 1).getTime(), // Oct 1
    });
    const result = computeBillStatus(expense, new Date(2026, 0, 5)); // Jan 5
    expect(result.status).toBe('past-due');
    expect(result.dueDayThisMonth).not.toBeNull();
  });

  it('quarterly bill outside its due month returns ok', () => {
    // lastPaid=Oct 1, 2025; nextDue=Jan 1, 2026; now=Feb 15 → wrong month → ok
    const expense = makeExpense({
      recurringFrequency: 'quarterly',
      dueDay: 1,
      date: new Date(2025, 9, 1).getTime(), // Oct 1
    });
    const result = computeBillStatus(expense, new Date(2026, 1, 15)); // Feb 15
    expect(result.status).toBe('ok');
    expect(result.dueDayThisMonth).toBeNull();
  });

  it('quarterly bill paid early in its due month returns paid', () => {
    // dueDay=5; lastPaid=Jan 3 (before the 5th) → computeNextDue returns Jan 5
    // now=Jan 10; nextDue Jan 2026 is current month; paidThisCycle=true → paid
    const expense = makeExpense({
      recurringFrequency: 'quarterly',
      dueDay: 5,
      date: new Date(2026, 0, 3).getTime(), // Jan 3
    });
    const result = computeBillStatus(expense, new Date(2026, 0, 10)); // Jan 10
    expect(result.status).toBe('paid');
    expect(result.dueDayThisMonth?.getDate()).toBe(5);
  });

  it('annual bill uses a 12-month interval', () => {
    // lastPaid=Jan 1, 2025; annual → nextDue=Jan 1, 2026; now=Jan 5, 2026 → past-due
    const expense = makeExpense({
      recurringFrequency: 'annual',
      dueDay: 1,
      date: new Date(2025, 0, 1).getTime(),
    });
    const result = computeBillStatus(expense, new Date(2026, 0, 5));
    expect(result.status).toBe('past-due');
    expect(result.dueDayThisMonth?.getDate()).toBe(1);
  });

  it('quarterly bill due-soon (within 7 days, in due month, not paid)', () => {
    // lastPaid=Oct 20, 2025; nextDue=Jan 20, 2026; now=Jan 17 (3 days away)
    const expense = makeExpense({
      recurringFrequency: 'quarterly',
      dueDay: 20,
      date: new Date(2025, 9, 20).getTime(), // Oct 20
    });
    const result = computeBillStatus(expense, new Date(2026, 0, 17));
    expect(result.status).toBe('due-soon');
  });

  it('quarterly bill ok (in due month, far away, not paid)', () => {
    // lastPaid=Oct 28, 2025; nextDue=Jan 28, 2026; now=Jan 5 (23 days away)
    const expense = makeExpense({
      recurringFrequency: 'quarterly',
      dueDay: 28,
      date: new Date(2025, 9, 28).getTime(), // Oct 28
    });
    const result = computeBillStatus(expense, new Date(2026, 0, 5));
    expect(result.status).toBe('ok');
    expect(result.dueDayThisMonth?.getDate()).toBe(28);
  });

  // ── Regression: paid on/after the due day rolls computeNextDue a full ──────
  // interval forward, which must not make the bill vanish from the month it
  // was actually paid in.

  it('annual bill paid exactly on its due day still shows "paid" that same day (regression)', () => {
    // Created and paid same-day: dueDay=17, lastPaid=Dec 17 2026 (today).
    // computeNextDue rolls forward to Dec 17 2027 since the candidate
    // (midnight) is <= lastPaid (also midnight) — without the prevDue check
    // this returns {status:'ok', dueDayThisMonth:null} and the bill is
    // dropped from December's calendar entirely.
    const expense = makeExpense({
      recurringFrequency: 'annual',
      dueDay: 17,
      date: new Date(2026, 11, 17).getTime(), // Dec 17, 2026
    });
    const result = computeBillStatus(expense, new Date(2026, 11, 17)); // "today" = Dec 17, 2026
    expect(result.status).toBe('paid');
    expect(result.dueDayThisMonth?.getFullYear()).toBe(2026);
    expect(result.dueDayThisMonth?.getMonth()).toBe(11);
    expect(result.dueDayThisMonth?.getDate()).toBe(17);
  });

  it('annual bill paid a few days after its due day still shows "paid" that month (regression)', () => {
    // dueDay=10; paid Dec 15 (5 days late), same month.
    const expense = makeExpense({
      recurringFrequency: 'annual',
      dueDay: 10,
      date: new Date(2026, 11, 15).getTime(), // Dec 15, 2026
    });
    const result = computeBillStatus(expense, new Date(2026, 11, 20)); // Dec 20, 2026
    expect(result.status).toBe('paid');
    expect(result.dueDayThisMonth?.getDate()).toBe(10);
  });

  it('quarterly bill paid exactly on its due day still shows "paid" that same day (regression)', () => {
    const expense = makeExpense({
      recurringFrequency: 'quarterly',
      dueDay: 20,
      date: new Date(2026, 0, 20).getTime(), // Jan 20, 2026
    });
    const result = computeBillStatus(expense, new Date(2026, 0, 20)); // today = Jan 20, 2026
    expect(result.status).toBe('paid');
    expect(result.dueDayThisMonth?.getFullYear()).toBe(2026);
    expect(result.dueDayThisMonth?.getMonth()).toBe(0);
    expect(result.dueDayThisMonth?.getDate()).toBe(20);
  });

  it('annual bill correctly shows past-due/upcoming the following year after being paid on its due day (no stale "paid" leak)', () => {
    // Paid on the due day last year (Dec 17 2025); viewing Dec 2026 — the
    // new cycle is due and unpaid, must not still read as "paid".
    const expense = makeExpense({
      recurringFrequency: 'annual',
      dueDay: 17,
      date: new Date(2025, 11, 17).getTime(), // Dec 17, 2025
    });
    const result = computeBillStatus(expense, new Date(2026, 11, 20)); // Dec 20, 2026 — 3 days past due
    expect(result.status).toBe('past-due');
    expect(result.dueDayThisMonth?.getFullYear()).toBe(2026);
  });

  // ── notYetBilled — nothing has ever been paid against this bill ────────────

  it('notYetBilled with a future due date is suppressed to ok (more than 7 days out)', () => {
    const expense = makeExpense({
      dueDay: 20,
      date: new Date(2026, 2, 20).getTime(), // March 20 — more than a week out
      notYetBilled: true,
    });
    const result = computeBillStatus(expense, new Date(2026, 0, 15)); // Jan 15
    expect(result.status).toBe('ok');
    expect(result.dueDayThisMonth).toBeNull();
  });

  it('notYetBilled with a future due date within 7 days shows due-soon, not paid', () => {
    const expense = makeExpense({
      dueDay: 18,
      date: new Date(2026, 0, 18).getTime(), // Jan 18 — 3 days out
      notYetBilled: true,
    });
    const result = computeBillStatus(expense, new Date(2026, 0, 15)); // Jan 15
    expect(result.status).toBe('due-soon');
    expect(result.dueDayThisMonth?.getDate()).toBe(18);
  });

  it('notYetBilled with a due date today or in the past is past-due, never "paid" — regression guard', () => {
    // This is the exact bug this flag exists to prevent: a brand-new bill
    // whose never-paid due date happens to fall inside the 14-day "paid
    // early" lookback window must not be misread as already paid just
    // because nothing has advanced expense.date yet.
    const expense = makeExpense({
      dueDay: 12,
      date: new Date(2026, 0, 12).getTime(), // Jan 12 — 3 days ago, never paid
      notYetBilled: true,
    });
    const result = computeBillStatus(expense, new Date(2026, 0, 15)); // Jan 15
    expect(result.status).toBe('past-due');
    expect(result.dueDayThisMonth?.getDate()).toBe(12);
  });

  it('notYetBilled with a due date exactly today is past-due (same "due today counts as past-due" convention)', () => {
    const expense = makeExpense({
      dueDay: 15,
      date: new Date(2026, 0, 15).getTime(),
      notYetBilled: true,
    });
    const result = computeBillStatus(expense, new Date(2026, 0, 15));
    expect(result.status).toBe('past-due');
  });
});
