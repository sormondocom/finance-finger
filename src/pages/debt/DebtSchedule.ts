import { amortizeSingleCard } from '@/engine/amortize';
import { fmtCents } from '@/utils/finance';
import { escapeHtml } from '@/utils/escapeHtml';
import type { DebtAccount, DebtAccountType, PaymentCycle, CardCharge } from '@/types';
import { userLocale } from '@/utils/locale';
import { buildExtraPaymentField } from './ExtraPaymentField';
import type { AvailableFunds } from '@/utils/availableFunds';

const DEBT_TYPE_ICONS: Record<DebtAccountType, string> = {
  card: '💳', mortgage: '🏠', medical: '🏥', loan: '💼', vehicle: '🚗',
};

const PERIODS_PER_YEAR_MAP: Record<PaymentCycle, number> = {
  weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12,
};

function buildScheduleTable(
  schedule: ReturnType<typeof amortizeSingleCard>['schedule'],
  account: DebtAccount,
  overrides: Map<number, number>,
  onPaymentChange: (period: number, value: number | null) => void,
): HTMLElement {
  const table = document.createElement('table');
  table.className = 'schedule-table';

  table.innerHTML = `
    <thead>
      <tr>
        <th>#</th>
        <th>Date</th>
        <th>Payment</th>
        <th>Interest</th>
        <th>Principal</th>
        <th>Balance</th>
      </tr>
    </thead>
  `;

  const tbody = document.createElement('tbody');
  schedule.forEach((row) => {
    const tr = document.createElement('tr');
    if (overrides.has(row.period)) tr.classList.add('schedule-row-custom');
    tr.innerHTML = `
      <td>${row.period}</td>
      <td>${row.date.toLocaleDateString(userLocale, { month: 'short', day: 'numeric', year: 'numeric' })}</td>
      <td>
        <input type="number" class="schedule-payment-input" min="0" step="10"
          data-period="${row.period}" value="${row.payment.toFixed(2)}"
          data-testid="schedule-payment-input"
          title="Type a custom payment for this period. Clear the field to go back to the default." />
      </td>
      <td class="interest-cell">${fmtCents.format(row.interest)}</td>
      <td>${fmtCents.format(row.principal)}</td>
      <td class="balance-cell">${fmtCents.format(row.remainingBalance)}</td>
    `;
    tbody.appendChild(tr);
  });

  // Delegated listener survives the whole tbody rather than one per input —
  // every edit rebuilds this table from scratch anyway, so per-row listeners
  // would just be thrown away and re-added on every keystroke's commit.
  tbody.addEventListener('change', (e) => {
    const input = (e.target as HTMLElement).closest<HTMLInputElement>('input.schedule-payment-input');
    if (!input) return;
    const period = Number(input.dataset['period']);
    const raw = input.value.trim();
    if (raw === '') { onPaymentChange(period, null); return; }
    const parsed = parseFloat(raw);
    onPaymentChange(period, Number.isFinite(parsed) ? Math.max(0, parsed) : null);
  });

  table.appendChild(tbody);

  const totalInterest = schedule.reduce((s, r) => s + r.interest, 0);
  const totalPayment  = schedule.reduce((s, r) => s + r.payment, 0);
  const tfoot = document.createElement('tfoot');
  tfoot.style.cssText = 'background:var(--color-bg-sunken);font-weight:600;position:sticky;bottom:0';
  tfoot.innerHTML = `
    <tr>
      <td colspan="2">${schedule.length} payments · ${escapeHtml(account.name)}</td>
      <td>${fmtCents.format(totalPayment)}</td>
      <td class="interest-cell">${fmtCents.format(totalInterest)}</td>
      <td>${fmtCents.format(totalPayment - totalInterest)}</td>
      <td>$0.00</td>
    </tr>
  `;
  table.appendChild(tfoot);

  return table;
}

export interface SchedulePanelCallbacks {
  onAccountChange: (accountId: string) => void;
  onExtraPaymentChange: (extra: number) => void;
  /** value === null means "clear this period's override, go back to the default". */
  onOverrideChange: (accountId: string, period: number, value: number | null) => void;
  onResetOverrides: (accountId: string) => void;
}

