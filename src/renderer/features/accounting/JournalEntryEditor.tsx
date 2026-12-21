import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { FiscalPeriod, FiscalYear, JournalEntry } from '@shared/types';
import { MAX_ACCOUNTING_LINE_AMOUNT, parseMoney } from '@shared/types/money';
import { AccountLookup } from '../../components/accounting/AccountLookup';
import { invoke, accountingChannels as channels } from '../../app/ipc';
import { errorMessage, formatJournalAmount, StatusBadge, type Copy, type PageProps } from './accountingPresentation';

type JournalLineDraft = {
  key: number;
  id?: string;
  accountId: string;
  description: string;
  debit: string;
  credit: string;
  customerId?: string;
  supplierId?: string;
  reference?: string;
};

export function JournalEntryEditor({
  copy,
  locale,
  periods,
  years,
  initial,
  onSaved,
  onCancel,
}: {
  copy: Copy;
  locale: PageProps['locale'];
  periods: FiscalPeriod[];
  years: FiscalYear[];
  initial?: JournalEntry;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const ar = locale === 'ar';
  const account = ar ? 'الحساب' : 'Account';
  const [dirty, setDirty] = useState(false);
  const inFlight = useRef(false);
  const entryDateInput = useRef<HTMLInputElement>(null);
  const nextLineKey = useRef(initial?.lines?.length ?? 2);
  const [lines, setLines] = useState<JournalLineDraft[]>([
    ...(initial?.lines?.map((line, key) => ({
      key,
      id: line.id,
      accountId: line.accountId,
      description: line.description ?? '',
      debit: line.debitAmount ? formatJournalAmount(line.debitAmount) : '',
      credit: line.creditAmount ? formatJournalAmount(line.creditAmount) : '',
      customerId: line.customerId,
      supplierId: line.supplierId,
      reference: line.reference,
    })) ?? [
      { key: 0, accountId: '', description: '', debit: '', credit: '' },
      { key: 1, accountId: '', description: '', debit: '', credit: '' },
    ]),
  ]);
  function updateLine(index: number, patch: Partial<JournalLineDraft>) {
    setDirty(true);
    setLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, ...patch } : line));
  }
  const [effectiveDate, setEffectiveDate] = useState(initial?.accountingEffectiveDate ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const period = periods.find((item) => effectiveDate >= item.startDate && effectiveDate <= item.endDate);
  const year = years.find((item) => item.id === period?.fiscalYearId);
  const discardMessage = ar ? 'هل تريد تجاهل التغييرات غير المحفوظة؟' : 'Discard unsaved journal changes?';
  useEffect(() => {
    const previous = document.activeElement;
    entryDateInput.current?.focus();
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const guard = (event: Event) => { if (!window.confirm(discardMessage)) event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('accounting-workspace-leave', guard);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('accounting-workspace-leave', guard);
    };
  }, [dirty, discardMessage]);
  const totals = useMemo(() => {
    let debit = 0n;
    let credit = 0n;
    for (const line of lines) {
      try {
        if (line.debit) debit += BigInt(parseMoney(line.debit, 'EGP').amount);
        if (line.credit) credit += BigInt(parseMoney(line.credit, 'EGP').amount);
      } catch {
        return null;
      }
    }
    return { debit, credit };
  }, [lines]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    if (!period || !totals) {
      setError(ar ? 'التاريخ المحاسبي أو المبلغ غير صالح.' : 'Invalid accounting date or monetary input.');
      return;
    }
    const form = new FormData(event.currentTarget);
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const parsedLines = lines.flatMap((line, index) => {
        if (!(line.id || line.accountId || line.description.trim() || line.debit.trim() || line.credit.trim())) return [];
        const debitAmount = line.debit.trim() ? parseMoney(line.debit, 'EGP').amount : 0;
        const creditAmount = line.credit.trim() ? parseMoney(line.credit, 'EGP').amount : 0;
        if (!line.accountId || Math.min(debitAmount, creditAmount) !== 0
          || Math.max(debitAmount, creditAmount) <= 0 || Math.max(debitAmount, creditAmount) > MAX_ACCOUNTING_LINE_AMOUNT) {
          throw new Error(ar
            ? `السطر ${index + 1} يتطلب حساباً ومبلغاً موجباً في جانب واحد ضمن الحد المسموح.`
            : `Line ${index + 1} requires an account and one positive debit or credit within the supported limit.`);
        }
        return [{
          id: line.id, lineNumber: index + 1, accountId: line.accountId,
          description: line.description || undefined, debitAmount, creditAmount,
          customerId: line.customerId, supplierId: line.supplierId, reference: line.reference,
        }];
      });
      const entry = {
          entryDate: String(form.get('entryDate')),
          accountingEffectiveDate: effectiveDate,
          fiscalYearId: period.fiscalYearId,
          fiscalPeriodId: period.id,
          entryType: form.get('entryType') === 'adjustment' ? 'adjustment' as const : 'general' as const,
          ...(String(form.get('reference')) ? { referenceNumber: String(form.get('reference')) } : {}),
          ...(String(form.get('description')) ? { description: String(form.get('description')) } : {}),
          lines: parsedLines,
        };
      if (initial) {
        await invoke(channels.JOURNAL_ENTRIES_UPDATE_DRAFT, { id: initial.id, expectedVersion: initial.version, entry });
      } else {
        await invoke(channels.JOURNAL_ENTRIES_CREATE_DRAFT, { entry });
      }
      onSaved();
    } catch (saveError) {
      setError(errorMessage(saveError, locale));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <form aria-label={initial ? copy.edit : copy.newJournal}
    onSubmit={submit} onChange={() => setDirty(true)} className="grid gap-3 rounded border p-4">
    <fieldset disabled={busy} className="grid gap-3">
    <div className="grid gap-3 md:grid-cols-4">
      <label>{copy.entryDate}<input ref={entryDateInput} name="entryDate" type="date" required defaultValue={initial?.entryDate} className="field-input" /></label>
      <label>{copy.effectiveDate}<input type="date" required value={effectiveDate} onChange={(event) => setEffectiveDate(event.currentTarget.value)} className="field-input" /></label>
      <label>{copy.entryType}<select name="entryType" defaultValue={initial?.entryType ?? 'general'} className="field-input"><option value="general">{ar ? 'عام' : 'General'}</option><option value="adjustment">{ar ? 'تسوية' : 'Adjustment'}</option></select></label>
      <label>{copy.reference}<input name="reference" defaultValue={initial?.referenceNumber} className="field-input" /></label>
    </div>
    <p role="status">{period ? [year?.name, period.name].filter(Boolean).join(' / ')
      : effectiveDate && (ar ? 'لا توجد فترة محاسبية لهذا التاريخ.' : 'No fiscal period covers this date.')}</p>
    <label>{copy.description}<input name="description" defaultValue={initial?.description} className="field-input" /></label>
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={ar ? 'سطور القيد' : 'Journal lines'}>
      <table className="w-full text-sm">
      <thead><tr><th scope="col">{copy.code}</th><th scope="col">{copy.description}</th><th scope="col">{copy.debit}</th><th scope="col">{copy.credit}</th>
        <th scope="col"><span className="sr-only">{copy.action}</span></th></tr></thead>
      <tbody>{lines.map((line, index) => <tr key={line.key}>
        <td><AccountLookup context="manual-journal" locale={locale} label={account}
          value={line.accountId} onChange={(accountId) => updateLine(index, { accountId })} /></td>
        <td><input className="field-input" aria-label={`${copy.description} ${index + 1}`} value={line.description} onChange={(event) => updateLine(index, { description: event.currentTarget.value })} /></td>
        <td><input className="field-input" aria-label={`${copy.debit} ${index + 1}`} inputMode="decimal" value={line.debit} onChange={(event) => updateLine(index, { debit: event.currentTarget.value })} /></td>
        <td><input className="field-input" aria-label={`${copy.credit} ${index + 1}`} inputMode="decimal" value={line.credit} onChange={(event) => updateLine(index, { credit: event.currentTarget.value })} /></td>
        <td className="whitespace-nowrap"><button type="button" onClick={() => {
          setDirty(true);
          const duplicate = { ...line, key: nextLineKey.current++, id: undefined };
          setLines((current) => [...current.slice(0, index + 1), duplicate, ...current.slice(index + 1)]);
        }}>{copy.duplicate}</button>{' '}
        <button type="button" onClick={() => {
          setDirty(true);
          setLines((current) => current.filter((item) => item.key !== line.key));
        }}>{copy.remove}</button></td>
      </tr>)}</tbody>
    </table></div>
    <div className="flex flex-wrap gap-4 text-sm">
      <span>{copy.totalDebit}: <bdi>{totals ? formatJournalAmount(totals.debit, locale) : '—'}</bdi></span>
      <span>{copy.totalCredit}: <bdi>{totals ? formatJournalAmount(totals.credit, locale) : '—'}</bdi></span>
      <span>{copy.difference}: <bdi>{totals ? formatJournalAmount(totals.debit - totals.credit, locale) : '—'}</bdi></span>
      {totals && <StatusBadge status={totals.debit === totals.credit && totals.debit > 0n ? copy.balance : copy.unbalanced} />}
    </div>
    <div className="flex gap-2">
      <button type="button" className="rounded border px-3 py-2" onClick={() => {
        setDirty(true);
        const key = nextLineKey.current++;
        setLines((current) => [...current, { key, accountId: '', description: '', debit: '', credit: '' }]);
      }}>{copy.addLine}</button>
      <button disabled={busy || !period || !totals} className="rounded bg-sky-700 px-3 py-2 text-white">{copy.saveDraft}</button>
      <button type="button" onClick={() => {
        if (!dirty || window.confirm(discardMessage)) onCancel();
      }}>{copy.cancel}</button>
    </div>
    {!totals && <p role="alert">{ar ? 'تحقق من صيغة المبالغ.' : 'Check the monetary input format.'}</p>}
    {error && <p role="alert" className="rounded bg-red-100 p-3 text-red-900">{error}</p>}
    </fieldset>
  </form>;
}

