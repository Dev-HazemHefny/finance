import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useSelector } from 'react-redux';
import type { CalendarNameAndDates, FiscalCalendarPeriod, FiscalYear, FiscalYearCoverage } from '@shared/types';
import { invoke, accountingChannels as channels, RequestError } from '../../app/ipc';
import type { RootState } from '../../store/store';
import { formatAccountingDate } from './accountingPresentation';

const labels = {
  en: {
    heading: 'Fiscal Years and Periods', year: 'Fiscal year', noYears: 'No fiscal years configured.',
    createYear: 'Create fiscal year', editYear: 'Edit fiscal year', yearName: 'Year name',
    generate: 'Generate monthly periods', generateBlocked: 'Monthly generation requires an empty fiscal year.',
    period: 'Period', createPeriod: 'Create custom period', editPeriod: 'Edit period', periodName: 'Period name',
    deletePeriod: 'Delete period', confirmDelete: 'Confirm deletion', confirmQuestion: 'Delete accounting period',
    start: 'Start date', end: 'End date', created: 'Created', updated: 'Last modified',
    status: 'Status', duration: 'Days', actions: 'Actions', noPeriods: 'No accounting periods configured.',
    open: 'open', locked: 'locked', closed: 'closed', lock: 'Lock', close: 'Close', unlock: 'Unlock', reopen: 'Reopen',
    reason: 'Reason', save: 'Save', cancel: 'Cancel', loading: 'Loading…', retry: 'Reload', saved: 'Fiscal calendar saved.',
    coverage: 'Fiscal year coverage', complete: 'Complete coverage', incomplete: 'Incomplete coverage',
    covered: 'Covered days', missing: 'Missing days', total: 'Total days', percentage: 'Coverage', gaps: 'Missing date ranges',
    closedYear: 'The fiscal year is closed.', closedPeriod: 'Only open periods can be edited or deleted.',
    journals: 'This period is referenced by journal entries.',
    lifecycle: 'This period has protected lifecycle history.',
    posted: 'Posted journal history protects this period’s dates.',
    noPeriodAccess: 'You do not have permission to view accounting periods.',
    failed: 'The fiscal calendar request failed.',
  },
  ar: {
    heading: 'السنوات والفترات المالية', year: 'السنة المالية', noYears: 'لا توجد سنوات مالية.',
    createYear: 'إنشاء سنة مالية', editYear: 'تعديل السنة المالية', yearName: 'اسم السنة',
    generate: 'إنشاء الفترات الشهرية', generateBlocked: 'يتطلب الإنشاء الشهري سنة مالية خالية من الفترات.',
    period: 'الفترة', createPeriod: 'إنشاء فترة مخصصة', editPeriod: 'تعديل الفترة', periodName: 'اسم الفترة',
    deletePeriod: 'حذف الفترة', confirmDelete: 'تأكيد الحذف', confirmQuestion: 'حذف الفترة المحاسبية',
    start: 'تاريخ البداية', end: 'تاريخ النهاية', created: 'تاريخ الإنشاء', updated: 'آخر تعديل',
    status: 'الحالة', duration: 'الأيام', actions: 'الإجراءات', noPeriods: 'لا توجد فترات محاسبية.',
    open: 'مفتوحة', locked: 'مقفلة', closed: 'مغلقة', lock: 'قفل', close: 'إغلاق', unlock: 'إلغاء القفل', reopen: 'إعادة الفتح',
    reason: 'السبب', save: 'حفظ', cancel: 'إلغاء', loading: 'جارٍ التحميل…', retry: 'إعادة التحميل', saved: 'تم حفظ التقويم المالي.',
    coverage: 'تغطية السنة المالية', complete: 'تغطية كاملة', incomplete: 'تغطية غير كاملة',
    covered: 'الأيام المغطاة', missing: 'الأيام غير المغطاة', total: 'إجمالي الأيام', percentage: 'التغطية', gaps: 'النطاقات غير المغطاة',
    closedYear: 'السنة المالية مغلقة.', closedPeriod: 'يمكن تعديل الفترات المفتوحة أو حذفها فقط.',
    journals: 'توجد قيود يومية مرتبطة بهذه الفترة.',
    lifecycle: 'لهذه الفترة سجل حالات محمي.',
    posted: 'تواريخ هذه الفترة محمية بسبب وجود قيود مرحّلة.',
    noPeriodAccess: 'ليست لديك صلاحية عرض الفترات المحاسبية.',
    failed: 'تعذّر إكمال طلب التقويم المالي.',
  },
};

