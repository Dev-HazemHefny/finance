import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useSelector } from 'react-redux';
import type { AccountListRequest, AccountReportGroup, AccountResult } from '@shared/contracts';
import type { Account, PaginatedResult } from '@shared/types';
import { ACCOUNT_SUBTYPES, ACCOUNT_TYPE_NORMAL_BALANCE } from '@shared/types/accountClassifications';
import { invoke, accountingChannels as channels } from '../../app/ipc';
import { AccountIdentity, AccountLookup, AccountPath, accountName, accountTypeLabels } from '../../components/accounting/AccountLookup';
import type { RootState } from '../../store/store';

const labels = {
  en: {
    title: 'Chart of Accounts', template: 'Initialize account template', tree: 'Tree', table: 'Table',
    search: 'Search', type: 'Account type', activeStatus: 'Active status', postingStatus: 'Posting eligibility',
    all: 'All', active: 'Active', inactive: 'Inactive', posting: 'Posting', summary: 'Summary',
    create: 'Create account', createChild: 'Create child account', edit: 'Edit', deactivate: 'Deactivate', reactivate: 'Reactivate',
    delete: 'Delete', details: 'Details', code: 'Code', nameAr: 'Arabic name', nameEn: 'English name',
    parent: 'Parent account', subtype: 'Subtype', balance: 'Normal balance', group: 'Report group',
    debit: 'Debit', credit: 'Credit', control: 'Control category', accounts_receivable: 'Accounts Receivable', accounts_payable: 'Accounts Payable',
    description: 'Description', save: 'Save', cancel: 'Cancel', empty: 'No accounts found.', loading: 'Loading…',
    previous: 'Previous page', next: 'Next page', size: 'Page size', sort: 'Sort by', direction: 'Sort direction',
    asc: 'Ascending', desc: 'Descending', level: 'Level', expand: 'Expand', collapse: 'Collapse', none: 'None',
    status: 'Status', actions: 'Actions', count: 'Matching accounts', close: 'Close',
  },
  ar: {
    title: 'شجرة الحسابات', template: 'تهيئة قالب الحسابات', tree: 'شجرة', table: 'جدول',
    search: 'بحث', type: 'نوع الحساب', activeStatus: 'حالة الحساب', postingStatus: 'أهلية الترحيل',
    all: 'الكل', active: 'نشط', inactive: 'غير نشط', posting: 'ترحيل', summary: 'تجميعي',
    create: 'إنشاء حساب', createChild: 'إنشاء حساب فرعي', edit: 'تعديل', deactivate: 'إلغاء التفعيل', reactivate: 'إعادة التفعيل',
    delete: 'حذف', details: 'التفاصيل', code: 'الكود', nameAr: 'الاسم بالعربية', nameEn: 'الاسم بالإنجليزية',
    parent: 'الحساب الأب', subtype: 'التصنيف', balance: 'الرصيد الطبيعي', group: 'مجموعة التقرير',
    debit: 'مدين', credit: 'دائن', control: 'فئة المراقبة', accounts_receivable: 'الذمم المدينة', accounts_payable: 'الذمم الدائنة',
    description: 'الوصف', save: 'حفظ', cancel: 'إلغاء', empty: 'لا توجد حسابات.', loading: 'جارٍ التحميل…',
    previous: 'الصفحة السابقة', next: 'الصفحة التالية', size: 'حجم الصفحة', sort: 'الترتيب حسب', direction: 'اتجاه الترتيب',
    asc: 'تصاعدي', desc: 'تنازلي', level: 'المستوى', expand: 'توسيع', collapse: 'طي', none: 'بدون',
    status: 'الحالة', actions: 'الإجراءات', count: 'الحسابات المطابقة', close: 'إغلاق',
  },
};

