import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { BarChart3, Landmark, LogOut, PanelLeft, Settings } from 'lucide-react';
import { useDispatch, useSelector } from 'react-redux';
import { Navigate, NavLink, Outlet, Route, Routes } from 'react-router-dom';
import { IPC_CHANNELS as channels } from '@shared/contracts/channels';
import { setLocale, setPermissions, setTheme, setUser, type RootState } from '../store/store';
import { messages } from './messages';
import { invoke, RequestError } from './ipc';
import { AccountsPage, IntegrityPage, JournalsPage } from '../features/accounting/AccountingPages';
import { FiscalPeriodsPage } from '../features/accounting/FiscalPeriodsPage';

function Feedback({ error, status }: { error?: string; status?: string }) {
  return <>
    {error && <p role="alert" className="my-3 rounded-lg bg-red-100 p-3 text-sm text-red-900">{error}</p>}
    {status && <p role="status" className="my-3 rounded-lg bg-sky-100 p-3 text-sm text-sky-900">{status}</p>}
  </>;
}

function Centered({ children }: { children: ReactNode }) {
  return <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 dark:bg-slate-950 dark:text-white">
    {children}
  </main>;
}

export default function App() {
  const dispatch = useDispatch();
  const { theme, locale, user, permissions } = useSelector((state: RootState) => state.app);
  const copy = messages[locale];
  const [startup, setStartup] = useState<'loading' | 'error' | 'setup' | 'ready'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [locked, setLocked] = useState(false);
  const passwordInput = useRef<HTMLInputElement>(null);
  const content = useRef<HTMLElement>(null);

  useEffect(() => {
    if (locked) passwordInput.current?.focus();
  }, [locked]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
  }, [theme, locale]);

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const [{ configured }, preferences] = await Promise.all([
          invoke(channels.AUTH_STATUS), invoke(channels.APP_PREFERENCES),
        ]);
        if (configured) {
          try {
            const session = await invoke(channels.AUTH_ME);
            if (active) {
              dispatch(setUser(session.user));
              dispatch(setPermissions(session.permissions));
            }
          } catch (error) {
            if (!(error instanceof RequestError) || error.code !== 'UNAUTHORIZED') throw error;
          }
        }
        if (!active) return;
        dispatch(setLocale(preferences.locale));
        dispatch(setTheme(preferences.theme));
        setStartup(configured ? 'ready' : 'setup');
      } catch {
        if (active) setStartup('error');
      }
    }
    void initialize();
    return () => { active = false; };
  }, [attempt, dispatch]);

  useEffect(() => {
    if (!user || locked) return;
    let active = true;
    async function checkSession() {
      try {
        const session = await invoke(channels.AUTH_ME);
        if (active) dispatch(setPermissions(session.permissions));
      } catch (error) {
        if (active && error instanceof RequestError && error.code === 'UNAUTHORIZED') {
          setLocked(true);
        }
      }
    }
    const timer = window.setInterval(() => void checkSession(), 5000);
    const checkOnFocus = () => void checkSession();
    window.addEventListener('focus', checkOnFocus);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', checkOnFocus);
    };
  }, [dispatch, locked, user]);

  async function run(action: () => Promise<void>, authentication = false) {
    if (busy) return;
    setError(undefined);
    setSaved(false);
    setBusy(true);
    try {
      await action();
    } catch (error) {
      const code = error instanceof RequestError ? error.code : undefined;
      if (code === 'UNAUTHORIZED' && !authentication) setLocked(true);
      setError(code === 'UNAUTHORIZED' && authentication ? copy.authError :
        code === 'VALIDATION_ERROR' ? copy.validationError : copy.appError);
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? '');
    const credentials = { username: locked && user ? user.username : field('username'), password: field('password') };
    void run(async () => {
      const result = startup === 'setup'
        ? await invoke(channels.AUTH_SETUP, {
          ...credentials, fullName: field('fullName').trim() || undefined,
          companyNameAr: field('companyNameAr'), companyNameEn: field('companyNameEn'),
        })
        : await invoke(channels.AUTH_LOGIN, credentials);
      const session = await invoke(channels.AUTH_ME);
      dispatch(setPermissions(session.permissions));
      dispatch(setUser(result.user));
      setLocked(false);
      setStartup('ready');
    }, true);
  }

  if (startup === 'loading') return <Centered><p role="status">{copy.loading}</p></Centered>;
  if (startup === 'error') return <Centered><div>
    <Feedback error={copy.appError} />
    <button type="button" className="rounded-lg bg-sky-700 px-4 py-2 text-white" onClick={() => {
      setStartup('loading');
      setAttempt((value) => value + 1);
    }}>{copy.retry}</button>
  </div></Centered>;

  const isSetup = startup === 'setup';
  const signIn = <Centered>
    <form key={startup} onSubmit={submit} className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 shadow-xl dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-2xl font-semibold">{isSetup ? copy.setup : copy.app}</h1>
      <p id="sign-in-context" className="mt-2 text-sm text-slate-600 dark:text-slate-300">
        {locked ? copy.sessionLocked : isSetup ? copy.setupHelp : copy.signInHelp}
      </p>
      <fieldset disabled={busy} className="mt-6 grid gap-4">
        <label className="field">{copy.username}{locked && user
          ? <input name="username" autoComplete="username" value={user.username} readOnly />
          : <input name="username" autoComplete="username" maxLength={128} required />}</label>
        <label className="field">{isSetup ? copy.newPassword : copy.password}
          <input ref={passwordInput} name="password" type="password" aria-describedby={locked ? 'sign-in-context' : undefined}
            autoComplete={isSetup ? 'new-password' : 'current-password'} minLength={isSetup ? 8 : 1} maxLength={1024} required />
        </label>
        {isSetup && <>
          <label className="field">{copy.fullName}<input name="fullName" autoComplete="name" /></label>
          <label className="field">{copy.companyEn}<input name="companyNameEn" dir="ltr" required /></label>
          <label className="field">{copy.companyAr}<input name="companyNameAr" dir="rtl" required /></label>
        </>}
        <button className="rounded-lg bg-sky-700 px-4 py-3 font-medium text-white disabled:opacity-60" type="submit">
          {busy ? copy.working : isSetup ? copy.create : copy.signIn}
        </button>
      </fieldset>
      {locked && <button className="mt-4 underline" type="button" disabled={busy} onClick={() => void run(async () => {
        await invoke(channels.AUTH_LOGOUT);
        dispatch(setUser(null));
        setLocked(false);
      })}>{copy.signOut}</button>}
      <Feedback error={error} />
    </form>
  </Centered>;

  const navItems = [
    { path: '/', label: copy.dashboard, icon: BarChart3, permission: undefined },
    ...(permissions.includes('accounts.view') ? [{ path: '/accounts', label: copy.accounts, icon: Landmark, permission: 'accounts.view' }] : []),
    ...(permissions.includes('fiscal_years.view') ? [{ path: '/periods', label: copy.periods, icon: Settings, permission: 'fiscal_years.view' }] : []),
    ...(permissions.includes('journal_entries.view') ? [{ path: '/journals', label: copy.journals, icon: BarChart3, permission: 'journal_entries.view' }] : []),
    ...(permissions.includes('accounting.integrity.view') ? [{ path: '/integrity', label: copy.integrity, icon: Settings, permission: 'accounting.integrity.view' }] : []),
    { path: '/preferences', label: copy.preferences, icon: Settings, permission: undefined },
  ];

  return <>
    {locked && signIn}
    <div hidden={locked}>
    <Routes>
    <Route path="/login" element={user ? <Navigate to="/" replace /> : signIn} />
    <Route element={user ? (
      <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <button type="button" className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded focus:bg-white focus:p-3 focus:text-slate-900"
          onClick={() => content.current?.focus()}>{copy.skipContent}</button>
        <aside className={`${collapsed ? 'w-20' : 'w-48 xl:w-64'} flex shrink-0 flex-col border-e bg-white dark:border-slate-800 dark:bg-slate-900`}>
          <div className="flex h-16 items-center gap-3 border-b px-5 dark:border-slate-800">
            <Landmark size={22} className="shrink-0 text-sky-600" />
            {!collapsed && <span className="font-semibold">{copy.app}</span>}
          </div>
          <nav id="application-navigation" aria-label={copy.navigation} className="flex-1 space-y-1 p-3">
            {navItems.map(({ path, label, icon: Icon }) => (
              <NavLink key={path} to={path} end aria-label={label}
                onClick={(event) => {
                  if (window.location.hash !== '#' + path &&
                    !window.dispatchEvent(new Event('accounting-workspace-leave', { cancelable: true }))) event.preventDefault();
                }} className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2 text-sm ${isActive ? 'bg-sky-100 text-sky-900' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}>
                <Icon size={18} aria-hidden="true" className="shrink-0" />{!collapsed && <span>{label}</span>}
              </NavLink>
            ))}
          </nav>
          <button type="button" aria-label={copy.expand} aria-controls="application-navigation" aria-expanded={!collapsed} onClick={() => setCollapsed((value) => !value)}
            className="m-3 flex justify-center rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800">
            <PanelLeft size={18} />
          </button>
        </aside>
        <div className="min-w-0 flex-1">
          <header className="flex h-16 items-center justify-end gap-4 border-b bg-white px-6 dark:border-slate-800 dark:bg-slate-900">
            <span className="text-sm">{user.fullName || user.username}</span>
            <button type="button" aria-label={copy.signOut} disabled={busy} onClick={() => void run(async () => {
              if (!window.dispatchEvent(new Event('accounting-workspace-leave', { cancelable: true }))) return;
              await invoke(channels.AUTH_LOGOUT);
              dispatch(setUser(null));
              dispatch(setPermissions([]));
            })} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800"><LogOut size={18} /></button>
          </header>
          <main ref={content} tabIndex={-1} className="p-4 xl:p-6">
            <Feedback error={error} status={saved ? copy.saved : undefined} />
            <Outlet />
          </main>
        </div>
      </div>
    ) : <Navigate to="/login" replace />}>
    <Route index element={<>
      <h1 className="text-xl font-semibold">{copy.overview}</h1>
      {user && <p className="mt-2 text-sm">{copy.welcome} {user.fullName || user.username}.</p>}
    </>} />
    <Route path="preferences" element={<>
      <h1 className="text-xl font-semibold">{copy.preferences}</h1>
      <fieldset disabled={busy} className="mt-4 flex gap-4">
        <label className="grid gap-2">{copy.language}
          <select value={locale} className="rounded border bg-transparent p-2" onChange={(event) => {
            const locale = event.currentTarget.value === 'ar' ? 'ar' : 'en';
            void run(async () => {
              await invoke(channels.APP_LOCALE, { locale });
              dispatch(setLocale(locale));
              setSaved(true);
            });
          }}><option value="en">English</option><option value="ar">العربية</option></select>
        </label>
        <label className="grid gap-2">{copy.theme}
          <select value={theme} className="rounded border bg-transparent p-2" onChange={(event) => {
            const theme = event.currentTarget.value === 'dark' ? 'dark' : 'light';
            void run(async () => {
              await invoke(channels.APP_THEME, { theme });
              dispatch(setTheme(theme));
              setSaved(true);
            });
          }}><option value="light">{copy.light}</option><option value="dark">{copy.dark}</option></select>
        </label>
      </fieldset>
    </>} />
    <Route path="accounts" element={permissions.includes('accounts.view') ? <AccountsPage locale={locale} /> : <Navigate to="/" replace />} />
    <Route path="periods" element={permissions.includes('fiscal_years.view') ? <FiscalPeriodsPage locale={locale} /> : <Navigate to="/" replace />} />
    <Route path="journals" element={permissions.includes('journal_entries.view') ? <JournalsPage locale={locale} /> : <Navigate to="/" replace />} />
    <Route path="integrity" element={permissions.includes('accounting.integrity.view') ? <IntegrityPage locale={locale} /> : <Navigate to="/" replace />} />
    <Route path="*" element={<Navigate to="/" replace />} />
    </Route>
    </Routes>
    </div>
  </>;
}