const arabicErrors: Record<string, string> = {
  'Start and end dates must be valid YYYY-MM-DD dates.': 'أدخل تاريخَي بداية ونهاية صالحين.',
  'Start date must not follow end date.': 'يجب ألا يأتي تاريخ البداية بعد تاريخ النهاية.',
  'Fiscal years cannot overlap.': 'لا يجوز أن تتداخل السنوات المالية.',
  'Fiscal year name already exists': 'اسم السنة المالية مستخدم بالفعل.',
  'Fiscal year boundaries cannot be changed after journal entries exist.': 'لا يمكن تغيير حدود السنة المالية بعد تسجيل قيود يومية فيها.',
  'Fiscal year boundaries would invalidate existing periods.': 'ستقع فترات موجودة خارج حدود السنة المالية الجديدة.',
  'The fiscal year is closed.': labels.ar.closedYear,
  'Accounting periods cannot overlap.': 'لا يجوز أن تتداخل الفترات المحاسبية.',
  'Accounting period is outside its fiscal year.': 'الفترة المحاسبية خارج حدود سنتها المالية.',
  'Accounting period name in this fiscal year already exists': 'اسم الفترة مستخدم بالفعل في هذه السنة المالية.',
  'Accounting period boundaries cannot be changed after financial history is posted.': labels.ar.posted,
  'Accounting period boundaries would invalidate existing journal entries.': 'ستقع قيود يومية موجودة خارج حدود الفترة الجديدة.',
  'Accounting period is referenced by journal entries.': labels.ar.journals,
  'Accounting period has protected lifecycle history.': labels.ar.lifecycle,
  'Only open accounting periods can be edited or deleted.': labels.ar.closedPeriod,
  'Monthly generation requires a fiscal year with no existing periods.': labels.ar.generateBlocked,
};

type Copy = typeof labels.en;
type Editor = { kind: 'year'; year: FiscalYear } | { kind: 'period'; period?: FiscalCalendarPeriod };
type PeriodAction = { period: FiscalCalendarPeriod; command: 'lock' | 'close' | 'unlock' | 'reopen' };

const actionChannels = {
  lock: channels.FISCAL_PERIODS_LOCK,
  close: channels.FISCAL_PERIODS_CLOSE,
  unlock: channels.FISCAL_PERIODS_UNLOCK,
  reopen: channels.FISCAL_PERIODS_REOPEN,
};

const button = 'rounded border px-3 py-2 disabled:opacity-50';
const primary = 'rounded bg-sky-700 px-3 py-2 text-white disabled:opacity-50';

function formValues(event: FormEvent<HTMLFormElement>): CalendarNameAndDates {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  return { name: String(data.get('name')).trim(), startDate: String(data.get('startDate')), endDate: String(data.get('endDate')) };
}

function CalendarFields({ copy, name, initial, limits, fixedDates = false }: {
  copy: Copy;
  name: string;
  initial?: CalendarNameAndDates;
  limits?: FiscalYear;
  fixedDates?: boolean;
}) {
  return <>
    <label>{name}<input name="name" required className="field-input" defaultValue={initial?.name} /></label>
    <label>{copy.start}<input name="startDate" type="date" required className="field-input" readOnly={fixedDates}
      min={limits?.startDate} max={limits?.endDate} defaultValue={initial?.startDate} /></label>
    <label>{copy.end}<input name="endDate" type="date" required className="field-input" readOnly={fixedDates}
      min={limits?.startDate} max={limits?.endDate} defaultValue={initial?.endDate} /></label>
  </>;
}