const arabicSubtypes: Record<string, string> = {
  current_assets: 'أصول متداولة', non_current_assets: 'أصول غير متداولة', cash: 'النقدية وما يعادلها',
  accounts_receivable: 'الذمم المدينة', inventory: 'المخزون', prepaid_expenses: 'مصروفات مدفوعة مقدمًا',
  fixed_assets: 'أصول ثابتة', contra_assets: 'حساب مقابل للأصول', current_liabilities: 'التزامات متداولة',
  non_current_liabilities: 'التزامات غير متداولة', accounts_payable: 'الذمم الدائنة', accrued_liabilities: 'مصروفات مستحقة',
  deferred_revenue: 'إيرادات مؤجلة', loans: 'قروض', capital: 'رأس المال', retained_earnings: 'أرباح محتجزة',
  other_equity: 'حقوق ملكية أخرى', operating_revenue: 'إيرادات تشغيلية', other_income: 'إيرادات أخرى',
  contra_revenue: 'حساب مقابل للإيرادات', cost_of_goods_sold: 'تكلفة البضاعة المباعة',
  operating_expenses: 'مصروفات تشغيلية', other_expenses: 'مصروفات أخرى', tax_expenses: 'مصروفات ضريبية',
};

type Locale = keyof typeof labels;
type Copy = typeof labels.en;
type AccountPage = PaginatedResult<AccountResult>;

function errorMessage(error: unknown, locale: Locale) {
  const message = error instanceof Error ? error.message : '';
  if (locale === 'en') return message || 'The account operation failed.';
  const translations: [RegExp, string][] = [
    [/circular/i, 'لا يمكن إنشاء علاقة دائرية بين الحسابات.'],
    [/referenced.*delet/i, 'لا يمكن حذف حساب له حسابات فرعية أو مراجع مالية.'],
    [/financial history/i, 'السجل المالي يمنع إجراء هذا التغيير على الحساب.'],
    [/already exists/i, 'كود الحساب موجود بالفعل.'],
    [/child account type/i, 'يجب أن يتطابق نوع الحساب الفرعي مع نوع حسابه الأب.'],
    [/active parent/i, 'اختر حسابًا أبًا نشطًا.'],
    [/parent|children/i, 'الحساب الأب غير مؤهل أو أن الحساب يحتوي على حسابات فرعية.'],
    [/control/i, 'تصنيف حساب المراقبة غير صالح لنوع الحساب أو أهلية الترحيل.'],
    [/report group/i, 'مجموعة التقرير غير متوافقة مع نوع الحساب.'],
    [/normal balance|subtype/i, 'راجع التصنيف والرصيد الطبيعي للحساب.'],
    [/required/i, 'أدخل كود الحساب والاسمين.'],
    [/forbidden|permission/i, 'ليس لديك صلاحية لإجراء هذه العملية.'],
  ];
  return translations.find(([pattern]) => pattern.test(message))?.[1] ?? 'تعذّر إتمام عملية الحساب. راجع البيانات وحاول مرة أخرى.';
}

function subtypeName(value: string | undefined, locale: Locale) {
  if (!value) return '—';
  return locale === 'ar' ? arabicSubtypes[value] ?? '—' : value.replace(/_/g, ' ').replace(/^./, (letter) => letter.toUpperCase());
}

function AccountStatus({ account, copy }: { account: AccountResult; copy: Copy }) {
  return <>{account.isPosting ? copy.posting : copy.summary} · {account.isActive ? copy.active : copy.inactive}
    {account.controlAccountCategory && ` · ${copy[account.controlAccountCategory]}`}</>;
}

function Pagination({ result, copy, setPage }: { result: AccountPage; copy: Copy; setPage: (page: number) => void }) {
  return <div className="my-2 flex flex-wrap items-center gap-3 text-sm">
    <button type="button" className="rounded border px-2 py-1 disabled:opacity-50" disabled={result.page <= 1}
      onClick={() => setPage(result.page - 1)}>{copy.previous}</button>
    <span aria-live="polite">{result.page} / {Math.max(result.totalPages, 1)} · {copy.count} {result.total}</span>
    <button type="button" className="rounded border px-2 py-1 disabled:opacity-50" disabled={result.page >= result.totalPages}
      onClick={() => setPage(result.page + 1)}>{copy.next}</button>
  </div>;
}

