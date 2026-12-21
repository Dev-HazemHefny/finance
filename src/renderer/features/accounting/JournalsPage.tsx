import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useSelector } from 'react-redux';
import type { JournalDetails, JournalEntryListRequest, JournalQueryOptions, JournalSummary } from '@shared/contracts/types';
import type { FiscalPeriod, FiscalYear, PaginatedResult } from '@shared/types';
import type { RootState } from '../../store/store';
import { invoke, accountingChannels as channels } from '../../app/ipc';
import { errorMessage, formatAccountingDate, formatJournalAmount, labels, StatusBadge, type PageProps } from './accountingPresentation';
import { JournalAuditTimeline, JournalPager } from './JournalAuditTimeline';
import { JournalEntryEditor } from './JournalEntryEditor';
import { JournalDetailsPanel } from './JournalDetailsPanel';
import { journalCopy, JournalListFilters, JournalSort, journalValue } from './JournalListFilters';

type JournalAction = typeof channels.JOURNAL_ENTRIES_APPROVE | typeof channels.JOURNAL_ENTRIES_POST
  | typeof channels.JOURNAL_ENTRIES_DELETE_DRAFT | typeof channels.JOURNAL_ENTRIES_DUPLICATE
  | typeof channels.JOURNAL_ENTRIES_RETURN_FOR_EDITING;

