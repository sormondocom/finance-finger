import { calcMinPayment, PERIODS_PER_YEAR } from '@/engine/amortize';
import { toMonthly, sourceMonthly } from '@/utils/finance';
import type { DebtAccount, Expense, IncomeSource } from '@/types';

// ── Available funds ───────────────────────────────────────────────────────────
//
//   monthlyIncome   − active income sources, normalised to monthly
//   monthlyExpenses − recurring expenses only, normalised to monthly
//   surplus         = income − expenses        ← the Budget page's headline figure
//   debtMinimums    − every debt's minimum payment, normalised to monthly
//   available       = surplus − debtMinimums   ← what can actually go toward EXTRA payment
//
// `available` exists because debt minimums are not Expense records — debt lives in
// its own store — so `surplus` alone silently treats obligated minimum payments as
// free money. The amortization engine already pays each minimum internally, so an
// `extraPayment` sourced from raw surplus would spend the same dollars twice.

export interface AvailableFunds {
  monthlyIncome: number;
  monthlyExpenses: number;
  surplus: number;
  debtMinimums: number;
  available: number;
}

/**
 * Monthly-equivalent minimum payment for one debt account. The engine's minimum is
 * per *payment cycle*, so a biweekly $100 minimum costs $100 × 26/12 ≈ $216.67 a
 * month — not $100. Uses the engine's own calcMinPayment so the percentage/$25-floor
 * rules can never drift from what the schedule actually charges.
 */
export function debtMinimumMonthly(account: DebtAccount): number {
  const perPeriod = calcMinPayment(account, account.balance);
  return perPeriod * PERIODS_PER_YEAR[account.paymentCycle] / 12;
}

export function computeAvailableFunds(
  sources: IncomeSource[],
  expenses: Expense[],
  debtAccounts: DebtAccount[],
): AvailableFunds {
  const monthlyIncome = sources
    .filter((s) => s.active)
    .reduce((sum, s) => sum + sourceMonthly(s), 0);

  const monthlyExpenses = expenses
    .filter((e) => e.recurring)
    .reduce((sum, e) => sum + toMonthly(e.amount, e.recurringFrequency ?? 'monthly'), 0);

  const debtMinimums = debtAccounts.reduce((sum, a) => sum + debtMinimumMonthly(a), 0);
  const surplus = monthlyIncome - monthlyExpenses;

  return {
    monthlyIncome,
    monthlyExpenses,
    surplus,
    debtMinimums,
    available: surplus - debtMinimums,
  };
}
