import { useEffect, useState } from 'react';
import type { JournalAuditEvent } from '@shared/contracts/types';
import type { PaginatedResult } from '@shared/types';
import { invoke, accountingChannels as channels } from '../../app/ipc';
import { errorMessage, formatJournalAmount, labels, type PageProps } from './accountingPresentation';
import { journalCopy } from './JournalListFilters';
import { auditActionLabel } from './accountingLocale';

type ObjectValue = Record<string, unknown>;

function asObject(value: unknown): ObjectValue | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as ObjectValue : undefined;
}

function readSnapshot(value?: string) {
  try {
    const parsed: unknown = value ? JSON.parse(value) : undefined;
    const record = asObject(parsed);
    const header = asObject(record?.header);
    if (record?.schemaVersion !== 1 || !header || !Array.isArray(record.lines)) return undefined;
    const lines = new Map<string, ObjectValue>();
    for (const row of record.lines) {
      const line = asObject(row);
      if (!line || typeof line.id !== 'string') return undefined;
      lines.set(line.id, line);
    }
    return { header, lines };
  } catch {
    return undefined;
  }
}

export function JournalPager({ locale, paging, onPage }: PageProps & {
  paging: Pick<PaginatedResult<unknown>, 'page' | 'totalPages'>;
  onPage: (page: number) => void;
}) {
  const ui = journalCopy[locale];
  const { page, totalPages } = paging;
  return <nav aria-label={locale === 'ar' ? 'ترقيم الصفحات' : 'Pagination'} className="flex flex-wrap items-center gap-3">
    <button disabled={page <= 1} onClick={() => onPage(1)}>{ui.first}</button>
    <button disabled={page <= 1} onClick={() => onPage(page - 1)}>{ui.previous}</button>
    <bdi aria-live="polite">{totalPages ? page : 0}/{totalPages}</bdi>
    <button disabled={page >= totalPages} onClick={() => onPage(page + 1)}>{ui.next}</button>
    <button disabled={page >= totalPages} onClick={() => onPage(totalPages)}>{ui.last}</button>
  </nav>;
}

function changeTable(before: ObjectValue = {}, after: ObjectValue = {}, locale: PageProps['locale']) {
  const copy = labels[locale];
  const ui = journalCopy[locale];
  const names: Record<string, string> = {
    entryNumber: ui.journalNumber, entryDate: copy.entryDate, effectiveDate: copy.effectiveDate,
    fiscalYearId: ui.year, fiscalPeriodId: copy.period, entryType: copy.entryType,
    referenceNumber: copy.reference, description: copy.description, status: copy.status,
    createdById: ui.creator, createdAt: ui.createdAt, approvedById: ui.approver, postedById: ui.poster,
    postedAt: ui.postedAt, totalDebit: copy.totalDebit, totalCredit: copy.totalCredit,
    accountId: ui.account, debitAmount: copy.debit, creditAmount: copy.credit,
  };
  const moneyKeys = new Set(['totalDebit', 'totalCredit', 'debitAmount', 'creditAmount']);
  const format = (key: string, value: unknown) => {
    if (value == null) return '—';
    if (moneyKeys.has(key) && typeof value === 'number' && Number.isSafeInteger(value)) {
      return formatJournalAmount(value, locale);
    }
    return typeof value === 'string' ? value : JSON.stringify(value);
  };
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => before[key] !== after[key]);
  if (!keys.length) return null;
  return <div className="overflow-x-auto"><table className="w-full text-sm">
    <thead><tr><th scope="col">{copy.entity}</th><th scope="col">{ui.before}</th><th scope="col">{ui.after}</th></tr></thead>
    <tbody>{keys.map((key) => <tr key={key}>
      <th scope="row">{names[key] ?? key}</th><td><bdi>{format(key, before[key])}</bdi></td><td><bdi>{format(key, after[key])}</bdi></td>
    </tr>)}</tbody>
  </table></div>;
}

