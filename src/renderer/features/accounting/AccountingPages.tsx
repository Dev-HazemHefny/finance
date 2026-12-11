import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSelector } from 'react-redux';
import type {
  Account,
  AccountNode,
  AuditLog,
  FiscalPeriod,
  FiscalYear,
  JournalEntry,
} from '@shared/types';
import { parseMoney } from '@shared/types/money';
import type { SettingItem } from '@shared/contracts/types';
import type { RootState } from '../../store/store';
import { invoke, accountingChannels as channels } from '../../app/ipc';

type PageProps = {
  locale: 'ar' | 'en';
};

function formatJournalAmount(amount: number | bigint): string {
  const minorUnits = BigInt(amount);
  const absolute = minorUnits < 0n ? -minorUnits : minorUnits;
  return `${minorUnits < 0n ? '-' : ''}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, '0')}`;
}

type JournalLineDraft = {
  accountId: string;
  description: string;
  debit: string;
  credit: string;
};

const labels = {
  en: {
    reason: 'Reason',
    accounts: 'Chart of Accounts', template: 'Initialize account template', tree: 'Tree', table: 'Table',
    search: 'Search', type: 'Account type', active: 'Active status', posting: 'Posting eligibility',
    all: 'All', activeYes: 'Active', inactive: 'Inactive', postingYes: 'Posting', summary: 'Summary',
    create: 'Create account', edit: 'Edit', deactivate: 'Deactivate', reactivate: 'Reactivate',
    delete: 'Delete', details: 'Details', code: 'Code', nameAr: 'Arabic name', nameEn: 'English name',
    parent: 'Parent account', subtype: 'Subtype', normalBalance: 'Normal balance',
    debit: 'Debit', credit: 'Credit', control: 'Control account', controlCategory: 'Control category',
    description: 'Description', save: 'Save', cancel: 'Cancel', noAccounts: 'No accounts found.',
    periods: 'Fiscal Years and Periods', createYear: 'Create fiscal year', yearName: 'Year name',
    startDate: 'Start date', endDate: 'End date', generate: 'Generate monthly periods',
    period: 'Period', status: 'Status', lock: 'Lock', close: 'Close', unlock: 'Unlock', reopen: 'Reopen',
    current: 'Current', journals: 'Journal Entries', newJournal: 'New journal entry',
    entryDate: 'Entry date', effectiveDate: 'Accounting date', entryType: 'Entry type',
    reference: 'Reference', addLine: 'Add line', remove: 'Remove', duplicate: 'Duplicate',
    approve: 'Approve', post: 'Post', reverse: 'Reverse', returnForEditing: 'Return for editing',
    totalDebit: 'Total debit', totalCredit: 'Total credit', difference: 'Difference',
    saveDraft: 'Save draft', balance: 'Balanced', unbalanced: 'Unbalanced', noEntries: 'No journal entries.',
    integrity: 'Accounting Integrity', runCheck: 'Run integrity check', noIssues: 'No integrity issues detected.',
    severity: 'Severity', entity: 'Entity', remediation: 'Remediation', loading: 'Loading…',
    audit: 'Audit history', action: 'Action', timestamp: 'Timestamp', result: 'Result',
    settings: 'Accounting settings', approval: 'Mandatory approval', segregation: 'Segregation of duties',
  },
  ar: {
    reason: '\u0627\u0644\u0633\u0628\u0628',
    accounts: 'شجرة الحسابات', template: 'تهيئة قالب الحسابات', tree: 'شجرة', table: 'جدول',
    search: 'بحث', type: 'نوع الحساب', active: 'الحالة', posting: 'أهلية الترحيل',
    all: 'الكل', activeYes: 'نشط', inactive: 'غير نشط', postingYes: 'مرحّل', summary: 'ملخص',
    create: 'إنشاء حساب', edit: 'تعديل', deactivate: 'إلغاء التفعيل', reactivate: 'إعادة التفعيل',
    delete: 'حذف', details: 'التفاصيل', code: 'الكود', nameAr: 'الاسم بالعربية', nameEn: 'الاسم بالإنجليزية',
    parent: 'الحساب الأب', subtype: 'التصنيف', normalBalance: 'الرصيد الطبيعي',
    debit: 'مدين', credit: 'دائن', control: 'حساب مراقبة', controlCategory: 'فئة المراقبة',
    description: 'الوصف', save: 'حفظ', cancel: 'إلغاء', noAccounts: 'لا توجد حسابات.',
    periods: 'السنوات والفترات المالية', createYear: 'إنشاء سنة مالية', yearName: 'اسم السنة',
    startDate: 'تاريخ البداية', endDate: 'تاريخ النهاية', generate: 'إنشاء الفترات الشهرية',
    period: 'الفترة', status: 'الحالة', lock: 'قفل', close: 'إغلاق', unlock: 'فتح', reopen: 'إعادة فتح',
    current: 'الحالية', journals: 'قيود اليومية', newJournal: 'قيد يومي جديد',
    entryDate: 'تاريخ القيد', effectiveDate: 'التاريخ المحاسبي', entryType: 'نوع القيد',
    reference: 'المرجع', addLine: 'إضافة سطر', remove: 'حذف', duplicate: 'نسخ',
    approve: 'اعتماد', post: 'ترحيل', reverse: 'عكس', returnForEditing: 'إعادة للتعديل',
    totalDebit: 'إجمالي المدين', totalCredit: 'إجمالي الدائن', difference: 'الفرق',
    saveDraft: 'حفظ المسودة', balance: 'متوازن', unbalanced: 'غير متوازن', noEntries: 'لا توجد قيود.',
    integrity: 'سلامة البيانات المحاسبية', runCheck: 'تشغيل فحص السلامة', noIssues: 'لا توجد مشاكل.',
    severity: 'الدرجة', entity: 'الكيان', remediation: 'الإجراء المقترح', loading: 'جارٍ التحميل…',
    audit: 'سجل التدقيق', action: 'الإجراء', timestamp: 'الوقت', result: 'النتيجة',
    settings: 'إعدادات المحاسبة', approval: 'الاعتماد الإلزامي', segregation: 'فصل الصلاحيات',
  },
} as const;

