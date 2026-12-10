import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { BarChart3, Building2, ChevronLeft, ChevronRight, Landmark, LogOut, Moon, Sun } from 'lucide-react';
import { useDispatch, useSelector } from 'react-redux';
import { setTheme } from '../store/store';
import type { RootState } from '../store/store';

interface StandardResponse<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

interface LoginUser {
  id: string;
  username: string;
  fullName?: string;
  status: 'active' | 'inactive';
  roleIds: string[];
}

interface LoginResult {
  user: LoginUser;
  token: string;
}

const navItems = [
  { label: 'Dashboard', icon: BarChart3 },
  { label: 'Accounting', icon: Landmark },
  { label: 'Customers', icon: Building2 },
];

export default function App() {
  const dispatch = useDispatch();
  const theme = useSelector((state: RootState) => state.app.theme);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [user, setUser] = useState<LoginUser | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [error, setError] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    window.electronAPI
      .invoke<StandardResponse<{ configured: boolean }>>('auth:status')
      .then((response) => setConfigured(response.data?.configured ?? false))
      .catch(() => setConfigured(false));
  }, []);

  async function submitLogin(event: FormEvent) {
    event.preventDefault();
    setError('');
    const response = await window.electronAPI.invoke<StandardResponse<LoginResult>>('auth:login', {
      username,
      password,
    });
    if (!response.ok || !response.data) {
      setError(response.error ?? 'Login failed');
      return;
    }
    setUser(response.data.user);
  }

  async function submitSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const form = new FormData(event.currentTarget);
    const response = await window.electronAPI.invoke<StandardResponse<LoginResult>>('auth:setup', {
      username: String(form.get('username') ?? ''),
      password: String(form.get('password') ?? ''),
      fullName: String(form.get('fullName') ?? '') || undefined,
      companyNameAr: String(form.get('companyNameAr') ?? ''),
      companyNameEn: String(form.get('companyNameEn') ?? ''),
    });
    if (!response.ok || !response.data) {
      setError(response.error ?? 'Setup failed');
      return;
    }
    setUser(response.data.user);
    setConfigured(true);
  }

  if (configured === null) {
    return <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">Loading...</div>;
  }

  if (!configured) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 dark:bg-slate-950">
        <form onSubmit={submitSetup} className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 shadow-xl dark:border-slate-800 dark:bg-slate-900">
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">First-run setup</h1>
          <p className="mt-2 text-sm text-slate-500">Create the first administrator and company profile.</p>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <label className="field sm:col-span-2">Username<input name="username" required /></label>
            <label className="field sm:col-span-2">Password (8+ characters)<input name="password" type="password" minLength={8} required /></label>
            <label className="field sm:col-span-2">Full name<input name="fullName" /></label>
            <label className="field">Company name (English)<input name="companyNameEn" required /></label>
            <label className="field">Company name (Arabic)<input name="companyNameAr" dir="rtl" required /></label>
          </div>
          {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          <button className="mt-6 w-full rounded-lg bg-sky-600 px-4 py-3 font-medium text-white hover:bg-sky-700" type="submit">Create administrator</button>
        </form>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 dark:bg-slate-950">
        <form onSubmit={submitLogin} className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-8 shadow-xl dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-6 flex items-center gap-3">
            <div className="rounded-lg bg-sky-600 p-2 text-white"><Landmark size={24} /></div>
            <div><h1 className="font-semibold text-slate-900 dark:text-white">Financial Accounting</h1><p className="text-sm text-slate-500">Sign in to continue</p></div>
          </div>
          <label className="field">Username<input value={username} onChange={(event) => setUsername(event.target.value)} required /></label>
          <label className="field mt-4">Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
          {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          <button className="mt-6 w-full rounded-lg bg-sky-600 px-4 py-3 font-medium text-white hover:bg-sky-700" type="submit">Sign in</button>
        </form>
      </main>
    );
  }

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <aside className={`${collapsed ? 'w-20' : 'w-64'} flex flex-col border-r border-slate-200 bg-white transition-all dark:border-slate-800 dark:bg-slate-900`}>
        <div className="flex h-16 items-center gap-3 border-b px-5 dark:border-slate-800">
          <div className="rounded-lg bg-sky-600 p-2 text-white"><Landmark size={20} /></div>
          {!collapsed && <span className="font-semibold">Accounting</span>}
        </div>
        <nav className="flex-1 space-y-1 p-3">
          {navItems.map(({ label, icon: Icon }) => (
            <button key={label} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
              <Icon size={18} /><span className={collapsed ? 'hidden' : ''}>{label}</span>
            </button>
          ))}
        </nav>
        <button onClick={() => setCollapsed((value) => !value)} className="m-3 flex justify-center rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
          {collapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
        </button>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center justify-between border-b border-slate-200 bg-white px-6 dark:border-slate-800 dark:bg-slate-900">
          <div><p className="text-xs text-slate-500">Dashboard</p><h1 className="font-semibold">Financial overview</h1></div>
          <div className="flex items-center gap-2">
            <button aria-label="Toggle theme" onClick={() => dispatch(setTheme(theme === 'light' ? 'dark' : 'light'))} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800">
              {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
            </button>
            <span className="text-sm">{user.fullName || user.username}</span>
            <button aria-label="Sign out" onClick={async () => { await window.electronAPI.invoke('auth:logout'); setUser(null); }} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800"><LogOut size={18} /></button>
          </div>
        </header>
        <main className="p-6">
          <div className="grid gap-4 md:grid-cols-3">
            {['Chart of Accounts', 'Journal Entries', 'Financial Reports'].map((title) => (
              <section key={title} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <h2 className="font-medium">{title}</h2>
                <p className="mt-2 text-sm text-slate-500">Foundation module ready for implementation.</p>
              </section>
            ))}
          </div>
        </main>
      </div>
    </div>
  );
}