function JournalAuditChange({ event, locale }: PageProps & { event: JournalAuditEvent }) {
  const ui = journalCopy[locale];
  if (event.result === 'failure' && !event.previousValues && !event.newValues) return null;
  const before = readSnapshot(event.previousValues);
  const after = readSnapshot(event.newValues);
  if ((!before && !after) || (event.previousValues && !before) || (event.newValues && !after)) {
    return <>
      <p>{ui.unavailable}</p>
      {event.previousValues && <><p>{ui.before}</p><pre dir="auto" className="whitespace-pre-wrap break-all">{event.previousValues}</pre></>}
      {event.newValues && <><p>{ui.after}</p><pre dir="auto" className="whitespace-pre-wrap break-all">{event.newValues}</pre></>}
    </>;
  }
  const changes = [...new Set([...(before?.lines.keys() ?? []), ...(after?.lines.keys() ?? [])])].flatMap((id) => {
    const oldLine = before?.lines.get(id);
    const newLine = after?.lines.get(id);
    const table = changeTable(oldLine, newLine, locale);
    if (!table) return [];
    const number = newLine?.lineNumber ?? oldLine?.lineNumber;
    return [{ id, table, label: `${oldLine ? newLine ? ui.changed : ui.removed : ui.added} ${number ?? ''}` }];
  });
  return <>
    <h4>{ui.headerChanges}</h4>
    {changeTable(before?.header, after?.header, locale)}
    {changes.length > 0 && <h4>{ui.lineChanges}</h4>}
    {changes.map(({ id, table, label }) => <div key={id} className="my-2 border-s-2 ps-3">
      <p>{label}</p>{table}
    </div>)}
  </>;
}

export function JournalAuditTimeline({ locale, id, revision, onClose }: PageProps & {
  id: string;
  revision: number;
  onClose: () => void;
}) {
  const copy = labels[locale];
  const ui = journalCopy[locale];
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<PaginatedResult<JournalAuditEvent>>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setError('');
    setResult(undefined);
    void invoke(channels.JOURNAL_ENTRIES_AUDIT, { id, page, pageSize: 25 }).then((next) => {
      if (active) setResult(next);
    }).catch((failure) => { if (active) setError(errorMessage(failure, locale)); });
    return () => { active = false; };
  }, [id, page, revision, locale]);
  return <section aria-label={copy.audit} className="grid gap-3 rounded border p-4">
    <div className="flex items-center justify-between">
      <h2 className="font-semibold">{copy.audit} <bdi>{id}</bdi></h2>
      <button onClick={onClose}>{ui.close}</button>
    </div>
    {error ? <p role="alert">{error}</p> : !result ? <p role="status">{copy.loading}</p> : <>
      {result.total === 0 && <p>{ui.noAudit}</p>}
      {result.data.map((event) => <details key={event.id} className="rounded border p-3">
        <summary>
          {event.result === 'failure'
            ? (locale === 'ar' ? 'محاولة مرفوضة' : 'Rejected operation')
            : auditActionLabel(event.action, locale)} · <bdi>{event.timestamp}</bdi>
        </summary>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3">
          <dt>{locale === 'ar' ? 'المستخدم' : 'Actor'}</dt><dd>{event.actorName ?? event.userId ?? '—'}</dd>
          <dt>{copy.entity}</dt><dd><bdi>{event.entityId}</bdi></dd>
          <dt>{copy.result}</dt><dd>{locale === 'ar' ? (event.result === 'success' ? 'نجاح' : 'فشل') : event.result}</dd>
          {event.result === 'failure' && <><dt>{copy.action}</dt><dd>{auditActionLabel(event.action, locale)}</dd></>}
          {event.reason && <><dt>{copy.reason}</dt><dd>{event.reason}</dd></>}
        </dl>
        <JournalAuditChange event={event} locale={locale} />
      </details>)}
      {result.totalPages > 1 && <JournalPager locale={locale} paging={result} onPage={setPage} />}
    </>}
  </section>;
}