type Copy = { [K in keyof (typeof labels)['en']]: string };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Application request failed.';
}

function StatusBadge({ status }: { status: string }) {
  const classes = status === 'open' || status === 'posted' || status === 'active'
    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
    : status === 'draft'
      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
      : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200';
  return <span className={`rounded-full px-2 py-1 text-xs font-medium ${classes}`}>{status}</span>;
}

function buildAccountTree(accounts: Account[]): AccountNode[] {
  const nodes = new Map(accounts.map((account) => [account.id, { ...account, children: [] as AccountNode[] }]));
  const roots: AccountNode[] = [];
  for (const node of nodes.values()) {
    if (node.parentId) nodes.get(node.parentId)?.children?.push(node);
    else roots.push(node);
  }
  return roots;
}

function AccountTree({
  nodes,
  depth = 0,
  onSelect,
}: {
  nodes: AccountNode[];
  depth?: number;
  onSelect: (account: Account) => void;
}) {
  return <ul className={depth ? 'ms-6 border-s ps-3' : ''}>
    {nodes.map((node) => <li key={node.id} className="py-1">
      <button type="button" className="text-start hover:underline" onClick={() => onSelect(node)}>
        <span className="font-mono text-xs">{node.code}</span> — {node.nameEn}
      </button>
      {node.children && node.children.length > 0 && <AccountTree nodes={node.children} depth={depth + 1} onSelect={onSelect} />}
    </li>)}
  </ul>;
}

