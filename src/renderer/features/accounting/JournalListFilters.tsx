import { useState, type FormEvent } from 'react';
import { JournalEntryListSchema, journalReversalStates, journalSortFields, journalStatuses, journalTypes } from '@shared/contracts/schemas';
import type { JournalEntryListRequest, JournalQueryOptions } from '@shared/contracts/types';
import type { FiscalPeriod, FiscalYear } from '@shared/types';
import { parseMoney } from '@shared/types/money';
import { AccountLookup } from '../../components/accounting/AccountLookup';
import { labels, type PageProps } from './accountingPresentation';

export const journalCopy = {
  en: {
    journalNumber: 'Journal number', year: 'Fiscal year', account: 'Account', creator: 'Created by',
    approver: 'Approved by', poster: 'Posted by', createdAt: 'Created at', postedAt: 'Posted at',
    reversalState: 'Reversal state', filters: 'Advanced filters', apply: 'Apply filters', reset: 'Reset filters',
    sort: 'Sort by', direction: 'Sort direction', asc: 'Ascending', desc: 'Descending',
    search: 'Search journals', first: 'First page', last: 'Last page', previous: 'Previous page', next: 'Next page',
    size: 'Page size', matching: 'Matching journals', actions: 'Actions', close: 'Close',
    originalJournal: 'Original journal', reversalJournal: 'Reversal journal',
    invalidFilters: 'Enter valid dates and amounts. Each range must end at or after its start.',
    auditId: 'Journal ID', findAudit: 'Find journal audit history', unavailable: 'Full historical snapshots are unavailable.',
    headerChanges: 'Header changes', lineChanges: 'Line changes', before: 'Previous values', after: 'New values',
    added: 'Added', removed: 'Removed', changed: 'Modified', noAudit: 'No audit events for this journal.',
    confirmPost: 'Post this journal? Posted journals are read-only.',
    confirmDelete: 'Delete this draft? Its audit history will be retained.',
    invalidReversal: 'Enter an accounting date and a reversal reason.',
  },
  ar: {
    journalNumber: 'رقم القيد', year: 'السنة المالية', account: 'الحساب', creator: 'أنشأه',
    approver: 'اعتمده', poster: 'رحّله', createdAt: 'وقت الإنشاء', postedAt: 'وقت الترحيل',
    reversalState: 'حالة العكس', filters: 'عوامل تصفية متقدمة', apply: 'تطبيق التصفية', reset: 'إعادة ضبط التصفية',
    sort: 'الترتيب حسب', direction: 'اتجاه الترتيب', asc: 'تصاعدي', desc: 'تنازلي',
    search: 'البحث في القيود', first: 'الصفحة الأولى', last: 'الصفحة الأخيرة', previous: 'الصفحة السابقة', next: 'الصفحة التالية',
    size: 'حجم الصفحة', matching: 'القيود المطابقة', actions: 'الإجراءات', close: 'إغلاق',
    originalJournal: 'القيد الأصلي', reversalJournal: 'قيد العكس',
    invalidFilters: 'أدخل تواريخ ومبالغ صحيحة. يجب ألا تسبق نهاية النطاق بدايته.',
    auditId: 'معرّف القيد', findAudit: 'البحث عن سجل تدقيق القيد', unavailable: 'اللقطات التاريخية الكاملة غير متاحة.',
    headerChanges: 'تغييرات الرأس', lineChanges: 'تغييرات السطور', before: 'القيم السابقة', after: 'القيم الجديدة',
    added: 'أضيف', removed: 'حُذف', changed: 'عُدّل', noAudit: 'لا توجد أحداث تدقيق لهذا القيد.',
    confirmPost: 'هل تريد ترحيل القيد؟ القيود المرحّلة للقراءة فقط.',
    confirmDelete: 'هل تريد حذف المسودة؟ سيُحتفظ بسجل تدقيقها.',
    invalidReversal: 'أدخل التاريخ المحاسبي وسبب العكس.',
  },
} as const;

