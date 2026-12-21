import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import type { AccountLookupRequest, AccountResult } from '@shared/contracts';
import { invoke, accountingChannels as channels } from '../../app/ipc';

export const accountTypeLabels = {
  en: { assets: 'Assets', liabilities: 'Liabilities', equity: 'Equity', revenue: 'Revenue', expenses: 'Expenses' },
  ar: { assets: 'الأصول', liabilities: 'الالتزامات', equity: 'حقوق الملكية', revenue: 'الإيرادات', expenses: 'المصروفات' },
};

const labels = {
  en: { search: 'Search accounts', clear: 'Clear selection', load: 'Searching…', empty: 'No eligible accounts.',
    error: 'Account search failed.', missing: 'Selected account could not be loaded.', next: 'Next results',
    previous: 'Previous results', active: 'Active', inactive: 'Inactive', posting: 'Posting', summary: 'Summary', control: 'Control account' },
  ar: { search: 'ابحث عن حساب', clear: 'مسح الاختيار', load: 'جارٍ البحث…', empty: 'لا توجد حسابات مؤهلة.',
    error: 'تعذّر البحث عن الحسابات.', missing: 'تعذّر تحميل الحساب المختار.', next: 'النتائج التالية',
    previous: 'النتائج السابقة', active: 'نشط', inactive: 'غير نشط', posting: 'ترحيل', summary: 'تجميعي', control: 'حساب مراقبة' },
};

type Locale = keyof typeof labels;
type Props = Pick<AccountLookupRequest, 'context' | 'excludeId' | 'accountType' | 'active' | 'posting' | 'control' | 'parentId'> & {
  locale: Locale;
  label: string;
  value: string;
  onChange: (id: string, account?: AccountResult) => void;
};

export function accountName(account: Pick<AccountResult, 'nameAr' | 'nameEn'>, locale: Locale) {
  return locale === 'ar' ? account.nameAr : account.nameEn;
}

export function AccountIdentity({ account, locale }: { account: AccountResult['ancestors'][number]; locale: Locale }) {
  return <><bdi dir="ltr">{account.code}</bdi>{' '}<bdi>{accountName(account, locale)}</bdi></>;
}

export function AccountPath({ account, locale }: { account: AccountResult; locale: Locale }) {
  return <>{account.ancestors.map((ancestor) => <span key={ancestor.id}>
    <AccountIdentity account={ancestor} locale={locale} /> {' / '}
  </span>)}</>;
}

export function AccountLookup({ locale, label, value, onChange, context, excludeId, accountType, active, posting, control, parentId }: Props) {
  const copy = labels[locale];
  const id = useId();
  const [selected, setSelected] = useState<AccountResult>();
  const [selectionError, setSelectionError] = useState(false);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<{ data: AccountResult[]; totalPages: number }>();
  const [error, setError] = useState(false);
  const [cursor, setCursor] = useState(-1);

  useEffect(() => {
    setSelectionError(false);
    if (!value || selected?.id === value) return;
    let current = true;
    void invoke(channels.ACCOUNTS_GET, { id: value }).then((account) => {
      if (current) setSelected(account);
    }).catch(() => { if (current) setSelectionError(true); });
    return () => { current = false; };
  }, [value, selected?.id]);

  useEffect(() => {
    if (!open) return;
    let current = true;
    setResult(undefined);
    setError(false);
    setCursor(-1);
    const timer = window.setTimeout(() => {
      void invoke(channels.ACCOUNTS_LOOKUP, { context, excludeId, accountType, active, posting, control, parentId, search, page, pageSize: 15 })
        .then((response) => { if (current) setResult(response); })
        .catch(() => { if (current) setError(true); });
    }, search ? 150 : 0);
    return () => { current = false; window.clearTimeout(timer); };
  }, [open, search, page, context, excludeId, accountType, active, posting, control, parentId]);

  function dismiss() {
    setOpen(false);
    setSearch('');
    setPage(1);
  }

  function choose(account: AccountResult) {
    setSelected(account);
    onChange(account.id, account);
    dismiss();
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      const length = result?.data.length ?? 0;
      if (!length) return;
      setCursor((index) => event.key === 'ArrowDown' ? (index + 1) % length : (index <= 0 ? length - 1 : index - 1));
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      const account = result?.data[cursor];
      if (account) choose(account);
    }
  }

  useEffect(() => {
    if (cursor >= 0) document.getElementById(`${id}-option-${cursor}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [cursor, id]);

  const display = value && selected?.id === value ? selected : undefined;
  return <div className="relative min-w-48" onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) dismiss();
  }}>
    <label htmlFor={id} className="block">{label}</label>
    <div className="flex items-center gap-2">
      <input id={id} role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={open ? `${id}-results` : undefined}
        aria-activedescendant={open && cursor >= 0 ? `${id}-option-${cursor}` : undefined}
        autoComplete="off" maxLength={128} className="field-input min-w-0" value={search} placeholder={copy.search}
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onKeyDown={handleKey}
        onChange={(event) => { setResult(undefined); setCursor(-1); setSearch(event.currentTarget.value); setPage(1); setOpen(true); }} />
      {value && <button type="button" className="rounded border px-2 py-1" aria-label={copy.clear} onClick={() => {
        setSelected(undefined);
        onChange('');
      }}>×</button>}
    </div>
    {display && <p className="break-words text-sm"><AccountIdentity account={display} locale={locale} /> · {display.isActive ? copy.active : copy.inactive}</p>}
    {selectionError && <p role="alert">{copy.missing}</p>}
    {open && <div className="relative z-10 min-w-48 rounded border bg-white p-2 shadow dark:bg-slate-900">
      <div id={`${id}-results`} role="listbox" aria-label={copy.search} aria-busy={!result && !error} className="max-h-60 overflow-auto">
        {result?.data.map((account, index) => <div key={account.id} role="option" id={`${id}-option-${index}`}
          aria-selected={account.id === value} className={`cursor-pointer break-words rounded p-2 ${index === cursor ? 'bg-sky-100 dark:bg-sky-900' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}
          onMouseDown={(event) => event.preventDefault()} onClick={() => choose(account)}>
          <AccountIdentity account={account} locale={locale} />
          <p className="text-xs">{accountTypeLabels[locale][account.accountType]} · {account.isPosting ? copy.posting : copy.summary}
            {' · '}{account.isActive ? copy.active : copy.inactive}{account.isControlAccount && ` · ${copy.control}`}</p>
          {account.ancestors.length > 0 && <p className="text-xs"><AccountPath account={account} locale={locale} /></p>}
        </div>)}
      </div>
      <p role="status" className="text-sm">{error ? copy.error : !result ? copy.load : !result.data.length ? copy.empty : ''}</p>
      {result && result.totalPages > 1 && <div className="flex gap-2 text-sm">
        <button type="button" disabled={page === 1} onMouseDown={(event) => event.preventDefault()} onClick={() => setPage(page - 1)}>{copy.previous}</button>
        <button type="button" disabled={page >= result.totalPages} onMouseDown={(event) => event.preventDefault()} onClick={() => setPage(page + 1)}>{copy.next}</button>
      </div>}
    </div>}
  </div>;
}