export function AccountsPage({ locale }: PageProps) {
  const copy = labels[locale];
  const permissions = useSelector((state: RootState) => state.app.permissions);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [view, setView] = useState<'tree' | 'table'>('tree');
  const [search, setSearch] = useState('');
  const [accountType, setAccountType] = useState('');
  const [active, setActive] = useState('');
  const [posting, setPosting] = useState('');
  const [editing, setEditing] = useState<Account | null>(null);
  const [selected, setSelected] = useState<Account | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const response = await invoke(channels.ACCOUNTS_LIST, {
        pageSize: 100,
        ...(search ? { search } : {}),
        ...(accountType ? { accountType: accountType as Account['accountType'] } : {}),
        ...(active ? { active: active === 'active' } : {}),
        ...(posting ? { posting: posting === 'posting' } : {}),
      });
      setAccounts(response.data);
    } catch (loadError) {
      setError(errorMessage(loadError));
    } finally {
      setBusy(false);
    }
  }, [search, accountType, active, posting]);

  useEffect(() => { void load(); }, [load]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? '');
    const input = {
      code: value('code'),
      nameAr: value('nameAr'),
      nameEn: value('nameEn'),
      ...(value('parentId') ? { parentId: value('parentId') } : {}),
      accountType: value('accountType') as Account['accountType'],
      subtype: value('subtype'),
      normalBalance: value('normalBalance') as Account['normalBalance'],
      ...(value('description') ? { description: value('description') } : {}),
      isPosting: form.has('isPosting'),
      isControlAccount: form.has('isControlAccount'),
      ...(value('controlAccountCategory') ? {
        controlAccountCategory: value('controlAccountCategory') as 'accounts_receivable' | 'accounts_payable',
      } : {}),
      isActive: true,
    };
    setBusy(true);
    try {
      if (editing) {
        await invoke(channels.ACCOUNTS_UPDATE, { id: editing.id, patch: { ...input, isActive: editing.isActive, parentId: input.parentId ?? null, controlAccountCategory: input.controlAccountCategory ?? null } });
      } else {
        await invoke(channels.ACCOUNTS_CREATE, input);
      }
      setShowForm(false);
      setEditing(null);
      await load();
    } catch (saveError) {
      setError(errorMessage(saveError));
    } finally {
      setBusy(false);
    }
  }

  async function initializeTemplate() {
    setBusy(true);
    try {
      await invoke(channels.ACCOUNTS_TEMPLATE_INIT);
      await load();
    } catch (templateError) {
      setError(errorMessage(templateError));
    } finally {
      setBusy(false);
    }
  }

  async function setActiveStatus(account: Account, isActive: boolean) {
    if (!window.confirm(`${isActive ? copy.reactivate : copy.deactivate}: ${account.code}?`)) return;
    setBusy(true);
    try {
      await invoke(isActive ? channels.ACCOUNTS_REACTIVATE : channels.ACCOUNTS_DEACTIVATE, { id: account.id });
      await load();
    } catch (actionError) {
      setError(errorMessage(actionError));
    } finally {
      setBusy(false);
    }
  }

  async function removeAccount(account: Account) {
    if (!window.confirm(`${copy.delete}: ${account.code}?`)) return;
    setBusy(true);
    try {
      await invoke(channels.ACCOUNTS_DELETE, { id: account.id });
      await load();
    } catch (actionError) {
      setError(errorMessage(actionError));
    } finally {
      setBusy(false);
    }
  }

  const tree = useMemo(() => buildAccountTree(accounts), [accounts]);
  const formAccount = editing;

  return <section>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-xl font-semibold">{copy.accounts}</h1>
      <div className="flex gap-2">
        {accounts.length === 0 && permissions.includes('accounts.create') &&
          <button className="rounded bg-sky-700 px-3 py-2 text-white" onClick={() => void initializeTemplate()}>{copy.template}</button>}
        {permissions.includes('accounts.create') &&
          <button className="rounded bg-sky-700 px-3 py-2 text-white" onClick={() => { setEditing(null); setShowForm(true); }}>{copy.create}</button>}
      </div>
    </div>
    {error && <p role="alert" className="my-3 rounded bg-red-100 p-3 text-red-900">{error}</p>}
    <div className="my-4 grid gap-3 md:grid-cols-4">
      <input className="rounded border p-2 dark:bg-slate-900" placeholder={copy.search} value={search} onChange={(event) => setSearch(event.currentTarget.value)} />
      <select className="rounded border p-2 dark:bg-slate-900" value={accountType} onChange={(event) => setAccountType(event.currentTarget.value)}>
        <option value="">{copy.type}: {copy.all}</option>
        {['assets', 'liabilities', 'equity', 'revenue', 'expenses'].map((value) => <option key={value} value={value}>{value}</option>)}
      </select>
      <select className="rounded border p-2 dark:bg-slate-900" value={active} onChange={(event) => setActive(event.currentTarget.value)}>
        <option value="">{copy.active}: {copy.all}</option><option value="active">{copy.activeYes}</option><option value="inactive">{copy.inactive}</option>
      </select>
      <select className="rounded border p-2 dark:bg-slate-900" value={posting} onChange={(event) => setPosting(event.currentTarget.value)}>
        <option value="">{copy.posting}: {copy.all}</option><option value="posting">{copy.postingYes}</option><option value="summary">{copy.summary}</option>
      </select>
    </div>
    <div className="mb-3 flex gap-2">
      <button className={`rounded px-3 py-1 ${view === 'tree' ? 'bg-sky-100 text-sky-900' : 'border'}`} onClick={() => setView('tree')}>{copy.tree}</button>
      <button className={`rounded px-3 py-1 ${view === 'table' ? 'bg-sky-100 text-sky-900' : 'border'}`} onClick={() => setView('table')}>{copy.table}</button>
    </div>
    {busy && <p role="status">{copy.loading}</p>}
    {accounts.length === 0 ? <p>{copy.noAccounts}</p> : view === 'tree'
      ? <AccountTree nodes={tree} onSelect={setSelected} />
      : <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead><tr className="border-b text-start"><th className="p-2">{copy.code}</th><th>{copy.nameEn}</th><th>{copy.type}</th><th>{copy.status}</th><th /></tr></thead>
        <tbody>{accounts.map((account) => <tr key={account.id} className="border-b">
          <td className="p-2 font-mono">{account.code}</td><td>{account.nameEn}</td><td>{account.accountType}</td>
          <td><StatusBadge status={account.isActive ? 'active' : 'inactive'} /></td>
          <td className="flex gap-2 p-2">
            <button onClick={() => setSelected(account)}>{copy.details}</button>
            {permissions.includes('accounts.update') && <button onClick={() => { setEditing(account); setShowForm(true); }}>{copy.edit}</button>}
            {permissions.includes(account.isActive ? 'accounts.deactivate' : 'accounts.reactivate') &&
              <button onClick={() => void setActiveStatus(account, !account.isActive)}>{account.isActive ? copy.deactivate : copy.reactivate}</button>}
            {permissions.includes('accounts.delete') && <button onClick={() => void removeAccount(account)}>{copy.delete}</button>}
          </td>
        </tr>)}</tbody>
      </table></div>}
    {selected && <div className="mt-4 rounded border p-4">
      <h2 className="font-semibold">{copy.details}: {selected.code}</h2>
      <p>{selected.nameAr} / {selected.nameEn}</p>
      <p>{copy.type}: {selected.accountType} · {copy.normalBalance}: {selected.normalBalance} · Level {selected.level}</p>
      {selected.description && <p>{selected.description}</p>}
    </div>}
    {showForm && <form onSubmit={submit} className="mt-6 grid gap-3 rounded border p-4 md:grid-cols-2">
      <label>{copy.code}<input name="code" defaultValue={formAccount?.code} required className="field-input" /></label>
      <label>{copy.nameEn}<input name="nameEn" defaultValue={formAccount?.nameEn} required className="field-input" /></label>
      <label>{copy.nameAr}<input name="nameAr" defaultValue={formAccount?.nameAr} required className="field-input" /></label>
      <label>{copy.parent}<select name="parentId" defaultValue={formAccount?.parentId ?? ''} className="field-input">
        <option value="">—</option>{accounts.filter((account) => account.id !== formAccount?.id).map((account) =>
          <option key={account.id} value={account.id}>{account.code} {account.nameEn}</option>)}
      </select></label>
      <label>{copy.type}<select name="accountType" defaultValue={formAccount?.accountType ?? 'assets'} className="field-input">
        {['assets', 'liabilities', 'equity', 'revenue', 'expenses'].map((value) => <option key={value} value={value}>{value}</option>)}
      </select></label>
      <label>{copy.subtype}<input name="subtype" defaultValue={formAccount?.subtype ?? 'current_assets'} required className="field-input" /></label>
      <label>{copy.normalBalance}<select name="normalBalance" defaultValue={formAccount?.normalBalance ?? 'debit'} className="field-input">
        <option value="debit">{copy.debit}</option><option value="credit">{copy.credit}</option>
      </select></label>
      <label>{copy.controlCategory}<select name="controlAccountCategory" defaultValue={formAccount?.controlAccountCategory ?? ''} className="field-input">
        <option value="">—</option><option value="accounts_receivable">Accounts Receivable</option><option value="accounts_payable">Accounts Payable</option>
      </select></label>
      <label className="md:col-span-2">{copy.description}<textarea name="description" defaultValue={formAccount?.description} className="field-input" /></label>
      <label><input type="checkbox" name="isPosting" defaultChecked={formAccount?.isPosting ?? true} /> {copy.postingYes}</label>
      <label><input type="checkbox" name="isControlAccount" defaultChecked={formAccount?.isControlAccount} /> {copy.control}</label>
      <div className="flex gap-2 md:col-span-2">
        <button disabled={busy} className="rounded bg-sky-700 px-4 py-2 text-white">{copy.save}</button>
        <button type="button" onClick={() => { setShowForm(false); setEditing(null); }} className="rounded border px-4 py-2">{copy.cancel}</button>
      </div>
    </form>}
  </section>;
}