const journalValues = {
  en: {
    draft: 'draft', approved: 'approved', posted: 'posted', reversed: 'reversed',
    general: 'General', adjustment: 'Adjustment', reversal: 'Reversal', opening: 'Opening',
    sales: 'Sales', purchase: 'Purchase', receipt: 'Receipt', payment: 'Payment', transfer: 'Transfer', closing: 'Closing',
    none: 'No reversal', original: 'Original with a reversal', pending: 'Pending approval',
    awaitingPosting: 'Approved, awaiting posting', effective: 'Posted reversal',
  },
  ar: {
    draft: 'مسودة', approved: 'معتمد', posted: 'مرحّل', reversed: 'معكوس',
    general: 'عام', adjustment: 'تسوية', reversal: 'عكس', opening: 'افتتاحي',
    sales: 'مبيعات', purchase: 'مشتريات', receipt: 'قبض', payment: 'دفع', transfer: 'تحويل', closing: 'إقفال',
    none: 'بلا عكس', original: 'قيد أصلي مرتبط بعكس', pending: 'بانتظار الاعتماد',
    awaitingPosting: 'معتمد بانتظار الترحيل', effective: 'عكس مرحّل',
  },
} as const;

export function journalValue(locale: PageProps['locale'], value: keyof typeof journalValues.en) {
  return journalValues[locale][value] ?? value;
}

const moneyFields = ['minDebit', 'maxDebit', 'minCredit', 'maxCredit'] as const;

