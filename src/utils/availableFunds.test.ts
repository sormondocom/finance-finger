import { describe, it, expect } from 'vitest';
import { computeAvailableFunds, debtMinimumMonthly } from './availableFunds';
import type { DebtAccount, Expense, IncomeSource } from '@/types';

function makeDebt(overrides: Partial<DebtAccount> & { balance: number }): DebtAccount {
  return {
    id: 'debt-1',
    type: 'card',
    name: 'Test Card',
    apr: 20,
    paymentCycle: 'monthly',
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

function makeSource(overrides: Partial<IncomeSource> = {}): IncomeSource {
  return {
    id: 'inc-1',
    memberId: null,
    label: 'Paycheck',
    amount: 3000,
    frequency: 'monthly',
    active: true,
    createdAt: 0,
    ...overrides,
  } as IncomeSource;
}

function makeExpense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: 'exp-1',
    categoryId: 'cat-1',
    memberId: null,
    description: 'Rent',
    amount: 1000,
    date: 0,
    recurring: true,
    recurringFrequency: 'monthly',
    createdAt: 0,
    ...overrides,
  } as Expense;
}

describe('debtMinimumMonthly', () => {
  it('passes a monthly fixed minimum through unchanged', () => {
    const debt = makeDebt({ balance: 2000, minimumPaymentType: 'fixed', minimumPaymentValue: 150 });
    expect(debtMinimumMonthly(debt)).toBeCloseTo(150, 6);
  });

  it('normalises a biweekly minimum to its monthly cost', () => {
    // $100 every two weeks is 26 payments a year, not 24 — $216.67/mo, not $200.
    const debt = makeDebt({
      balance: 5000, paymentCycle: 'biweekly',
      minimumPaymentType: 'fixed', minimumPaymentValue: 100,
    });
    expect(debtMinimumMonthly(debt)).toBeCloseTo(100 * 26 / 12, 6);
  });

  it('applies the percentage rule and the $25 floor', () => {
    // 2% of $300 is $6, floored to $25.
    const debt = makeDebt({ balance: 300, minimumPaymentType: 'percentage', minimumPaymentValue: 2 });
    expect(debtMinimumMonthly(debt)).toBeCloseTo(25, 6);
  });

  it('never exceeds the remaining balance', () => {
    const debt = makeDebt({ balance: 10, minimumPaymentType: 'fixed', minimumPaymentValue: 150 });
    expect(debtMinimumMonthly(debt)).toBeCloseTo(10, 6);
  });

  it('contributes nothing for a paid-off account', () => {
    const debt = makeDebt({ balance: 0, minimumPaymentType: 'fixed', minimumPaymentValue: 150 });
    expect(debtMinimumMonthly(debt)).toBe(0);
  });

  it('contributes nothing when no minimum is configured', () => {
    expect(debtMinimumMonthly(makeDebt({ balance: 2000 }))).toBe(0);
  });
});

describe('computeAvailableFunds', () => {
  it('subtracts debt minimums from the budget surplus', () => {
    const result = computeAvailableFunds(
      [makeSource({ amount: 3200 })],
      [makeExpense({ amount: 2400 })],
      [makeDebt({ balance: 5000, minimumPaymentType: 'fixed', minimumPaymentValue: 350 })],
    );

    expect(result.monthlyIncome).toBeCloseTo(3200, 6);
    expect(result.monthlyExpenses).toBeCloseTo(2400, 6);
    expect(result.surplus).toBeCloseTo(800, 6);
    expect(result.debtMinimums).toBeCloseTo(350, 6);
    expect(result.available).toBeCloseTo(450, 6);
  });

  it('ignores inactive income sources', () => {
    const result = computeAvailableFunds(
      [makeSource({ amount: 3000 }), makeSource({ id: 'inc-2', amount: 900, active: false })],
      [],
      [],
    );
    expect(result.monthlyIncome).toBeCloseTo(3000, 6);
  });

  it('ignores one-time expenses, counting recurring only', () => {
    const result = computeAvailableFunds(
      [makeSource({ amount: 3000 })],
      [
        makeExpense({ amount: 1000 }),
        makeExpense({ id: 'exp-2', amount: 500, recurring: false, recurringFrequency: null }),
      ],
      [],
    );
    expect(result.monthlyExpenses).toBeCloseTo(1000, 6);
    expect(result.available).toBeCloseTo(2000, 6);
  });

  it('normalises non-monthly expense frequencies', () => {
    // A $300 quarterly bill costs $100 a month.
    const result = computeAvailableFunds(
      [makeSource({ amount: 1000 })],
      [makeExpense({ amount: 300, recurringFrequency: 'quarterly' })],
      [],
    );
    expect(result.monthlyExpenses).toBeCloseTo(100, 6);
  });

  it('sums minimums across several debts', () => {
    const result = computeAvailableFunds(
      [makeSource({ amount: 4000 })],
      [makeExpense({ amount: 2000 })],
      [
        makeDebt({ id: 'd1', balance: 5000, minimumPaymentType: 'fixed', minimumPaymentValue: 200 }),
        makeDebt({ id: 'd2', balance: 8000, minimumPaymentType: 'fixed', minimumPaymentValue: 300 }),
      ],
    );
    expect(result.debtMinimums).toBeCloseTo(500, 6);
    expect(result.available).toBeCloseTo(1500, 6);
  });

  it('reports a negative available figure when minimums outrun the surplus', () => {
    // Surplus is real ($200) but the minimums alone cost $500 — there is no
    // extra-payment money, and the shortfall has to be visible rather than clamped.
    const result = computeAvailableFunds(
      [makeSource({ amount: 2200 })],
      [makeExpense({ amount: 2000 })],
      [makeDebt({ balance: 9000, minimumPaymentType: 'fixed', minimumPaymentValue: 500 })],
    );
    expect(result.surplus).toBeCloseTo(200, 6);
    expect(result.available).toBeCloseTo(-300, 6);
  });

  it('returns all zeros for an empty vault', () => {
    expect(computeAvailableFunds([], [], [])).toEqual({
      monthlyIncome: 0,
      monthlyExpenses: 0,
      surplus: 0,
      debtMinimums: 0,
      available: 0,
    });
  });
});