export function FiscalPeriodsPage({ locale }: PageProps) {
  const copy = labels[locale];
  const permissions = useSelector((state: RootState) => state.app.permissions);
  const [years, setYears] = useState<FiscalYear[]>([]);
  const [periods, setPeriods] = useState<FiscalPeriod[]>([]);
  const [selectedYear, setSelectedYear] = useState('');
  const [periodAction, setPeriodAction] = useState<{ period: FiscalPeriod; target: 'locked' | 'closed' | 'open' } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const data = await invoke(channels.FISCAL_YEARS_LIST);
      setYears(data);
      if (!selectedYear && data[0]) setSelectedYear(data[0].id);
      setPeriods(await invoke(channels.FISCAL_PERIODS_LIST, { fiscalYearId: selectedYear || data[0]?.id }));
    } catch (loadError) {
      setError(errorMessage(loadError));
    } finally {
      setBusy(false);
    }
  }, [selectedYear]);

  useEffect(() => { void load(); }, [load]);

  async function createYear(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const year = await invoke(channels.FISCAL_YEARS_CREATE, {
        name: String(form.get('name')),
        startDate: String(form.get('startDate')),
        endDate: String(form.get('endDate')),
      });
      setSelectedYear(year.id);
      await load();
    } catch (createError) {
      setError(errorMessage(createError));
    } finally {
      setBusy(false);
    }
  }

  async function generate() {
    if (!selectedYear) return;
    setBusy(true);
    try {
      setPeriods(await invoke(channels.FISCAL_PERIODS_GENERATE, { fiscalYearId: selectedYear }));
    } catch (generateError) {
      setError(errorMessage(generateError));
    } finally {
      setBusy(false);
    }
  }

  async function changePeriod(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!periodAction) return;
    const { period, target } = periodAction;
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim();
    if (!reason) return;
    const channel = target === 'locked' ? channels.FISCAL_PERIODS_LOCK
      : target === 'closed' ? channels.FISCAL_PERIODS_CLOSE
        : period.status === 'closed' ? channels.FISCAL_PERIODS_REOPEN : channels.FISCAL_PERIODS_UNLOCK;
    setBusy(true);
    try {
      await invoke(channel, { id: period.id, reason });
      setPeriodAction(null);
      setPeriods(await invoke(channels.FISCAL_PERIODS_LIST, { fiscalYearId: selectedYear }));
    } catch (actionError) {
      setError(errorMessage(actionError));
    } finally {
      setBusy(false);
    }
  }

  const today = new Date().toISOString().slice(0, 10);

  return <section>
    <h1 className="text-xl font-semibold">{copy.periods}</h1>
    {error && <p role="alert" className="my-3 rounded bg-red-100 p-3 text-red-900">{error}</p>}
    {permissions.includes('fiscal_years.create') && <form onSubmit={createYear} className="my-4 grid gap-3 rounded border p-4 md:grid-cols-4">
      <label>{copy.yearName}<input name="name" required className="field-input" /></label>
      <label>{copy.startDate}<input name="startDate" type="date" required className="field-input" /></label>
      <label>{copy.endDate}<input name="endDate" type="date" required className="field-input" /></label>
      <button className="self-end rounded bg-sky-700 px-3 py-2 text-white">{copy.createYear}</button>
    </form>}
    <div className="my-4 flex flex-wrap gap-3">
      <select className="rounded border p-2 dark:bg-slate-900" value={selectedYear} onChange={(event) => setSelectedYear(event.currentTarget.value)}>
        {years.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}
      </select>
      {permissions.includes('periods.create') && <button className="rounded border px-3 py-2" onClick={() => void generate()}>{copy.generate}</button>}
    </div>
    {busy && <p role="status">{copy.loading}</p>}
    {periodAction && <form onSubmit={changePeriod} className="my-4 grid gap-3 rounded border p-4">
      <p>{periodAction.period.name}</p>
      <label>{copy.reason}<input name="reason" required maxLength={500} className="field-input" /></label>
      <div className="flex gap-3">
        <button disabled={busy} className="rounded bg-sky-700 px-3 py-2 text-white">
          {periodAction.target === 'locked' ? copy.lock : periodAction.target === 'closed' ? copy.close : periodAction.period.status === 'closed' ? copy.reopen : copy.unlock}
        </button>
        <button type="button" onClick={() => setPeriodAction(null)}>{copy.cancel}</button>
      </div>
    </form>}
    <div className="overflow-x-auto"><table className="w-full text-sm">
      <thead><tr className="border-b"><th className="p-2">{copy.period}</th><th>{copy.startDate}</th><th>{copy.endDate}</th><th>{copy.status}</th><th /></tr></thead>
      <tbody>{periods.map((period) => <tr key={period.id} className="border-b">
        <td className="p-2">{period.name}{today >= period.startDate && today <= period.endDate && <span className="ms-2 text-xs text-sky-700">{copy.current}</span>}</td>
        <td>{period.startDate}</td><td>{period.endDate}</td><td><StatusBadge status={period.status} /></td>
        <td className="flex gap-2 p-2">
          {period.status === 'open' && permissions.includes('periods.lock') && <button onClick={() => setPeriodAction({ period, target: 'locked' })}>{copy.lock}</button>}
          {period.status === 'open' && permissions.includes('periods.close') && <button onClick={() => setPeriodAction({ period, target: 'closed' })}>{copy.close}</button>}
          {period.status === 'locked' && permissions.includes('periods.unlock') && <button onClick={() => setPeriodAction({ period, target: 'open' })}>{copy.unlock}</button>}
          {period.status === 'closed' && permissions.includes('periods.reopen') && <button onClick={() => setPeriodAction({ period, target: 'open' })}>{copy.reopen}</button>}
        </td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}

function JournalForm({
  copy,
  accounts,
  periods,
  initial,
  onSaved,
}: {
  copy: Copy;
  accounts: Account[];
  periods: FiscalPeriod[];
  initial?: JournalEntry;
  onSaved: () => void;
}) {
  const [lines, setLines] = useState<JournalLineDraft[]>([
    ...(initial?.lines?.map((line) => ({
      accountId: line.accountId,
      description: line.description ?? '',
      debit: line.debitAmount ? formatJournalAmount(line.debitAmount) : '',
      credit: line.creditAmount ? formatJournalAmount(line.creditAmount) : '',
    })) ?? [
      { accountId: '', description: '', debit: '', credit: '' },
      { accountId: '', description: '', debit: '', credit: '' },
    ]),
  ]);
  function updateLine(index: number, patch: Partial<JournalLineDraft>) {
    setLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, ...patch } : line));
  }
  const [effectiveDate, setEffectiveDate] = useState(initial?.accountingEffectiveDate ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const period = periods.find((item) => effectiveDate >= item.startDate && effectiveDate <= item.endDate);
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
    if (!period || !totals) {
      setError('Invalid accounting date or monetary input.');
      return;
    }
    const form = new FormData(event.currentTarget);
    const fiscalYear = period.fiscalYearId;
    const parsedLines = lines
      .filter((line) => line.accountId || line.description.trim() || line.debit.trim() || line.credit.trim())
      .map((line, index) => ({
      lineNumber: index + 1,
      accountId: line.accountId,
      ...(line.description ? { description: line.description } : {}),
      debitAmount: line.debit ? parseMoney(line.debit, 'EGP').amount : 0,
      creditAmount: line.credit ? parseMoney(line.credit, 'EGP').amount : 0,
    }));
    setBusy(true);
    try {
      const entry = {
          entryDate: String(form.get('entryDate')),
          accountingEffectiveDate: effectiveDate,
          fiscalYearId: fiscalYear,
          fiscalPeriodId: period.id,
          entryType: String(form.get('entryType')) as 'general' | 'adjustment',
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
      setError(errorMessage(saveError));
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={submit} className="grid gap-3 rounded border p-4">
    <div className="grid gap-3 md:grid-cols-4">
      <label>{copy.entryDate}<input name="entryDate" type="date" required defaultValue={initial?.entryDate} className="field-input" /></label>
      <label>{copy.effectiveDate}<input type="date" required value={effectiveDate} onChange={(event) => setEffectiveDate(event.currentTarget.value)} className="field-input" /></label>
      <label>{copy.entryType}<select name="entryType" defaultValue={initial?.entryType ?? 'general'} className="field-input"><option value="general">General</option><option value="adjustment">Adjustment</option></select></label>
      <label>{copy.reference}<input name="reference" defaultValue={initial?.referenceNumber} className="field-input" /></label>
    </div>
    <label>{copy.description}<input name="description" defaultValue={initial?.description} className="field-input" /></label>
    <div className="overflow-x-auto"><table className="w-full text-sm">
      <thead><tr><th>{copy.code}</th><th>{copy.description}</th><th>{copy.debit}</th><th>{copy.credit}</th><th /></tr></thead>
      <tbody>{lines.map((line, index) => <tr key={index}>
        <td><select className="field-input" value={line.accountId} onChange={(event) => updateLine(index, { accountId: event.currentTarget.value })}>
          <option value="">—</option>{accounts.filter((account) => account.isPosting && account.isActive && !account.isControlAccount).map((account) =>
            <option key={account.id} value={account.id}>{account.code} {account.nameEn}</option>)}
        </select></td>
        <td><input className="field-input" value={line.description} onChange={(event) => updateLine(index, { description: event.currentTarget.value })} /></td>
        <td><input className="field-input" inputMode="decimal" value={line.debit} onChange={(event) => updateLine(index, { debit: event.currentTarget.value })} /></td>
        <td><input className="field-input" inputMode="decimal" value={line.credit} onChange={(event) => updateLine(index, { credit: event.currentTarget.value })} /></td>
        <td><button type="button" onClick={() => setLines((current) => current.filter((_, itemIndex) => itemIndex !== index))}>{copy.remove}</button></td>
      </tr>)}</tbody>
    </table></div>
    <div className="flex flex-wrap gap-4 text-sm">
      <span>{copy.totalDebit}: {totals ? formatJournalAmount(totals.debit) : '—'}</span>
      <span>{copy.totalCredit}: {totals ? formatJournalAmount(totals.credit) : '—'}</span>
      <span>{copy.difference}: {totals ? formatJournalAmount(totals.debit - totals.credit) : '—'}</span>
      {totals && <StatusBadge status={totals.debit === totals.credit && totals.debit > 0n ? copy.balance : copy.unbalanced} />}
    </div>
    <div className="flex gap-2">
      <button type="button" className="rounded border px-3 py-2" onClick={() => setLines((current) => [...current, { accountId: '', description: '', debit: '', credit: '' }])}>{copy.addLine}</button>
      <button disabled={busy || !period || !totals} className="rounded bg-sky-700 px-3 py-2 text-white">{copy.saveDraft}</button>
    </div>
    {error && <p role="alert" className="rounded bg-red-100 p-3 text-red-900">{error}</p>}
  </form>;
}

export function JournalsPage({ locale }: PageProps) {
  const copy = labels[locale];
  const permissions = useSelector((state: RootState) => state.app.permissions);
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [reversing, setReversing] = useState<JournalEntry | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [periods, setPeriods] = useState<FiscalPeriod[]>([]);
  const [selected, setSelected] = useState<JournalEntry | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<JournalEntry | null>(null);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const [journalResult, accountResult, periodResult] = await Promise.all([
        invoke(channels.JOURNAL_ENTRIES_LIST, { page, pageSize: 20, ...(status ? { status: status as JournalEntry['status'] } : {}) }),
        invoke(channels.ACCOUNTS_LIST, { pageSize: 100 }),
        invoke(channels.FISCAL_PERIODS_LIST, {}),
      ]);
      setEntries(journalResult.data);
      setTotalPages(journalResult.totalPages);
      setAccounts(accountResult.data);
      setPeriods(periodResult);
    } catch (loadError) {
      setError(errorMessage(loadError));
    } finally {
      setBusy(false);
    }
  }, [page, status]);

  useEffect(() => { void load(); }, [load]);

  async function action(channel: typeof channels.JOURNAL_ENTRIES_APPROVE | typeof channels.JOURNAL_ENTRIES_POST | typeof channels.JOURNAL_ENTRIES_DELETE_DRAFT | typeof channels.JOURNAL_ENTRIES_DUPLICATE | typeof channels.JOURNAL_ENTRIES_RETURN_FOR_EDITING, entry: JournalEntry) {
    if (channel === channels.JOURNAL_ENTRIES_POST && !window.confirm('Posting cannot be directly edited afterward. Continue?')) return;
    setBusy(true);
    try {
      const payload = channel === channels.JOURNAL_ENTRIES_POST
        ? { id: entry.id, expectedVersion: entry.version }
        : { id: entry.id };
      await invoke(channel, payload);
      await load();
    } catch (actionError) {
      setError(errorMessage(actionError));
    } finally {
      setBusy(false);
    }
  }

  async function reverse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reversing) return;
    const form = new FormData(event.currentTarget);
    const reason = String(form.get('reason') ?? '').trim();
    const effectiveDate = String(form.get('effectiveDate') ?? '');
    if (!reason || !effectiveDate) return;
    setBusy(true);
    try {
      await invoke(channels.JOURNAL_ENTRIES_REVERSE, { id: reversing.id, reason, effectiveDate });
      setReversing(null);
      await load();
    } catch (actionError) {
      setError(errorMessage(actionError));
    } finally {
      setBusy(false);
    }
  }

  async function edit(entry: JournalEntry) {
    setBusy(true);
    try {
      const detail = await invoke(channels.JOURNAL_ENTRIES_GET, { id: entry.id });
      setEditing(detail);
      setShowForm(true);
    } catch (actionError) {
      setError(errorMessage(actionError));
    } finally {
      setBusy(false);
    }
  }

  async function showDetails(entry: JournalEntry) {
    try {
      setSelected(await invoke(channels.JOURNAL_ENTRIES_GET, { id: entry.id }));
    } catch (actionError) {
      setError(errorMessage(actionError));
    }
  }

  return <section>
    <div className="flex items-center justify-between">
      <h1 className="text-xl font-semibold">{copy.journals}</h1>
      {permissions.includes('journal_entries.create') && <button className="rounded bg-sky-700 px-3 py-2 text-white" onClick={() => { setEditing(null); setShowForm((value) => !value); }}>{copy.newJournal}</button>}
    </div>
    {error && <p role="alert" className="my-3 rounded bg-red-100 p-3 text-red-900">{error}</p>}
    {reversing && <form onSubmit={reverse} className="my-4 grid gap-3 rounded border p-4" key={reversing.id}>
      <p>{reversing.entryNumber}</p>
      <label>{copy.effectiveDate}<input type="date" name="effectiveDate" required min={reversing.accountingEffectiveDate} defaultValue={reversing.accountingEffectiveDate} className="field-input" /></label>
      <label>{copy.reason}<input name="reason" required maxLength={500} className="field-input" /></label>
      <div className="flex gap-3">
        <button disabled={busy} className="rounded bg-sky-700 px-3 py-2 text-white">{copy.reverse}</button>
        <button type="button" onClick={() => setReversing(null)}>{copy.cancel}</button>
      </div>
    </form>}
    {showForm && <div className="my-4"><JournalForm copy={copy} accounts={accounts} periods={periods} initial={editing ?? undefined} onSaved={() => { setShowForm(false); setEditing(null); void load(); }} /></div>}
    <div className="my-4"><select className="rounded border p-2 dark:bg-slate-900" value={status} onChange={(event) => setStatus(event.currentTarget.value)}>
      <option value="">All statuses</option>{['draft', 'approved', 'posted', 'reversed'].map((value) => <option key={value} value={value}>{value}</option>)}
    </select></div>
    {busy && <p role="status">{copy.loading}</p>}
    {entries.length === 0 ? <p>{copy.noEntries}</p> : <div className="overflow-x-auto"><table className="w-full text-sm">
      <thead><tr className="border-b"><th className="p-2">{copy.reference}</th><th>{copy.entryDate}</th><th>{copy.period}</th><th>{copy.totalDebit}</th><th>{copy.totalCredit}</th><th>{copy.status}</th><th /></tr></thead>
      <tbody>{entries.map((entry) => <tr key={entry.id} className="border-b">
        <td className="p-2 font-mono">{entry.entryNumber}</td><td>{entry.entryDate}</td><td>{periods.find((period) => period.id === entry.fiscalPeriodId)?.name ?? entry.fiscalPeriodId}</td>
        <td>{formatJournalAmount(entry.totalDebit)}</td><td>{formatJournalAmount(entry.totalCredit)}</td><td><StatusBadge status={entry.status} /></td>
        <td className="flex gap-2 p-2">
          <button onClick={() => void showDetails(entry)}>{copy.details}</button>
          {entry.source === 'manual' && ['draft', 'approved'].includes(entry.status) && permissions.includes('journal_entries.update') && <button onClick={() => void edit(entry)}>{copy.edit}</button>}
          {entry.status === 'draft' && permissions.includes('journal_entries.approve') && <button onClick={() => void action(channels.JOURNAL_ENTRIES_APPROVE, entry)}>{copy.approve}</button>}
          {entry.status === 'draft' && permissions.includes('journal_entries.delete') && <button onClick={() => void action(channels.JOURNAL_ENTRIES_DELETE_DRAFT, entry)}>{copy.delete}</button>}
          {entry.status === 'approved' && permissions.includes('journal_entries.return_for_editing') && <button onClick={() => void action(channels.JOURNAL_ENTRIES_RETURN_FOR_EDITING, entry)}>{copy.returnForEditing}</button>}
          {['draft', 'approved'].includes(entry.status) && permissions.includes('journal_entries.post') && <button onClick={() => void action(channels.JOURNAL_ENTRIES_POST, entry)}>{copy.post}</button>}
          {entry.status === 'posted' && permissions.includes('journal_entries.reverse') && <button onClick={() => setReversing(entry)}>{copy.reverse}</button>}
          {entry.source === 'manual' && ['general', 'adjustment'].includes(entry.entryType) && permissions.includes('journal_entries.create') && <button onClick={() => void action(channels.JOURNAL_ENTRIES_DUPLICATE, entry)}>{copy.duplicate}</button>}
        </td>
      </tr>)}</tbody>
    </table></div>}
    <div className="mt-3 flex gap-2"><button disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>‹</button><span>{page}/{totalPages}</span><button disabled={page >= totalPages} onClick={() => setPage((value) => value + 1)}>›</button></div>
    {selected && <div className="mt-4 rounded border p-4">
      <h2 className="font-semibold">{copy.details}: {selected.entryNumber}</h2>
      <p>{selected.description ?? ''}</p>
      {selected.postedAt && <p>{copy.post}: {selected.postedAt} ? {selected.postedById}</p>}
      <p>{copy.effectiveDate}: {selected.accountingEffectiveDate} · {copy.status}: {selected.status}</p>
      {selected.lines?.map((line) => <p key={line.id}>{line.accountCode} — debit {line.debitAmount} / credit {line.creditAmount}</p>)}
    </div>}
  </section>;
}