export function JournalListFilters({ locale, years, periods, options, showAccounts, onApply }: PageProps & {
  years: FiscalYear[];
  periods: FiscalPeriod[];
  options?: JournalQueryOptions;
  showAccounts: boolean;
  onApply: (filters: JournalEntryListRequest) => void;
}) {
  const copy = labels[locale];
  const ui = journalCopy[locale];
  const [accountId, setAccountId] = useState('');
  const [year, setYear] = useState('');
  const [period, setPeriod] = useState('');
  const [error, setError] = useState(false);
  const ar = locale === 'ar';
  const dateRanges = [
    ['fromDate', 'toDate', copy.entryDate],
    ['effectiveFrom', 'effectiveTo', copy.effectiveDate],
    ['createdFrom', 'createdTo', ui.createdAt],
  ] as const;
  const moneyNames = ar
    ? ['أدنى مدين', 'أقصى مدين', 'أدنى دائن', 'أقصى دائن']
    : ['Minimum debit', 'Maximum debit', 'Minimum credit', 'Maximum credit'];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields: Record<string, unknown> = Object.fromEntries(
      [...new FormData(event.currentTarget)].filter(([, value]) => String(value).trim()),
    );
    if (accountId) fields.accountId = accountId;
    try {
      for (const field of moneyFields) {
        if (typeof fields[field] === 'string') fields[field] = parseMoney(fields[field], 'EGP').amount;
      }
      for (const field of ['postedFrom', 'postedTo']) {
        if (typeof fields[field] === 'string') fields[field] = new Date(fields[field]).toISOString();
      }
      const result = JournalEntryListSchema.safeParse(fields);
      if (!result.success) {
        setError(true);
        return;
      }
      setError(false);
      onApply(result.data);
    } catch {
      setError(true);
    }
  }

  return <details className="rounded border px-3 py-2">
    <summary className="cursor-pointer">{ui.filters}</summary>
    <form onSubmit={submit} className="mt-3 grid gap-3 md:grid-cols-3">
      {dateRanges.map(([start, end, title]) => <fieldset key={start} className="grid grid-cols-2 gap-2">
        <legend>{title}</legend>
        <label>{ar ? 'من' : 'From'}<input className="field-input" name={start} type="date" /></label>
        <label>{ar ? 'إلى' : 'To'}<input className="field-input" name={end} type="date" /></label>
      </fieldset>)}
      <fieldset className="grid grid-cols-2 gap-2">
        <legend>{ui.postedAt} ({ar ? 'بالتوقيت المحلي' : 'local time'})</legend>
        <label>{ar ? 'من' : 'From'}<input className="field-input" name="postedFrom" type="datetime-local" step="0.001" /></label>
        <label>{ar ? 'إلى' : 'To'}<input className="field-input" name="postedTo" type="datetime-local" step="0.001" /></label>
      </fieldset>
      <label>{ui.year}<select name="fiscalYearId" className="field-input" value={year} onChange={(event) => {
        setYear(event.currentTarget.value);
        setPeriod('');
      }}><option value="">{copy.all}</option>
        {years.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label>{copy.period}<select name="fiscalPeriodId" className="field-input" value={period} onChange={(event) => setPeriod(event.currentTarget.value)}>
        <option value="">{copy.all}</option>
        {periods.filter((item) => !year || item.fiscalYearId === year).map((item) => <option key={item.id} value={item.id}>
          {item.name} ({item.startDate})
        </option>)}
      </select></label>
      {([
        ['status', copy.status, journalStatuses], ['entryType', copy.entryType, journalTypes],
        ['reversalState', ui.reversalState, journalReversalStates],
      ] as const).map(([name, title, choices]) => <label key={name}>{title}
        <select name={name} className="field-input" defaultValue=""><option value="">{copy.all}</option>
          {choices.map((value) => <option key={value} value={value}>{journalValue(locale, value)}</option>)}
        </select>
      </label>)}
      {showAccounts && <AccountLookup context="general" locale={locale} label={ui.account} value={accountId} onChange={setAccountId} />}
      {([
        ['createdById', ui.creator], ['approvedById', ui.approver], ['postedById', ui.poster],
      ] as const).map(([name, title]) => <label key={name}>{title}
        <select name={name} className="field-input"><option value="">{copy.all}</option>
          {options?.actors.map((actor) => <option key={actor.id} value={actor.id}>{actor.name}</option>)}
        </select>
      </label>)}
      {moneyFields.map((name, index) => <label key={name}>{moneyNames[index]}
        <input name={name} className="field-input" inputMode="decimal" maxLength={24} />
      </label>)}
      <button className="rounded border px-3 py-2 justify-self-start self-end">{ui.apply}</button>
      {error && <p className="md:col-span-3" role="alert">{ui.invalidFilters}</p>}
    </form>
  </details>;
}

export function JournalSort({ locale, sortBy, sortDir, onChange }: PageProps & Pick<JournalEntryListRequest, 'sortBy' | 'sortDir'> & {
  onChange: (field: typeof journalSortFields[number], direction: 'asc' | 'desc') => void;
}) {
  const copy = labels[locale];
  const ui = journalCopy[locale];
  const names: Record<typeof journalSortFields[number], string> = {
    entryNumber: ui.journalNumber, entryDate: copy.entryDate, accountingEffectiveDate: copy.effectiveDate,
    createdAt: ui.createdAt, postedAt: ui.postedAt, totalDebit: copy.totalDebit,
    totalCredit: copy.totalCredit, status: copy.status, entryType: copy.entryType,
  };
  return <>
    <label>{ui.sort}<select className="field-input" value={sortBy ?? 'entryDate'} onChange={(event) => {
      const value = journalSortFields.find((field) => field === event.currentTarget.value);
      if (value) onChange(value, sortDir ?? 'desc');
    }}>{journalSortFields.map((field) => <option key={field} value={field}>{names[field]}</option>)}</select></label>
    <label>{ui.direction}<select className="field-input" value={sortDir ?? 'desc'} onChange={(event) => {
      onChange(sortBy ?? 'entryDate', event.currentTarget.value === 'asc' ? 'asc' : 'desc');
    }}><option value="asc">{ui.asc}</option><option value="desc">{ui.desc}</option></select></label>
  </>;
}