export function JournalsPage({ locale }: PageProps) {
  const copy = labels[locale];
  const ui = journalCopy[locale];
  const { permissions, user } = useSelector((state: RootState) => state.app);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<JournalEntryListRequest>({});
  const [sort, setSort] = useState<Pick<JournalEntryListRequest, 'sortBy' | 'sortDir'>>({});
  const [filterKey, setFilterKey] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [result, setResult] = useState<PaginatedResult<JournalSummary>>();
  const [periods, setPeriods] = useState<FiscalPeriod[]>([]);
  const [years, setYears] = useState<FiscalYear[]>([]);
  const [options, setOptions] = useState<JournalQueryOptions>();
  const [revision, setRevision] = useState(0);
  const [queryError, setQueryError] = useState('');
  const [actionError, setActionError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const pendingMutation = useRef(false);
  const [editor, setEditor] = useState<JournalDetails | 'new'>();
  const [reversing, setReversing] = useState<JournalSummary>();
  const [detailId, setDetailId] = useState('');
  const [details, setDetails] = useState<JournalDetails>();
  const [auditId, setAuditId] = useState('');
  const canAudit = permissions.includes('audit_logs.view');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setQueryError('');
    const timer = window.setTimeout(() => {
      void invoke(channels.JOURNAL_ENTRIES_LIST, { ...filters, ...sort, search, page, pageSize }).then((next) => {
        if (active) setResult(next);
      }).catch((failure) => {
        if (active) { setQueryError(errorMessage(failure, locale)); setResult(undefined); }
      }).finally(() => { if (active) setLoading(false); });
    }, 180);
    return () => { active = false; window.clearTimeout(timer); };
  }, [filters, sort, search, page, pageSize, revision, locale]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const [nextPeriods, nextYears, nextOptions] = await Promise.all([
        permissions.includes('periods.view') ? invoke(channels.FISCAL_PERIODS_LIST, {}) : [],
        permissions.includes('fiscal_years.view') ? invoke(channels.FISCAL_YEARS_LIST) : [],
        invoke(channels.JOURNAL_ENTRIES_OPTIONS),
      ]);
      if (active) { setPeriods(nextPeriods); setYears(nextYears); setOptions(nextOptions); }
    };
    void load().catch((failure) => { if (active) setActionError(errorMessage(failure, locale)); });
    return () => { active = false; };
  }, [permissions, revision, locale]);

  useEffect(() => {
    let active = true;
    setDetails(undefined);
    if (detailId) void invoke(channels.JOURNAL_ENTRIES_GET, { id: detailId }).then((entry) => {
      if (active) setDetails(entry);
    }).catch((failure) => { if (active) setActionError(errorMessage(failure, locale)); });
    return () => { active = false; };
  }, [detailId, revision, locale]);

  async function run(operation: () => Promise<void>) {
    if (pendingMutation.current) return;
    pendingMutation.current = true;
    setBusy(true);
    setActionError('');
    try { await operation(); }
    catch (failure) { setActionError(errorMessage(failure, locale)); }
    finally { pendingMutation.current = false; setBusy(false); }
  }

  function reload() {
    setRevision((current) => current + 1);
  }

  async function action(channel: JournalAction, entry: JournalSummary) {
    if (channel === channels.JOURNAL_ENTRIES_POST && !window.confirm(ui.confirmPost)) return;
    if (channel === channels.JOURNAL_ENTRIES_DELETE_DRAFT && !window.confirm(ui.confirmDelete)) return;
    await run(async () => {
      if (channel === channels.JOURNAL_ENTRIES_POST || channel === channels.JOURNAL_ENTRIES_APPROVE) {
        await invoke(channel, { id: entry.id, expectedVersion: entry.version });
      } else {
        await invoke(channel, { id: entry.id });
      }
      if (channel === channels.JOURNAL_ENTRIES_DELETE_DRAFT) {
        if (detailId === entry.id) setDetailId('');
        if (canAudit) setAuditId(entry.id);
      }
      reload();
    });
  }

  async function reverse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reversing) return;
    const form = new FormData(event.currentTarget);
    const reason = String(form.get('reason') ?? '').trim();
    const effectiveDate = String(form.get('effectiveDate') ?? '');
    if (!reason || !effectiveDate) { setActionError(ui.invalidReversal); return; }
    await run(async () => {
      const response = await invoke(channels.JOURNAL_ENTRIES_REVERSE, { id: reversing.id, reason, effectiveDate });
      setReversing(undefined);
      setDetailId(response.reversalEntry.id);
      reload();
    });
  }

  function can(actionName: string) { return permissions.includes(`journal_entries.${actionName}`); }
  const editing = Boolean(editor || reversing);
  const changePage = (next: number) => { setPage(next); };
  return <section className="grid gap-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-xl font-semibold">{copy.journals}</h1>
      {can('create') && <button disabled={editing || busy} className="rounded bg-sky-700 px-3 py-2 text-white" onClick={() => setEditor('new')}>{copy.newJournal}</button>}
    </div>
    {actionError && <p role="alert" className="rounded bg-red-100 p-3 text-red-900">{actionError}</p>}
    {reversing && <form onSubmit={reverse} className="grid gap-3 rounded border p-4" key={reversing.id}>
      <fieldset disabled={busy} className="grid gap-3">
        <legend><bdi>{reversing.entryNumber}</bdi></legend>
        <label>{copy.effectiveDate}<input type="date" name="effectiveDate" required min={reversing.accountingEffectiveDate} defaultValue={reversing.accountingEffectiveDate} className="field-input" /></label>
        <label>{copy.reason}<input name="reason" required maxLength={500} className="field-input" /></label>
        <div className="flex gap-3">
          <button className="rounded bg-sky-700 px-3 py-2 text-white">{copy.reverse}</button>
          <button type="button" onClick={() => setReversing(undefined)}>{copy.cancel}</button>
        </div>
      </fieldset>
    </form>}
    {editor && <JournalEntryEditor key={editor === 'new' ? 'new' : editor.id}
      copy={copy} locale={locale} periods={periods} years={years}
      initial={editor === 'new' ? undefined : editor} onCancel={() => setEditor(undefined)}
      onSaved={() => { setEditor(undefined); reload(); }} />}
    <div className="grid items-end gap-3 md:grid-cols-[2fr_1fr_1fr_auto]">
      <label>{ui.search}<input className="field-input" type="search" maxLength={200} value={search} onChange={(event) => {
        setSearch(event.currentTarget.value); setPage(1);
      }} /></label>
      <JournalSort locale={locale} {...sort} onChange={(sortBy, sortDir) => { setSort({ sortBy, sortDir }); setPage(1); }} />
      <button className="rounded border px-3 py-2" onClick={() => {
        setSearch(''); setFilters({}); setSort({}); setPage(1); setFilterKey((key) => key + 1);
      }}>{ui.reset}</button>
    </div>
    <JournalListFilters key={filterKey} locale={locale} years={years} periods={periods} options={options}
      showAccounts={permissions.includes('accounts.view')} onApply={(next) => { setFilters(next); setPage(1); }} />
    {queryError && <p role="alert">{queryError}</p>}
    {loading && <p role="status">{copy.loading}</p>}
    {!loading && result?.total === 0 && <p>{copy.noEntries}</p>}
    {result && <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={copy.journals} aria-busy={loading}><table className="w-full text-sm">
      <thead><tr className="border-b">{[ui.journalNumber, copy.entryDate, copy.effectiveDate, copy.period,
        copy.entryType, copy.reference, copy.description, copy.totalDebit, copy.totalCredit, copy.status,
        ui.creator, ui.actions].map((name) => <th scope="col" className="px-2 py-1 text-start" key={name}>{name}</th>)}</tr></thead>
      <tbody>{result.data.map((entry) => {
        const draft = entry.status === 'draft';
        const approved = entry.status === 'approved';
        const disabled = busy || editing || loading;
        const manual = entry.source === 'manual' && ['general', 'adjustment'].includes(entry.entryType);
        const approvalAllowed = (entry.createdById !== user?.id || (!entry.reversalOfId && !options?.segregationOfDuties));
        const awaitingRequiredApproval = options?.approvalRequired && (!approved || (options.segregationOfDuties && entry.approvedById === user?.id));
        return <tr key={entry.id} className="border-b align-top">
          <th scope="row" className="px-2 py-1 text-start font-normal"><bdi>{entry.entryNumber}</bdi></th>
          <td><time dateTime={entry.entryDate}>{formatAccountingDate(entry.entryDate, locale)}</time></td>
          <td><time dateTime={entry.accountingEffectiveDate}>{formatAccountingDate(entry.accountingEffectiveDate, locale)}</time></td>
          <td><bdi>{entry.fiscalPeriodName}</bdi></td><td>{journalValue(locale, entry.entryType)}</td>
          <td><bdi>{entry.referenceNumber ?? '—'}</bdi></td><td className="max-w-80 break-words"><bdi>{entry.description ?? '—'}</bdi></td>
          <td className="whitespace-nowrap"><bdi>{formatJournalAmount(entry.totalDebit, locale)}</bdi></td>
          <td className="whitespace-nowrap"><bdi>{formatJournalAmount(entry.totalCredit, locale)}</bdi></td>
          <td><StatusBadge status={entry.status} label={journalValue(locale, entry.status)} /></td><td>{entry.creatorName}</td>
          <td><div className="flex flex-wrap gap-x-3 gap-y-1 px-2 py-1">
            <button onClick={() => setDetailId(entry.id)}>{copy.details}</button>
            {manual && (draft || approved) && can('update') && <button disabled={disabled} onClick={() => void run(async () => {
              setEditor(await invoke(channels.JOURNAL_ENTRIES_GET, { id: entry.id }));
            })}>{copy.edit}</button>}
            {draft && approvalAllowed && can('approve') && <button disabled={disabled} onClick={() => void action(channels.JOURNAL_ENTRIES_APPROVE, entry)}>{copy.approve}</button>}
            {draft && can('delete') && <button disabled={disabled} onClick={() => void action(channels.JOURNAL_ENTRIES_DELETE_DRAFT, entry)}>{copy.delete}</button>}
            {approved && can('return_for_editing') && <button disabled={disabled} onClick={() => void action(channels.JOURNAL_ENTRIES_RETURN_FOR_EDITING, entry)}>{copy.returnForEditing}</button>}
            {(manual || entry.reversalOfId) && (draft || approved) && !awaitingRequiredApproval && can('post')
              && <button disabled={disabled} onClick={() => void action(channels.JOURNAL_ENTRIES_POST, entry)}>{copy.post}</button>}
            {entry.status === 'posted' && !entry.reversalId && can('reverse') && <button disabled={disabled} onClick={() => setReversing(entry)}>{copy.reverse}</button>}
            {manual && can('create') && <button disabled={disabled} onClick={() => void action(channels.JOURNAL_ENTRIES_DUPLICATE, entry)}>{copy.duplicate}</button>}
            {canAudit && <button onClick={() => setAuditId(entry.id)}>{copy.audit}</button>}
          </div></td>
        </tr>;
      })}</tbody>
    </table></div>}
    {result && <div className="flex flex-wrap items-center gap-3">
      <p>{ui.matching} <bdi>{result.total}</bdi></p>
      <label>{ui.size}<select className="field-input" value={pageSize} onChange={(event) => {
        setPageSize(Number(event.currentTarget.value)); setPage(1);
      }}>{[25, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}</select></label>
      <JournalPager locale={locale} paging={result} onPage={changePage} />
    </div>}
    {details && <JournalDetailsPanel locale={locale} entry={details} onClose={() => setDetailId('')} onNavigate={setDetailId} />}
    {canAudit && <form className="flex items-end gap-3" onSubmit={(event) => {
      event.preventDefault();
      const value = String(new FormData(event.currentTarget).get('id') ?? '').trim().replace(/^DRAFT-/i, '');
      if (value) setAuditId(value);
    }}>
      <label>{ui.auditId}<input name="id" className="field-input" required maxLength={134} /></label>
      <button className="rounded border px-3 py-2">{ui.findAudit}</button>
    </form>}
    {canAudit && auditId && <JournalAuditTimeline key={auditId} id={auditId} locale={locale} revision={revision} onClose={() => setAuditId('')} />}
  </section>;
}