export function IntegrityPage({ locale }: PageProps) {
  const copy = labels[locale];
  const permissions = useSelector((state: RootState) => state.app.permissions);
  const [results, setResults] = useState<Awaited<ReturnType<typeof invoke<typeof channels.ACCOUNTING_INTEGRITY_CHECK>>> | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [settings, setSettings] = useState<SettingItem[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function run() {
    setResults(null);
    setError('');
    setBusy(true);
    try {
      setResults(await invoke(channels.ACCOUNTING_INTEGRITY_CHECK));
    } catch (runError) {
      setError(errorMessage(runError));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!permissions.includes('audit_logs.view')) return;
    void invoke(channels.AUDIT_LOGS_LIST, { pageSize: 50 }).then((response) => setAuditLogs(response.data)).catch((loadError) => setError(errorMessage(loadError)));
  }, [permissions]);

  useEffect(() => {
    if (!permissions.includes('accounting.settings.manage')) return;
    void invoke(channels.ACCOUNTING_SETTINGS_LIST).then(setSettings).catch((loadError) => setError(errorMessage(loadError)));
  }, [permissions]);

  async function updateSetting(key: string, value: string) {
    setBusy(true);
    try {
      const updated = await invoke(channels.ACCOUNTING_SETTINGS_SET, { key, value });
      setSettings((current) => current.map((setting) => setting.key === key ? updated : setting));
    } catch (updateError) {
      setError(errorMessage(updateError));
    } finally {
      setBusy(false);
    }
  }

  return <section>
    <h1 className="text-xl font-semibold">{copy.integrity}</h1>
    <button className="my-4 rounded bg-sky-700 px-3 py-2 text-white" onClick={() => void run()}>{copy.runCheck}</button>
    {busy && <p role="status">{copy.loading}</p>}
    {error && <p role="alert" className="rounded bg-red-100 p-3 text-red-900">{error}</p>}
    {results && (results.length === 0 ? <p>{copy.noIssues}</p> : <table className="w-full text-sm">
      <thead><tr><th>{copy.severity}</th><th>{copy.entity}</th><th>{copy.description}</th><th>{copy.remediation}</th></tr></thead>
      <tbody>{results.map((result) => <tr key={`${result.check}-${result.affectedEntity}`}><td>{result.severity}</td><td>{result.affectedEntity}</td><td>{result.description}</td><td>{result.remediation}</td></tr>)}</tbody>
    </table>)}
    {auditLogs.length > 0 && <div className="mt-8">
      <h2 className="text-lg font-semibold">{copy.audit}</h2>
      <div className="mt-3 overflow-x-auto"><table className="w-full text-sm">
        <thead><tr><th>{copy.timestamp}</th><th>{copy.action}</th><th>{copy.entity}</th><th>{copy.result}</th></tr></thead>
        <tbody>{auditLogs.map((log) => <tr key={log.id}><td>{log.timestamp}</td><td>{log.action}</td><td>{log.entityType} / {log.entityId ?? '—'}</td><td>{log.result}</td></tr>)}</tbody>
      </table></div>
    </div>}
    {settings.length > 0 && <div className="mt-8">
      <h2 className="text-lg font-semibold">{copy.settings}</h2>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {settings.map((setting) => <label key={setting.key} className="rounded border p-3">
          {setting.key === 'journal.approval_required' ? copy.approval : setting.key === 'journal.segregation_of_duties' ? copy.segregation : setting.key}
          {setting.type === 'boolean'
            ? <select className="field-input" value={setting.value} onChange={(event) => void updateSetting(setting.key, event.currentTarget.value)}>
              <option value="true">true</option><option value="false">false</option>
            </select>
            : <input className="field-input" key={setting.value} defaultValue={setting.value}
                readOnly={setting.key === 'accounting.base_currency'} onBlur={(event) => {
                  if (event.currentTarget.value !== setting.value) void updateSetting(setting.key, event.currentTarget.value);
                }} />}
        </label>)}
      </div>
    </div>}
  </section>;
}