function TreeBranch({ parent, trail, locale, revision, select }: {
  parent: AccountResult; trail: readonly string[]; locale: Locale; revision: number; select: (account: AccountResult) => void;
}) {
  const copy = labels[locale];
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<AccountPage>();
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setResult(undefined);
    setError('');
    void invoke(channels.ACCOUNTS_TREE, { parentId: parent.id, page, pageSize: 25 }).then((response) => {
      if (!current) return;
      if (page > 1 && page > response.totalPages) setPage(Math.max(response.totalPages, 1));
      else setResult(response);
    }).catch((failure) => { if (current) setError(errorMessage(failure, locale)); });
    return () => { current = false; };
  }, [parent.id, page, locale, revision]);
  if (error) return <p role="alert">{error}</p>;
  if (!result) return <p role="status">{copy.loading}</p>;
  return <div className="ms-4 border-s ps-3">
    <ul>{result.data.filter((node) => !trail.includes(node.id)).map((node) =>
      <TreeNode key={node.id} node={node} trail={trail} locale={locale} revision={revision} select={select} />)}</ul>
    {result.totalPages > 1 && <Pagination result={result} copy={copy} setPage={setPage} />}
  </div>;
}

function TreeNode({ node, trail, locale, revision, select }: {
  node: AccountResult; trail: readonly string[]; locale: Locale; revision: number; select: (account: AccountResult) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const copy = labels[locale];
  return <li className="my-1">
    <div className="flex flex-wrap items-baseline gap-2">
      {node.hasChildren && <button type="button" aria-label={`${expanded ? copy.collapse : copy.expand} ${node.code}`}
        aria-expanded={expanded} className="rounded border px-2" onClick={() => setExpanded(!expanded)}>{expanded ? '−' : '+'}</button>}
      <button type="button" className="text-start underline" onClick={() => select(node)}><AccountIdentity account={node} locale={locale} /></button>
      <span className="text-sm"><AccountStatus account={node} copy={copy} /></span>
    </div>
    {expanded && node.hasChildren && <TreeBranch parent={node} trail={[...trail, node.id]} locale={locale} revision={revision} select={select} />}
  </li>;
}

function AccountEditor({ account, parent, locale, groups, close, saved }: {
  account?: AccountResult; parent?: AccountResult; locale: Locale; groups: AccountReportGroup[];
  close: () => void; saved: (id: string) => void;
}) {
  const copy = labels[locale];
  const dialog = useRef<HTMLDialogElement>(null);
  const [parentId, setParentId] = useState(account?.parentId ?? parent?.id ?? '');
  const [type, setType] = useState(account?.accountType ?? parent?.accountType ?? 'assets' as Account['accountType']);
  const [subtype, setSubtype] = useState(account ? account.subtype ?? '' : ACCOUNT_SUBTYPES[type][0] ?? '');
  const [balance, setBalance] = useState<Account['normalBalance']>(account?.normalBalance ?? ACCOUNT_TYPE_NORMAL_BALANCE[type]);
  const [group, setGroup] = useState(account?.reportGroupId ?? '');
  const [control, setControl] = useState<Account['controlAccountCategory']>(account?.controlAccountCategory);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { dialog.current?.showModal(); }, []);

  function selectSubtype(nextType: Account['accountType'], nextSubtype: string) {
    setSubtype(nextSubtype);
    setBalance(nextSubtype === 'contra_assets' ? 'credit' as Account['normalBalance']
      : nextSubtype === 'contra_revenue' ? 'debit' as Account['normalBalance'] : ACCOUNT_TYPE_NORMAL_BALANCE[nextType]);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = {
      code: String(form.get('code')).trim(), nameAr: String(form.get('nameAr')).trim(), nameEn: String(form.get('nameEn')).trim(),
      accountType: type, subtype, normalBalance: balance, description: String(form.get('description')),
      isPosting: form.has('isPosting'), isControlAccount: Boolean(control), controlAccountCategory: control,
    };
    setBusy(true);
    setError('');
    try {
      const result = account
        ? await invoke(channels.ACCOUNTS_UPDATE, { id: account.id, patch: { ...input, subtype: subtype || undefined, parentId: parentId || null, reportGroupId: group || null, controlAccountCategory: control ?? null } })
        : await invoke(channels.ACCOUNTS_CREATE, { ...input, parentId: parentId || undefined, reportGroupId: group || undefined, isActive: form.has('isActive') });
      saved(result.id);
    } catch (failure) {
      setError(errorMessage(failure, locale));
    } finally {
      setBusy(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby="account-editor-heading" dir={locale === 'ar' ? 'rtl' : 'ltr'}
    className="max-h-[90vh] w-[min(48rem,95vw)] rounded border bg-white p-5 text-slate-900 backdrop:bg-black/50 dark:bg-slate-900 dark:text-slate-100"
    onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>
    <h2 id="account-editor-heading" className="mb-3 text-lg font-semibold">{account ? copy.edit : parent ? copy.createChild : copy.create}</h2>
    <form onSubmit={(event) => void submit(event)} className="grid gap-3 md:grid-cols-2">
      <label>{copy.code}<input name="code" dir="ltr" defaultValue={account?.code} maxLength={128} required className="field-input" /></label>
      <label>{copy.type}<select value={type} className="field-input" onChange={(event) => {
        const next = event.currentTarget.value as Account['accountType'];
        setType(next);
        selectSubtype(next, ACCOUNT_SUBTYPES[next][0] ?? '');
        setParentId('');
        setGroup('');
        setControl(undefined);
      }}>{Object.entries(accountTypeLabels[locale]).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
      <label>{copy.nameEn}<input name="nameEn" dir="ltr" defaultValue={account?.nameEn} maxLength={256} required className="field-input" /></label>
      <label>{copy.nameAr}<input name="nameAr" dir="rtl" defaultValue={account?.nameAr} maxLength={256} required className="field-input" /></label>
      <AccountLookup context="parent-account" label={copy.parent} locale={locale} accountType={type} excludeId={account?.id}
        value={parentId} onChange={setParentId} />
      <label>{copy.subtype}<select value={subtype} className="field-input" onChange={(event) => selectSubtype(type, event.currentTarget.value)}>
        {!subtype && <option value="">{copy.none}</option>}
        {ACCOUNT_SUBTYPES[type].map((value) => <option key={value} value={value}>{subtypeName(value, locale)}</option>)}
      </select></label>
      <label>{copy.balance}<select value={balance} className="field-input" onChange={(event) => setBalance(event.currentTarget.value as Account['normalBalance'])}>
        <option value="debit">{copy.debit}</option><option value="credit">{copy.credit}</option>
      </select></label>
      <label>{copy.group}<select value={group} className="field-input" onChange={(event) => setGroup(event.currentTarget.value)}>
        <option value="">{copy.none}</option>{groups.filter((entry) => entry.section === type).map((entry) =>
          <option key={entry.id} value={entry.id}>{accountName(entry, locale)}</option>)}
      </select></label>
      <label>{copy.control}<select value={control ?? ''} className="field-input" onChange={(event) => setControl((event.currentTarget.value || undefined) as Account['controlAccountCategory'])}>
        <option value="">{copy.none}</option>
        {type === 'assets' && <option value="accounts_receivable">{copy.accounts_receivable}</option>}
        {type === 'liabilities' && <option value="accounts_payable">{copy.accounts_payable}</option>}
      </select></label>
      <label>{copy.description}<textarea name="description" defaultValue={account?.description} maxLength={4000} className="field-input" /></label>
      <label><input type="checkbox" name="isPosting" defaultChecked={account?.isPosting ?? true} /> {copy.posting}</label>
      {!account && <label><input type="checkbox" name="isActive" defaultChecked /> {copy.active}</label>}
      {error && <p role="alert" className="text-red-700 dark:text-red-300 md:col-span-2">{error}</p>}
      <div className="flex gap-2 md:col-span-2">
        <button disabled={busy} className="rounded bg-sky-700 px-4 py-2 text-white">{copy.save}</button>
        <button type="button" disabled={busy} onClick={close} className="rounded border px-4 py-2">{copy.cancel}</button>
      </div>
    </form>
  </dialog>;
}

export function AccountsPage({ locale }: { locale: Locale }) {
  const copy = labels[locale];
  const permissions = useSelector((state: RootState) => state.app.permissions);
  const [view, setView] = useState<'tree' | 'table'>('tree');
  const [query, setQuery] = useState<AccountListRequest>({ page: 1, pageSize: 25 });
  const [result, setResult] = useState<AccountPage>();
  const [groups, setGroups] = useState<AccountReportGroup[]>([]);
  const [editor, setEditor] = useState<{ account?: AccountResult; parent?: AccountResult }>();
  const [selected, setSelected] = useState<AccountResult>();
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const filtered = Boolean(query.search?.trim() || query.accountType || query.control || query.parentId ||
    query.active !== undefined || query.posting !== undefined);
  const tree = view === 'tree' && !filtered;

  useEffect(() => {
    let current = true;
    void invoke(channels.ACCOUNTS_REPORT_GROUPS).then((response) => {
      if (current) setGroups(response);
    }).catch((failure) => { if (current) setError(errorMessage(failure, locale)); });
    return () => { current = false; };
  }, [locale]);

  useEffect(() => {
    let current = true;
    setLoadError('');
    const channel = tree ? channels.ACCOUNTS_TREE : channels.ACCOUNTS_LIST;
    const timer = window.setTimeout(() => {
      void invoke(channel, query).then((response) => {
        if (!current) return;
        if (response.page > 1 && response.page > response.totalPages) {
          setQuery((previous) => ({ ...previous, page: Math.max(response.totalPages, 1) }));
        } else setResult(response);
      }).catch((failure) => { if (current) setLoadError(errorMessage(failure, locale)); });
    }, query.search ? 150 : 0);
    return () => { current = false; window.clearTimeout(timer); };
  }, [query, tree, revision, locale]);

  function filter(patch: AccountListRequest) {
    setResult(undefined);
    setQuery((previous) => ({ ...previous, ...patch, page: 1 }));
  }

  function selectPage(page: number) {
    setResult(undefined);
    setQuery((previous) => ({ ...previous, page }));
  }

  async function selectAccount(id: string) {
    try { setSelected(await invoke(channels.ACCOUNTS_GET, { id })); }
    catch (failure) { setError(errorMessage(failure, locale)); }
  }

  async function mutate(action: () => Promise<unknown>, account?: AccountResult, remove = false) {
    setBusy(true);
    setError('');
    try {
      await action();
      if (account && selected?.id === account.id) {
        if (remove) setSelected(undefined);
        else await selectAccount(account.id);
      }
      setRevision((current) => current + 1);
    } catch (failure) {
      setError(errorMessage(failure, locale));
    } finally {
      setBusy(false);
    }
  }

  function actions(account: AccountResult, withDetails = false) {
    return <div className="flex flex-wrap gap-3 py-1">
      {withDetails && <button type="button" onClick={() => setSelected(account)}>{copy.details}</button>}
      {permissions.includes('accounts.update') && <button type="button" onClick={() => setEditor({ account })}>{copy.edit}</button>}
      {permissions.includes('accounts.create') && account.isActive && !account.isPosting &&
        <button type="button" onClick={() => setEditor({ parent: account })}>{copy.createChild}</button>}
      {permissions.includes(account.isActive ? 'accounts.deactivate' : 'accounts.reactivate') && <button type="button" disabled={busy} onClick={() => {
        const action = account.isActive ? copy.deactivate : copy.reactivate;
        if (window.confirm(`${action} ${account.code}?`)) void mutate(() => invoke(
          account.isActive ? channels.ACCOUNTS_DEACTIVATE : channels.ACCOUNTS_REACTIVATE, { id: account.id }), account);
      }}>{account.isActive ? copy.deactivate : copy.reactivate}</button>}
      {permissions.includes('accounts.delete') && <button type="button" disabled={busy || account.hasChildren} onClick={() => {
        if (window.confirm(`${copy.delete} ${account.code}?`)) void mutate(() => invoke(channels.ACCOUNTS_DELETE, { id: account.id }), account, true);
      }}>{copy.delete}</button>}
    </div>;
  }

  function statusFilter(label: string, key: 'active' | 'posting', yes: string, no: string) {
    return <label>{label}<select className="field-input" value={query[key] === undefined ? '' : String(query[key])}
      onChange={(event) => filter({ [key]: event.currentTarget.value ? event.currentTarget.value === 'true' : undefined })}>
      <option value="">{copy.all}</option><option value="true">{yes}</option><option value="false">{no}</option>
    </select></label>;
  }

  return <section>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-xl font-semibold">{copy.title}</h1>
      {permissions.includes('accounts.create') && <div className="flex flex-wrap gap-2">
        <button type="button" className="rounded border px-3 py-2" disabled={busy}
          onClick={() => void mutate(() => invoke(channels.ACCOUNTS_TEMPLATE_INIT))}>{copy.template}</button>
        <button type="button" className="rounded bg-sky-700 px-3 py-2 text-white" onClick={() => setEditor({})}>{copy.create}</button>
      </div>}
    </div>
    {(error || loadError) && <p role="alert" className="my-2 text-red-700 dark:text-red-300">{error || loadError}</p>}
    <div className="my-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <label>{copy.search}<input maxLength={128} className="field-input" value={query.search ?? ''} onChange={(event) => filter({ search: event.currentTarget.value })} /></label>
      <label>{copy.type}<select className="field-input" value={query.accountType ?? ''} onChange={(event) => filter({ accountType: (event.currentTarget.value || undefined) as Account['accountType'] | undefined })}>
        <option value="">{copy.all}</option>{Object.entries(accountTypeLabels[locale]).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select></label>
      {statusFilter(copy.activeStatus, 'active', copy.active, copy.inactive)}
      {statusFilter(copy.postingStatus, 'posting', copy.posting, copy.summary)}
      <label>{copy.control}<select className="field-input" value={query.control ?? ''} onChange={(event) => filter({ control: (event.currentTarget.value || undefined) as AccountListRequest['control'] })}>
        <option value="">{copy.all}</option><option value="none">{copy.none}</option>
        <option value="accounts_receivable">{copy.accounts_receivable}</option><option value="accounts_payable">{copy.accounts_payable}</option>
      </select></label>
      <AccountLookup context="general" posting={false} label={copy.parent} locale={locale} value={query.parentId ?? ''}
        onChange={(id) => filter({ parentId: id || undefined })} />
      <label>{copy.sort}<select className="field-input" value={query.sortBy ?? 'code'} onChange={(event) => filter({ sortBy: event.currentTarget.value as AccountListRequest['sortBy'] })}>
        {(['code', 'nameEn', 'nameAr', 'accountType', 'level'] as const).map((key) => <option key={key} value={key}>{copy[key === 'accountType' ? 'type' : key]}</option>)}
      </select></label>
      <label>{copy.direction}<select className="field-input" value={query.sortDir ?? 'asc'} onChange={(event) => filter({ sortDir: event.currentTarget.value as 'asc' | 'desc' })}>
        <option value="asc">{copy.asc}</option><option value="desc">{copy.desc}</option>
      </select></label>
    </div>
    <div className="mb-3 flex flex-wrap items-center gap-2">
      {(['tree', 'table'] as const).map((mode) => <button key={mode} type="button" aria-pressed={view === mode}
        className={`rounded border px-3 py-1 ${view === mode ? 'bg-sky-100 text-sky-900' : ''}`}
        onClick={() => { if (mode !== view) { setView(mode); filter({}); } }}>{copy[mode]}</button>)}
      <label className="ms-auto">{copy.size} <select className="rounded border bg-transparent p-1" value={query.pageSize}
        onChange={(event) => filter({ pageSize: Number(event.currentTarget.value) })}>
        {[10, 25, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
      </select></label>
    </div>
    {!result && !loadError && <p role="status">{copy.loading}</p>}
    {result && result.data.length === 0 && <p>{copy.empty}</p>}
    {result && result.data.length > 0 && <>
      {view === 'tree' ? <ul>{result.data.map((node) => tree
        ? <TreeNode key={node.id} node={node} trail={[]} locale={locale} revision={revision} select={setSelected} />
        : <li key={node.id} className="border-b py-2">
          <p className="text-sm"><AccountPath account={node} locale={locale} /></p>
          <button className="underline" type="button" onClick={() => setSelected(node)}><AccountIdentity account={node} locale={locale} /></button>
          {' · '}<AccountStatus account={node} copy={copy} />
        </li>)}</ul>
        : <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={copy.title}><table className="w-full text-sm [&_td]:p-2 [&_th]:p-2 [&_th]:text-start">
          <thead><tr className="border-b">{[copy.code, locale === 'ar' ? copy.nameAr : copy.nameEn, copy.parent, copy.type, copy.subtype,
            copy.balance, copy.postingStatus, copy.control, copy.status, copy.actions].map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
          <tbody>{result.data.map((account) => {
            const parent = account.ancestors[account.ancestors.length - 1];
            return <tr key={account.id} className="border-b">
              <td><bdi dir="ltr">{account.code}</bdi></td><td className="break-words">{accountName(account, locale)}</td>
              <td>{parent ? <AccountIdentity account={parent} locale={locale} /> : '—'}</td>
              <td>{accountTypeLabels[locale][account.accountType]}</td><td>{subtypeName(account.subtype, locale)}</td><td>{copy[account.normalBalance]}</td>
              <td>{account.isPosting ? copy.posting : copy.summary}</td><td>{account.controlAccountCategory ? copy[account.controlAccountCategory] : '—'}</td>
              <td>{account.isActive ? copy.active : copy.inactive}</td><td>{actions(account, true)}</td>
            </tr>;
          })}</tbody>
        </table></div>}
      <Pagination result={result} copy={copy} setPage={selectPage} />
    </>}
    {selected && <section className="my-4 rounded border p-4" aria-label={copy.details}>
      <div className="flex justify-between gap-2"><h2 className="font-semibold"><AccountIdentity account={selected} locale={locale} /></h2>
        <button type="button" onClick={() => setSelected(undefined)}>{copy.close}</button></div>
      <p><bdi>{selected.nameAr}</bdi> / <bdi>{selected.nameEn}</bdi></p>
      {selected.ancestors.length > 0 && <p><AccountPath account={selected} locale={locale} /></p>}
      <p>{accountTypeLabels[locale][selected.accountType]} · {subtypeName(selected.subtype, locale)} · {copy[selected.normalBalance]}
        {' · '}{copy.level} {selected.level} · <AccountStatus account={selected} copy={copy} /></p>
      {selected.reportGroupId && groups.filter((entry) => entry.id === selected.reportGroupId).map((entry) =>
        <p key={entry.id}>{copy.group} · {accountName(entry, locale)}</p>)}
      {selected.description && <p className="whitespace-pre-wrap">{selected.description}</p>}
      {actions(selected)}
    </section>}
    {editor && <AccountEditor {...editor} locale={locale} groups={groups} close={() => setEditor(undefined)} saved={(id) => {
      setEditor(undefined);
      setRevision((current) => current + 1);
      void selectAccount(id);
    }} />}
  </section>;
}