export function FiscalPeriodsPage({ locale }: { locale: 'ar' | 'en' }) {
  const copy = labels[locale];
  const permissions = useSelector((state: RootState) => state.app.permissions);
  const canViewPeriods = permissions.includes('periods.view');
  const canCreatePeriods = permissions.includes('periods.create');
  const [years, setYears] = useState<FiscalYear[]>([]);
  const [year, setYear] = useState<FiscalYear>();
  const [coverage, setCoverage] = useState<FiscalYearCoverage>();
  const [editor, setEditor] = useState<Editor>();
  const [deleting, setDeleting] = useState<FiscalCalendarPeriod>();
  const [action, setAction] = useState<PeriodAction>();
  const [error, setError] = useState<unknown>();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(true);
  const pending = useRef(false);
  const activeForm = useRef<HTMLFormElement>(null);

  useEffect(() => {
    activeForm.current?.querySelector<HTMLElement>('input, button[type="button"]')?.focus();
  }, [editor, deleting, action]);

  const run = useCallback(async (operation: () => Promise<void>) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(undefined);
    setSaved(false);
    try {
      await operation();
    } catch (failure) {
      setError(failure);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }, []);

  const selectYear = useCallback(async (next?: FiscalYear) => {
    setEditor(undefined);
    setDeleting(undefined);
    setAction(undefined);
    setYear(next);
    setCoverage(undefined);
    if (next && canViewPeriods) setCoverage(await invoke(channels.FISCAL_PERIODS_COVERAGE, { fiscalYearId: next.id }));
  }, [canViewPeriods]);

  const refresh = useCallback(async (id?: string) => {
    const result = await invoke(channels.FISCAL_YEARS_LIST);
    setYears(result);
    await selectYear(result.find((item) => item.id === id) ?? result[0]);
  }, [selectYear]);

  useEffect(() => { void run(() => refresh()); }, [refresh, run]);

  async function mutate(operation: () => Promise<string | undefined>) {
    await run(async () => {
      const id = await operation();
      setSaved(true);
      await refresh(id ?? year?.id);
    });
  }

  async function createYear(event: FormEvent<HTMLFormElement>) {
    const values = formValues(event);
    const form = event.currentTarget;
    await mutate(async () => {
      const created = await invoke(channels.FISCAL_YEARS_CREATE, values);
      form.reset();
      return created.id;
    });
  }

  async function saveEditor(event: FormEvent<HTMLFormElement>) {
    const values = formValues(event);
    if (!editor || !year) return;
    await mutate(async () => {
      if (editor.kind === 'year') {
        await invoke(channels.FISCAL_YEARS_UPDATE, { id: editor.year.id, ...values });
      } else if (editor.period) {
        await invoke(channels.FISCAL_PERIODS_UPDATE, { id: editor.period.id, ...values });
      } else {
        await invoke(channels.FISCAL_PERIODS_CREATE, { fiscalYearId: year.id, ...values });
      }
      return year.id;
    });
  }

  async function changeStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action) return;
    const reason = String(new FormData(event.currentTarget).get('reason')).trim();
    await mutate(async () => {
      await invoke(actionChannels[action.command], { id: action.period.id, reason });
      return undefined;
    });
  }

  const calendarClosed = year?.status === 'closed';
  const periods = coverage?.periods ?? [];
  const showEditor = (next: Editor) => { setDeleting(undefined); setAction(undefined); setEditor(next); };
  const showAction = (next: PeriodAction) => { setDeleting(undefined); setEditor(undefined); setAction(next); };
  const number = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 7 });
  const errorText = error instanceof RequestError
    ? locale === 'ar' ? arabicErrors[error.message] ?? copy.failed : error.message
    : copy.failed;

  return <section>
    <h1 className="text-xl font-semibold">{copy.heading}</h1>
    {error != null && <p role="alert" className="my-3 rounded bg-red-100 p-3 text-red-900">
      {errorText} <button className="ms-2 underline" disabled={busy} onClick={() => void run(() => refresh(year?.id))}>{copy.retry}</button>
    </p>}
    {busy && <p role="status">{copy.loading}</p>}
    {!busy && saved && <p role="status" className="my-3 text-green-800 dark:text-green-300">{copy.saved}</p>}
    {permissions.includes('fiscal_years.create') && <form aria-label={copy.createYear} onSubmit={(event) => void createYear(event)} className="my-4 rounded border p-4">
      <fieldset disabled={busy} className="grid gap-3 md:grid-cols-4">
        <CalendarFields copy={copy} name={copy.yearName} />
        <button className={primary + ' self-end'}>{copy.createYear}</button>
      </fieldset>
    </form>}
    {years.length > 0 && <label className="my-4 block max-w-sm">{copy.year}
      <select className="field-input" value={year?.id ?? ''} disabled={busy}
        onChange={(event) => {
          const next = years.find((item) => item.id === event.currentTarget.value);
          void run(() => selectYear(next));
        }}>
        {years.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>}
    {!busy && !error && !year && <p>{copy.noYears}</p>}
    {year && <section className="my-4 rounded border p-4" aria-label={copy.year}>
      <h2 className="font-semibold">{year.name}</h2>
      <dl className="my-3 flex flex-wrap gap-x-6 gap-y-2">
        <div><dt>{copy.start}</dt><dd><time dateTime={year.startDate}>{formatAccountingDate(year.startDate, locale)}</time></dd></div>
        <div><dt>{copy.end}</dt><dd><time dateTime={year.endDate}>{formatAccountingDate(year.endDate, locale)}</time></dd></div>
        <div><dt>{copy.status}</dt><dd>{copy[year.status]}</dd></div>
        <div><dt>{copy.created}</dt><dd><bdi>{year.createdAt.slice(0, 10)}</bdi></dd></div>
        <div><dt>{copy.updated}</dt><dd><bdi>{year.updatedAt.slice(0, 10)}</bdi></dd></div>
      </dl>
      <div className="flex flex-wrap gap-2">
        {permissions.includes('fiscal_years.update') && <button className={button} disabled={busy || calendarClosed}
          onClick={() => showEditor({ kind: 'year', year })}>{copy.editYear}</button>}
        {canCreatePeriods && <button className={button} disabled={busy || calendarClosed || periods.length > 0}
          onClick={() => void mutate(async () => {
            await invoke(channels.FISCAL_PERIODS_GENERATE, { fiscalYearId: year.id });
            return year.id;
          })}>{copy.generate}</button>}
        {canCreatePeriods && <button className={button} disabled={busy || calendarClosed}
          onClick={() => showEditor({ kind: 'period' })}>{copy.createPeriod}</button>}
      </div>
      {calendarClosed && <p className="mt-2 text-sm">{copy.closedYear}</p>}
      {!calendarClosed && canCreatePeriods && periods.length > 0 && <p className="mt-2 text-sm">{copy.generateBlocked}</p>}
    </section>}
    {editor && year && <form ref={activeForm} key={editor.kind === 'year' ? editor.year.id : editor.period?.id ?? 'new-period'}
      aria-label={editor.kind === 'year' ? copy.editYear : editor.period ? copy.editPeriod : copy.createPeriod}
      onSubmit={(event) => void saveEditor(event)} className="my-4 rounded border p-4">
      <fieldset disabled={busy} className="grid gap-3">
        <legend className="font-semibold">{editor.kind === 'year' ? copy.editYear : editor.period ? copy.editPeriod : copy.createPeriod}</legend>
        {editor.kind === 'year' ? <CalendarFields copy={copy} name={copy.yearName} initial={editor.year} />
          : <CalendarFields copy={copy} name={copy.periodName} initial={editor.period} limits={year} fixedDates={editor.period?.hasPostedHistory} />}
        {editor.kind === 'period' && editor.period?.hasPostedHistory && <p>{copy.posted}</p>}
        <div className="flex gap-2">
          <button className={primary}>{copy.save}</button>
          <button type="button" className={button} onClick={() => setEditor(undefined)}>{copy.cancel}</button>
        </div>
      </fieldset>
    </form>}
    {deleting && <form ref={activeForm} aria-label={copy.deletePeriod} className="my-4 rounded border p-4" onSubmit={(event) => {
      event.preventDefault();
      void mutate(async () => {
        await invoke(channels.FISCAL_PERIODS_DELETE, { id: deleting.id });
        return undefined;
      });
    }}>
      <p>{copy.confirmQuestion} <bdi>{deleting.name}</bdi>?</p>
      <div className="mt-2 flex gap-2">
        <button className={primary} disabled={busy}>{copy.confirmDelete}</button>
        <button type="button" className={button} disabled={busy} onClick={() => setDeleting(undefined)}>{copy.cancel}</button>
      </div>
    </form>}
    {action && <form ref={activeForm} onSubmit={(event) => void changeStatus(event)} className="my-4 grid gap-3 rounded border p-4">
      <p>{action.period.name}</p>
      <label>{copy.reason}<input name="reason" required maxLength={500} className="field-input" disabled={busy} /></label>
      <div className="flex gap-2">
        <button disabled={busy} className={primary}>{copy[action.command]}</button>
        <button type="button" className={button} disabled={busy} onClick={() => setAction(undefined)}>{copy.cancel}</button>
      </div>
    </form>}
    {year && !canViewPeriods && <p>{copy.noPeriodAccess}</p>}
    {coverage && <>
      <section aria-label={copy.coverage} className="my-4 rounded border p-4">
        <h2 className="font-semibold">{copy.coverage}</h2>
        <p>{coverage.status === 'COMPLETE' ? copy.complete : copy.incomplete}</p>
        <dl className="my-3 flex flex-wrap gap-x-6 gap-y-2">
          <div><dt>{copy.percentage}</dt><dd>{percent.format(coverage.coveragePercentage / 100)}</dd></div>
          <div><dt>{copy.total}</dt><dd>{number.format(coverage.totalDays)}</dd></div>
          <div><dt>{copy.covered}</dt><dd>{number.format(coverage.coveredDays)}</dd></div>
          <div><dt>{copy.missing}</dt><dd>{number.format(coverage.uncoveredDays)}</dd></div>
        </dl>
        {coverage.missingRanges.length > 0 && <><h3>{copy.gaps}</h3><ul className="list-disc ps-5">
          {coverage.missingRanges.map((range) => <li key={range.startDate}>
            <bdi>{formatAccountingDate(range.startDate, locale)} – {formatAccountingDate(range.endDate, locale)}</bdi>
          </li>)}
        </ul></>}
      </section>
      {periods.length === 0 ? <p>{copy.noPeriods}</p> : <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={copy.heading}><table className="w-full text-start text-sm">
        <thead><tr className="border-b">{[copy.period, copy.start, copy.end, copy.status, copy.duration, copy.actions]
          .map((label) => <th key={label} scope="col" className="p-2 text-start">{label}</th>)}</tr></thead>
        <tbody>{periods.map((period) => {
          const editBlock = calendarClosed ? copy.closedYear : period.status !== 'open' ? copy.closedPeriod : undefined;
          const deleteBlock = editBlock ?? (period.deletionBlock ? copy[period.deletionBlock] : undefined);
          const actions: PeriodAction['command'][] = period.status === 'open' ? ['lock', 'close'] : [period.status === 'closed' ? 'reopen' : 'unlock'];
          return <tr key={period.id} className="border-b">
            <th scope="row" className="p-2 text-start font-normal">{period.name}</th>
            <td className="p-2"><time dateTime={period.startDate}>{formatAccountingDate(period.startDate, locale)}</time></td>
            <td className="p-2"><time dateTime={period.endDate}>{formatAccountingDate(period.endDate, locale)}</time></td>
            <td className="p-2"><span className="rounded bg-slate-100 px-2 py-1 dark:bg-slate-800">{copy[period.status]}</span></td>
            <td className="p-2">{number.format(period.durationDays)}</td>
            <td className="p-2"><div className="flex flex-wrap gap-2">
              {permissions.includes('periods.update') && <button className={button} disabled={busy || Boolean(editBlock)}
                title={editBlock} onClick={() => showEditor({ kind: 'period', period })}>{copy.editPeriod}</button>}
              {permissions.includes('periods.delete') && <button className={button} disabled={busy || Boolean(deleteBlock)}
                title={deleteBlock} onClick={() => { setEditor(undefined); setAction(undefined); setDeleting(period); }}>{copy.deletePeriod}</button>}
              {actions.filter((item) => permissions.includes('periods.' + item)).map((item) =>
                <button key={item} className={button} disabled={busy} onClick={() => showAction({ period, command: item })}>{copy[item]}</button>)}
            </div>
              {permissions.includes('periods.delete') && deleteBlock && <p className="mt-1 text-xs">{deleteBlock}</p>}
            </td>
          </tr>;
        })}</tbody>
      </table></div>}
    </>}
  </section>;
}
