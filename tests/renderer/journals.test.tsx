import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { JournalAuditTimeline } from '../../src/renderer/features/accounting/JournalAuditTimeline';
import { JournalsPage } from '../../src/renderer/features/accounting/JournalsPage';
import { store } from '../../src/renderer/store/store';
import { formatAccountingDate, formatJournalAmount } from '../../src/renderer/features/accounting/accountingPresentation';
import { parseMoney } from '../../src/shared/types/money';

function result(description: string) {
  return { ok: true, data: {
    data: [{ id: description, entryNumber: description, description, totalDebit: 0, totalCredit: 0,
      status: 'draft', source: 'manual', entryType: 'general', version: 1 }],
    total: 1, page: 1, pageSize: 25, totalPages: 1,
  } };
}

afterEach(() => { delete window.electronAPI; });

it('displays localized Gregorian dates and round-trips Arabic cents at the supported boundary', () => {
  const displayed = formatJournalAmount(Number.MAX_SAFE_INTEGER, 'ar');
  expect(displayed).toMatch(/٫٩١$/);
  expect(parseMoney(displayed, 'EGP').amount).toBe(Number.MAX_SAFE_INTEGER);
  expect(formatAccountingDate('2024-02-29', 'ar')).toMatch(/٢٩.*٢.*٢٠٢٤/);
  expect(formatAccountingDate('2024-02-30', 'ar')).toBe('2024-02-30');
});

it('debounces search and discards stale journal list responses', async () => {
  let finishOld: ((value: ReturnType<typeof result>) => void) | undefined;
  const invoke = jest.fn().mockImplementation(async (channel, payload) => {
    if (channel === 'journal-entries:options') return { ok: true, data: { actors: [], approvalRequired: false } };
    if (payload.search === 'old') return new Promise((resolve) => { finishOld = resolve; });
    return result(payload.search || 'initial');
  });
  window.electronAPI = { isAvailable: () => true, invoke };
  render(<Provider store={store}><JournalsPage locale="en" /></Provider>);
  const search = screen.getByRole('searchbox', { name: 'Search journals' });
  fireEvent.change(search, { target: { value: 'old' } });
  await waitFor(() => expect(finishOld).toBeDefined());
  fireEvent.change(search, { target: { value: 'latest' } });
  await screen.findByRole('row', { name: /latest/ });
  await act(async () => { finishOld?.(result('old')); });
  expect(screen.queryByRole('row', { name: /\bold\b/ })).toBeNull();
  expect(screen.getByRole('row', { name: /latest/ })).toBeInTheDocument();
});

it('shows exact changed values by stable line ID and preserves partial legacy audit evidence', async () => {
  const invoke = jest.fn().mockResolvedValue({ ok: true, data: {
    page: 1, totalPages: 1, total: 2, data: [
      { id: 'new', action: 'journal_update', result: 'success', timestamp: '2026-01-02',
        previousValues: JSON.stringify({ schemaVersion: 1, header: { totalDebit: 101 }, lines: [{ id: 'a', lineNumber: 1, accountId: 'cash', debitAmount: 101 }] }),
        newValues: JSON.stringify({ schemaVersion: 1, header: { totalDebit: 202 }, lines: [{ id: 'a', lineNumber: 1, accountId: 'bank', debitAmount: 202 }] }) },
      { id: 'legacy', action: 'journal_delete', result: 'success', timestamp: '2026-01-01', previousValues: '{"status":"draft"}' },
    ],
  } });
  window.electronAPI = { isAvailable: () => true, invoke };
  render(<JournalAuditTimeline locale="en" id="historical" revision={0} onClose={jest.fn()} />);
  const update = await screen.findByText(/Draft updated/);
  fireEvent.click(update);
  const line = screen.getByText('Modified 1').parentElement;
  if (!line) throw new Error('Missing audit line change');
  expect(within(line).getByRole('row', { name: 'Debit 1.01 2.02' })).toBeInTheDocument();
  expect(within(line).getByRole('row', { name: 'Account cash bank' })).toBeInTheDocument();
  fireEvent.click(screen.getByText(/Draft deleted/));
  expect(screen.getByText('Full historical snapshots are unavailable.')).toBeInTheDocument();
  expect(screen.getByText('{"status":"draft"}')).toBeInTheDocument();
  expect(invoke).toHaveBeenCalledWith('journal-entries:audit', { id: 'historical', page: 1, pageSize: 25 });
});
