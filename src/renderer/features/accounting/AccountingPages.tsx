import { useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import type { AuditLog } from '@shared/types';
import type { IntegrityResult, SettingItem } from '@shared/contracts/types';
import type { RootState } from '../../store/store';
import { invoke, RequestError, accountingChannels as channels } from '../../app/ipc';
import { errorMessage, labels, type PageProps } from './accountingPresentation';
import { auditActionLabel, integrityLabels } from './accountingLocale';
export { AccountsPage } from './AccountsPage';
export { JournalsPage } from './JournalsPage';

export function IntegrityPage({ locale }: PageProps) {
  const copy = labels[locale];
  const ar = locale === 'ar';
  const permissions = useSelector((state: RootState) => state.app.permissions);
  const [results, setResults] = useState<IntegrityResult[] | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [settings, setSettings] = useState<SettingItem[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [scanStatus, setScanStatus] = useState<'idle' | 'running' | 'cancelled'>('idle');
  const [severity, setSeverity] = useState<IntegrityResult['severity'] | ''>('');
  const scan = useRef<{ pending: boolean }>({ pending: false });

  useEffect(() => {
    const active = scan.current;
    return () => {
      if (active.pending) void invoke(channels.ACCOUNTING_INTEGRITY_CANCEL).catch(() => undefined);
    };
  }, []);

  async function run() {
    if (scan.current.pending) return;
    scan.current.pending = true;
    setResults(null);
    setError('');
    setScanStatus('running');
    try {
      setResults(await invoke(channels.ACCOUNTING_INTEGRITY_CHECK));
      setScanStatus('idle');
    } catch (runError) {
      if (runError instanceof RequestError && runError.code === 'SCAN_CANCELLED') setScanStatus('cancelled');
      else {
        setScanStatus('idle');
        setError(errorMessage(runError, locale));
      }
    } finally {
      scan.current.pending = false;
    }
  }

  async function cancel() {
    try {
      await invoke(channels.ACCOUNTING_INTEGRITY_CANCEL);
    } catch (cancelError) {
      setError(errorMessage(cancelError, locale));
    }
  }

  const severityLabel = (value: IntegrityResult['severity']) => value === 'error'
    ? (ar ? 'خطأ' : 'Error') : (ar ? 'تحذير' : 'Warning');

  useEffect(() => {
    if (!permissions.includes('audit_logs.view')) return;
    let active = true;
    void invoke(channels.AUDIT_LOGS_LIST, { pageSize: 50 }).then((response) => {
      if (active) setAuditLogs(response.data);
    }).catch((loadError) => { if (active) setError(errorMessage(loadError, locale)); });
    return () => { active = false; };
  }, [permissions, locale]);

  useEffect(() => {
    if (!permissions.includes('accounting.settings.manage')) return;
    let active = true;
    void invoke(channels.ACCOUNTING_SETTINGS_LIST).then((response) => {
      if (active) setSettings(response);
    }).catch((loadError) => { if (active) setError(errorMessage(loadError, locale)); });
    return () => { active = false; };
  }, [permissions, locale]);

  async function updateSetting(key: string, value: string) {
    setBusy(true);
    try {
      const updated = await invoke(channels.ACCOUNTING_SETTINGS_SET, { key, value });
      setSettings((current) => current.map((setting) => setting.key === key ? updated : setting));
    } catch (updateError) {
      setError(errorMessage(updateError, locale));
    } finally {
      setBusy(false);
    }
  }

  return <section>
    <h1 className="text-xl font-semibold">{copy.integrity}</h1>
    <button className="my-4 rounded bg-sky-700 px-3 py-2 text-white" disabled={scanStatus === 'running'} onClick={() => void run()}>{copy.runCheck}</button>
    {scanStatus === 'running' && <>
      <button className="m-2 rounded border px-3 py-2" onClick={() => void cancel()}>{copy.cancel}</button>
      <p role="status">{ar ? 'جارٍ فحص سلامة الحسابات…' : 'Scanning accounting records…'}</p>
    </>}
    {scanStatus === 'cancelled' && <p role="status">{ar ? 'أُلغي الفحص.' : 'Scan cancelled.'}</p>}
    {busy && <p role="status">{copy.loading}</p>}
    {error && <p role="alert" className="rounded bg-red-100 p-3 text-red-900">{error}</p>}
    {results && (results.length === 0 ? <p role="status">{copy.noIssues}</p> : <>
      <p role="status">{ar ? 'نتائج الفحص' : 'Scan findings'} <bdi>{results.length}</bdi></p>
      <label className="my-3 inline-flex items-center gap-2">{copy.severity}
        <select className="field-input" value={severity} onChange={(event) => setSeverity(event.target.value as typeof severity)}>
          <option value="">{ar ? 'الكل' : 'All'}</option>
          <option value="error">{severityLabel('error')}</option><option value="warning">{severityLabel('warning')}</option>
        </select>
      </label>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={copy.integrity}><table className="w-full text-sm">
        <thead><tr><th scope="col">{copy.severity}</th><th scope="col">{copy.entity}</th><th scope="col">{copy.description}</th><th scope="col">{copy.remediation}</th></tr></thead>
        <tbody>{results.filter((result) => !severity || result.severity === severity).map((result) => {
          const display = integrityLabels(result, locale);
          return <tr key={`${result.check}-${result.entityType}-${result.affectedEntity}`}>
            <td>{severityLabel(result.severity)}</td>
            <td>{display.entity} / <bdi>{result.affectedEntity}</bdi></td>
            <td>{display.description}<details><summary>{ar ? 'التفاصيل' : 'Details'}</summary>
              <bdi>{result.check}</bdi>
              {result.details && <dl>{Object.entries(result.details).map(([key, value]) =>
                <div key={key}><dt>{key}</dt><dd><bdi>{value}</bdi></dd></div>)}</dl>}
            </details></td>
            <td>{display.remediation}</td>
          </tr>;
        })}</tbody>
      </table></div>
    </>)}
    {permissions.includes('audit_logs.view') && auditLogs.length > 0 && <div className="mt-8">
      <h2 className="text-lg font-semibold">{copy.audit}</h2>
      <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label={copy.audit}><table className="w-full text-sm">
        <thead><tr><th scope="col">{copy.timestamp}</th><th scope="col">{copy.action}</th><th scope="col">{copy.entity}</th><th scope="col">{copy.result}</th></tr></thead>
        <tbody>{auditLogs.map((log) => <tr key={log.id}><td><bdi>{log.timestamp}</bdi></td><td>{auditActionLabel(log.action, locale)}</td>
          <td><bdi>{log.entityId ?? '—'}</bdi></td><td>{ar ? log.result === 'success' ? 'نجاح' : 'فشل' : log.result}</td></tr>)}</tbody>
      </table></div>
    </div>}
    {permissions.includes('accounting.settings.manage') && settings.length > 0 && <div className="mt-8">
      <h2 className="text-lg font-semibold">{copy.settings}</h2>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {settings.map((setting) => <label key={setting.key} className="rounded border p-3">
          {setting.key === 'journal.approval_required' ? copy.approval : setting.key === 'journal.segregation_of_duties' ? copy.segregation :
            setting.key === 'journal.number_format' ? (ar ? 'صيغة رقم القيد' : 'Journal number format') :
              setting.key === 'accounting.base_currency' ? (ar ? 'العملة الأساسية' : 'Base currency') : copy.settings}
          {setting.type === 'boolean'
            ? <select className="field-input" value={setting.value} onChange={(event) => void updateSetting(setting.key, event.currentTarget.value)}>
              <option value="true">{ar ? 'نعم' : 'Yes'}</option><option value="false">{ar ? 'لا' : 'No'}</option>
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