export function buildSchedulePanel(
  accounts: DebtAccount[],
  selectedAccountId: string | null,
  horizonYears: number,
  extraPayment: number,
  funds: AvailableFunds,
  scheduleOverrides: Map<string, Map<number, number>>,
  callbacks: SchedulePanelCallbacks,
): HTMLElement {
  const panel = document.createElement('div');
  panel.className = 'card';

  const h2 = document.createElement('h3');
  h2.className = 'font-serif';
  h2.style.cssText = 'font-size:var(--text-xl);margin-bottom:var(--space-4)';
  h2.textContent = 'Amortization Schedule';
  panel.appendChild(h2);

  const controls = document.createElement('div');
  controls.className = 'schedule-controls';

  const select = document.createElement('select');
  select.id = 'schedule-select';
  accounts.forEach((a) => {
    const opt = document.createElement('option');
    opt.value = a.id;
    opt.textContent = `${DEBT_TYPE_ICONS[a.type]} ${a.name}`;
    opt.selected = a.id === selectedAccountId;
    select.appendChild(opt);
  });

  const extraLabel = document.createElement('span');
  extraLabel.className = 'text-xs text-muted';
  extraLabel.textContent = 'Add an extra payment below, or click into any Payment cell to set a custom amount for that period.';

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'schedule-reset-btn';
  resetBtn.setAttribute('data-testid', 'schedule-reset-all');
  resetBtn.textContent = '↺ Reset to minimum payments';
  resetBtn.title = 'Clear the extra payment and every custom amount for this account, back to the plain pre-calculated schedule.';
  resetBtn.hidden = true;
  resetBtn.addEventListener('click', () => {
    callbacks.onResetOverrides(select.value);
    // Clearing the extra-payment input and dispatching its own 'input' event
    // reuses ExtraPaymentField's existing handler — it sets currentExtra = 0,
    // persists that via onExtraPaymentChange, and re-renders the table — so
    // this one click clears both the flat extra payment and every per-period
    // override for this account in a single, consistent pass.
    const extraInput = extraField.querySelector<HTMLInputElement>('#schedule-extra-payment')!;
    extraInput.value = '';
    extraInput.dispatchEvent(new Event('input', { bubbles: true }));
  });

  controls.appendChild(select);
  controls.appendChild(extraLabel);
  controls.appendChild(resetBtn);
  panel.appendChild(controls);

  let currentExtra = extraPayment;

  const extraField = buildExtraPaymentField({
    id: 'schedule-extra-payment',
    label: 'Extra payment',
    hint: 'Added to the minimum payment every period that has no custom amount of its own.',
    initialValue: currentExtra,
    funds,
    onChange: (value) => {
      currentExtra = value;
      callbacks.onExtraPaymentChange(value);
      renderTable(select.value);
    },
  });
  panel.appendChild(extraField);

  const summaryWrap = document.createElement('div');
  panel.appendChild(summaryWrap);

  const tableWrap = document.createElement('div');
  tableWrap.className = 'schedule-table-wrap';
  panel.appendChild(tableWrap);

  const renderTable = (accountId: string) => {
    const a = accounts.find((x) => x.id === accountId);
    if (!a) return;
    const maxPeriods = horizonYears * PERIODS_PER_YEAR_MAP[a.paymentCycle];
    const accountOverrides = scheduleOverrides.get(accountId) ?? new Map<number, number>();
    const result = amortizeSingleCard(a, currentExtra, new Date(), maxPeriods, accountOverrides);
    const truncated = result.schedule.length >= maxPeriods && (result.schedule[result.schedule.length - 1]?.remainingBalance ?? 0) > 0;

    resetBtn.hidden = accountOverrides.size === 0 && currentExtra === 0;

    summaryWrap.innerHTML = '';
    if (currentExtra > 0 || accountOverrides.size > 0) {
      // Baseline is always the untouched minimum-only schedule — what the
      // flat extra payment AND any custom per-period payments both compare
      // against, so "savings" always means "vs. doing nothing extra."
      const baseline = amortizeSingleCard(a, 0, new Date(), maxPeriods);
      if (baseline.debtFreeDate != null && result.debtFreeDate != null) {
        const periodsSaved = baseline.periodsToPayoff - result.periodsToPayoff;
        const interestSaved = baseline.totalInterest - result.totalInterest;
        if (interestSaved > 0) {
          const banner = document.createElement('div');
          banner.className = 'savings-banner';
          banner.style.marginBottom = 'var(--space-4)';
          banner.innerHTML = `
            <span class="savings-banner-icon">🎉</span>
            <div>
              <strong>You'd save ${fmtCents.format(interestSaved)} in interest</strong>
              ${periodsSaved > 0 ? ` and pay this off <strong>${periodsSaved} payment${periodsSaved === 1 ? '' : 's'} sooner</strong>` : ''}.
            </div>
          `;
          summaryWrap.appendChild(banner);
        }
      }
    }

    tableWrap.innerHTML = '';
    if (truncated) {
      const note = document.createElement('p');
      note.className = 'schedule-truncated-note';
      note.textContent = `Showing first ${horizonYears} years. Balance not paid off within this horizon — adjust the horizon above or add a higher payment.`;
      tableWrap.appendChild(note);
    }
    tableWrap.appendChild(buildScheduleTable(result.schedule, a, accountOverrides, (period, value) => {
      callbacks.onOverrideChange(accountId, period, value);
      renderTable(accountId);
    }));
  };

  select.addEventListener('change', () => {
    callbacks.onAccountChange(select.value);
    renderTable(select.value);
  });

  if (selectedAccountId) renderTable(selectedAccountId);

  return panel;
}

export function buildMerchantSummary(charges: CardCharge[]): HTMLElement {
  const card = document.createElement('div');
  card.className = 'card merchant-summary';

  const heading = document.createElement('div');
  heading.className = 'merchant-summary-heading';
  heading.innerHTML = `<h2 class="font-serif">Spending by Merchant</h2><span class="merchant-summary-subtitle">All card charges · ranked by total</span>`;
  card.appendChild(heading);

  const merchantTotals = new Map<string, { total: number; count: number }>();
  charges.forEach((c) => {
    const entry = merchantTotals.get(c.merchant) ?? { total: 0, count: 0 };
    entry.total += c.amount;
    entry.count += 1;
    merchantTotals.set(c.merchant, entry);
  });

  const sorted = [...merchantTotals.entries()]
    .sort((a, b) => b[1].total - a[1].total)
    .slice(0, 15);

  const maxTotal = sorted[0]?.[1].total ?? 1;

  const list = document.createElement('div');
  list.className = 'merchant-summary-list';

  sorted.forEach(([merchant, { total, count }], idx) => {
    const row = document.createElement('div');
    row.className = 'merchant-summary-row';
    row.innerHTML = `
      <div class="merchant-summary-bar-bg" style="transform:scaleX(${(total / maxTotal).toFixed(3)})"></div>
      <span class="merchant-summary-rank">${idx + 1}</span>
      <span class="merchant-summary-name">${merchant}</span>
      <span class="merchant-summary-count">${count} charge${count !== 1 ? 's' : ''}</span>
      <span class="merchant-summary-amount">${fmtCents.format(total)}</span>
    `;
    list.appendChild(row);
  });

  card.appendChild(list);
  return card;
}
