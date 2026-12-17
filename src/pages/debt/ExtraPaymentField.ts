import { fmtCents } from '@/utils/finance';
import type { AvailableFunds } from '@/utils/availableFunds';

export interface ExtraPaymentFieldOptions {
  /** DOM id for the number input — also what E2E tests target. */
  id: string;
  label: string;
  hint: string;
  initialValue: number;
  funds: AvailableFunds;
  onChange: (value: number) => void;
}

/**
 * Extra-payment input backed by the real budget figure, so the number being
 * modelled is grounded in money the user actually has rather than a guess.
 *
 * Deliberately warns instead of clamping: modelling "what if I freed up another
 * $200" is a legitimate use, it just has to be labelled as not-yet-real money.
 */
export function buildExtraPaymentField(opts: ExtraPaymentFieldOptions): HTMLElement {
  const { id, label, hint, initialValue, funds, onChange } = opts;
  const wrap = document.createElement('div');
  wrap.className = 'extra-payment-wrap';

  const row = document.createElement('div');
  row.className = 'extra-payment-row';
  row.innerHTML = `
    <label for="${id}">${label}</label>
    <input id="${id}" type="number" min="0" step="10"
      value="${initialValue || ''}" placeholder="0" />
    <span class="extra-payment-desc">${hint}</span>
  `;
  wrap.appendChild(row);

  const input = row.querySelector<HTMLInputElement>(`#${id}`)!;

  // With no income on file the "available" figure is 0 only because nothing has
  // been entered yet — surfacing it would warn against every value the user types.
  const grounded = funds.monthlyIncome > 0;

  const fundsLine = document.createElement('div');
  fundsLine.className = 'extra-payment-funds';
  fundsLine.setAttribute('data-testid', `${id}-funds`);

  const warning = document.createElement('div');
  warning.className = 'extra-payment-warning';
  warning.setAttribute('data-testid', `${id}-warning`);
  warning.hidden = true;

  if (grounded) {
    if (funds.available > 0) {
      fundsLine.innerHTML = `
        <span class="extra-payment-funds-label">Available from budget</span>
        <span class="extra-payment-funds-value">${fmtCents.format(funds.available)}/mo</span>
        <button type="button" class="extra-payment-apply" data-testid="${id}-apply">Apply all</button>
      `;
      fundsLine.querySelector('button')!.addEventListener('click', () => {
        input.value = String(Math.floor(funds.available * 100) / 100);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    } else {
      fundsLine.innerHTML = `
        <span class="extra-payment-funds-label">Available from budget</span>
        <span class="extra-payment-funds-value negative">${fmtCents.format(0)}/mo</span>
        <span class="extra-payment-funds-note">Your minimums already use the whole surplus.</span>
      `;
    }
    wrap.appendChild(fundsLine);
    wrap.appendChild(warning);
  }

  const syncWarning = (value: number): void => {
    if (!grounded) return;
    const over = value - Math.max(funds.available, 0);
    if (over > 0.005) {
      warning.innerHTML = `⚠ <strong>${fmtCents.format(over)}</strong> more than your budget frees up — you'd need to cut expenses or add income to pay this.`;
      warning.hidden = false;
    } else {
      warning.hidden = true;
    }
  };

  input.addEventListener('input', () => {
    const value = parseFloat(input.value) || 0;
    onChange(value);
    syncWarning(value);
  });

  syncWarning(initialValue);
  return wrap;
}
