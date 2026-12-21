import { useEffect, useRef } from 'react';
import type { JournalDetails } from '@shared/contracts/types';
import { formatAccountingDate, formatJournalAmount, labels, StatusBadge, type PageProps } from './accountingPresentation';
import { journalCopy, journalValue } from './JournalListFilters';

export function JournalDetailsPanel({ locale, entry, onNavigate, onClose }: PageProps & {
  entry: JournalDetails;
  onNavigate: (id: string) => void;
  onClose: () => void;
}) {
  const copy = labels[locale];
  const ui = journalCopy[locale];
  const difference = BigInt(entry.totalDebit) - BigInt(entry.totalCredit);
  const reversalStatus = entry.reversalStatus ?? (entry.reversalOfId ? entry.status : undefined);
  const reversalState = reversalStatus === 'draft' ? 'pending' : reversalStatus === 'approved' ? 'awaitingPosting' : 'effective';
  const { reversalOfId, reversalId } = entry;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    heading.current?.focus();
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  return <section aria-label={copy.details} className="grid gap-3 rounded border p-4"
    onKeyDown={(event) => { if (event.key === 'Escape') onClose(); }}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 ref={heading} tabIndex={-1} className="font-semibold">{copy.details}: <bdi>{entry.entryNumber}</bdi></h2>
      <button onClick={onClose}>{ui.close}</button>
    </div>
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
      <dt>{ui.auditId}</dt><dd><bdi>{entry.id}</bdi></dd>
      <dt>{copy.entryDate}</dt><dd><time dateTime={entry.entryDate}>{formatAccountingDate(entry.entryDate, locale)}</time></dd>
      <dt>{copy.effectiveDate}</dt><dd><time dateTime={entry.accountingEffectiveDate}>{formatAccountingDate(entry.accountingEffectiveDate, locale)}</time></dd>
      <dt>{ui.year}</dt><dd>{entry.fiscalYearName}</dd>
      <dt>{copy.period}</dt><dd>{entry.fiscalPeriodName}</dd>
      <dt>{copy.entryType}</dt><dd>{journalValue(locale, entry.entryType)}</dd>
      <dt>{copy.reference}</dt><dd><bdi>{entry.referenceNumber ?? '—'}</bdi></dd>
      <dt>{copy.description}</dt><dd><bdi>{entry.description ?? '—'}</bdi></dd>
      <dt>{copy.status}</dt><dd>{journalValue(locale, entry.status)}</dd>
      <dt>{ui.creator}</dt><dd>{entry.creatorName} · <bdi>{entry.createdAt}</bdi></dd>
      {entry.approvedAt && <><dt>{ui.approver}</dt><dd>{entry.approverName ?? entry.approvedById} · <bdi>{entry.approvedAt}</bdi></dd></>}
      {entry.postedAt && <><dt>{ui.poster}</dt><dd>{entry.posterName ?? entry.postedById} · <bdi>{entry.postedAt}</bdi></dd></>}
      {reversalOfId && <><dt>{ui.originalJournal}</dt><dd>
        <button className="underline" onClick={() => onNavigate(reversalOfId)}><bdi>{entry.originalNumber ?? reversalOfId}</bdi></button>
      </dd></>}
      {reversalId && <><dt>{ui.reversalJournal}</dt><dd>
        <button className="underline" onClick={() => onNavigate(reversalId)}><bdi>{entry.reversalNumber ?? reversalId}</bdi></button>
      </dd></>}
      {reversalStatus && <><dt>{ui.reversalState}</dt><dd>{journalValue(locale, reversalState)}</dd></>}
      {entry.reversalReason && <><dt>{copy.reason}</dt><dd><bdi>{entry.reversalReason}</bdi></dd></>}
    </dl>
    <div className="overflow-x-auto"><table className="w-full text-sm">
      <thead><tr><th scope="col">{ui.account}</th><th scope="col">{copy.description}</th><th scope="col">{copy.debit}</th><th scope="col">{copy.credit}</th></tr></thead>
      <tbody>{entry.lines?.map((line) => <tr key={line.id} className="border-t">
        <td><bdi>{line.accountCode ?? line.accountId}</bdi> <bdi>{line.accountName}</bdi></td>
        <td><bdi>{line.description}</bdi></td>
        <td className="whitespace-nowrap"><bdi>{formatJournalAmount(line.debitAmount, locale)}</bdi></td><td className="whitespace-nowrap"><bdi>{formatJournalAmount(line.creditAmount, locale)}</bdi></td>
      </tr>)}</tbody>
    </table></div>
    <div className="flex flex-wrap gap-3">
      <span>{copy.totalDebit} <bdi>{formatJournalAmount(entry.totalDebit, locale)}</bdi></span>
      <span>{copy.totalCredit} <bdi>{formatJournalAmount(entry.totalCredit, locale)}</bdi></span>
      <span>{copy.difference} <bdi>{formatJournalAmount(difference, locale)}</bdi></span>
      <StatusBadge status={difference === 0n && entry.totalDebit > 0 ? copy.balance : copy.unbalanced} />
    </div>
  </section>;
}
