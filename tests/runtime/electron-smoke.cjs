const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createServer } = require('node:net');
const { setTimeout: delay } = require('node:timers/promises');
const Database = require('better-sqlite3');
const { _electron: electron } = require('playwright-core');

const project = path.resolve(__dirname, '../..');
const mode = process.argv[2] ?? 'production';
const args = process.argv.slice(3);
const username = 'smoke-admin';
const password = ' smoke test password ';
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

async function startVite() {
  const devOrigin = await new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      env.ACCOUNTING_DEV_PORT = String(port);
      server.close((error) => error ? reject(error) : resolve('http://127.0.0.1:' + port));
    });
  });
  const port = new URL(devOrigin).port;
  const child = spawn(process.execPath, [
    path.join(project, 'node_modules/vite/bin/vite.js'),
    '--host', '127.0.0.1', '--port', port, '--strictPort', '--bypass-lock',
  ], {
    cwd: project, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { output += chunk; });
  try {
    const deadline = Date.now() + 45000;
    while (Date.now() < deadline && child.exitCode === null) {
      const cleanOutput = output.replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, '');
      if (/Local:/i.test(cleanOutput)) {
        return child;
      }
      await delay(200);
    }
    throw new Error('Vite did not start: ' + output);
  } catch (error) {
    child.kill();
    throw error;
  }
}

async function useWindow(profile, test) {
  const packaged = mode === 'packaged';
  const executablePath = packaged ? path.resolve(args[0]) : require('electron');
  const electronApp = await electron.launch({
    executablePath,
    cwd: packaged ? profile : project,
    args: [
      ...(!packaged ? [project] : []),
      '--user-data-dir=' + profile,
      ...(mode === 'development' ? ['--dev'] : []),
    ],
    env,
    timeout: 30000,
  });
  const issues = [];
  try {
    const page = await electronApp.firstWindow({ timeout: 15000 });
    page.on('pageerror', (error) => issues.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') issues.push(message.text());
    });
    const details = await electronApp.evaluate(async ({ app, BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      if (!window.isVisible()) await new Promise((resolve) => window.once('show', resolve));
      const { contextIsolation, nodeIntegration, sandbox, webSecurity } = window.webContents.getLastWebPreferences();
      return {
        profile: app.getPath('userData'), packaged: app.isPackaged,
        contextIsolation, nodeIntegration, sandbox, webSecurity,
        electron: process.versions.electron, node: process.versions.node, abi: process.versions.modules,
      };
    });
    assert.equal(details.profile, profile);
    assert.equal(details.packaged, packaged);
    assert.equal(details.contextIsolation, true);
    assert.equal(details.nodeIntegration, false);
    assert.equal(details.sandbox, true);
    assert.equal(details.webSecurity, true);
    assert.equal(details.electron, require('../../package.json').devDependencies.electron);
    console.log(mode, details);
    await page.waitForURL((url) => url.protocol === (mode === 'development' ? 'http:' : 'file:'), {
      waitUntil: 'domcontentloaded',
      timeout: 15000,
    });
    await page.getByRole('heading').first().waitFor({ timeout: 15000 });
    assert.equal(await page.evaluate(() => window.electronAPI?.isAvailable()), true);
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
    assert.equal(await page.evaluate(() => typeof window.process), 'undefined');
    assert.equal(await page.evaluate(() => window.open('https://example.invalid') === null), true);
    await assert.rejects(invoke(page, 'unlisted:channel'), /IPC channel is not allowed/);
    const secondWindowResponse = await electronApp.evaluate(async ({ app, BrowserWindow }) => {
      const original = BrowserWindow.getAllWindows()[0];
      const second = new BrowserWindow({
        show: false,
        webPreferences: {
          preload: app.getAppPath() + '/dist/electron/preload/preload.js',
          sandbox: true, contextIsolation: true, nodeIntegration: false,
        },
      });
      try {
        await second.loadURL(original.webContents.getURL());
        return await second.webContents.executeJavaScript(`
          Promise.resolve().then(() => window.electronAPI.invoke('auth:status'))
            .catch(error => ({ error: String(error) }))
        `);
      } finally {
        second.destroy();
      }
    });
    assert.equal(secondWindowResponse.errorCode, 'FORBIDDEN', JSON.stringify(secondWindowResponse));
    await test(page);
    assert.deepEqual(issues, []);
  } finally {
    await electronApp.close();
  }
}

function invoke(page, channel, payload) {
  return page.evaluate(({ channel, payload }) => window.electronAPI.invoke(channel, payload), { channel, payload });
}

async function firstRun(page) {
  await page.getByRole('heading', { name: 'First-run setup' }).waitFor();
  assert.equal(await page.locator('html').getAttribute('dir'), 'ltr');
  assert.equal((await invoke(page, 'users:list', {})).errorCode, 'UNAUTHORIZED');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel(/Password/).fill(password);
  await page.getByLabel('Company name (English)').fill('Smoke Company');
  await page.getByLabel('Company name (Arabic)').fill('Smoke Arabic Company');
  await page.getByRole('button', { name: 'Create administrator' }).click();
  await page.getByRole('heading', { name: 'Financial overview' }).waitFor();
  assert.equal((await invoke(page, 'auth:status')).data.configured, true);
  const health = await invoke(page, 'db:integrity');
  assert.deepEqual(health.data, {
    ok: true, details: 'integrity_check=ok; foreign_keys=1; violations=0; journal_mode=wal; busy_timeout=5000',
  });
  assert.equal((await invoke(page, 'app:theme', { theme: 'invalid' })).errorCode, 'VALIDATION_ERROR');
  await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  assert.equal(await page.getByRole('button', { name: 'Toggle sidebar' }).getAttribute('aria-expanded'), 'false');
  await page.getByRole('link', { name: 'Preferences' }).click();
  await page.getByRole('heading', { name: 'Preferences' }).waitFor();
  await page.getByLabel('Theme').selectOption('dark');
  await page.getByRole('status').waitFor();
  await page.getByLabel('Language').selectOption('ar');
  await page.waitForFunction(() => document.documentElement.dir === 'rtl' && document.documentElement.lang === 'ar');
  assert.match(await page.locator('html').getAttribute('class'), /dark/);
  await page.getByLabel('اللغة').selectOption('en');
  await page.waitForFunction(() => document.documentElement.dir === 'ltr');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Sign in' }).waitFor();
  assert.equal((await invoke(page, 'auth:me')).errorCode, 'UNAUTHORIZED');

  await page.evaluate(() => { location.hash = '/preferences'; });
  await page.waitForFunction(() => location.hash === '#/login');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill('incorrect');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('alert').getByText('Invalid username or password.').waitFor();
}


async function verifyAccountingWorkflow(page) {
  const navigate = async (route, heading) => {
    await page.evaluate((value) => { location.hash = value; }, route);
    await page.getByRole('heading', { name: heading }).waitFor();
  };
  await navigate('/accounts', 'Chart of Accounts');
  await page.getByRole('button', { name: 'Initialize account template' }).click();
  await page.getByText('1110', { exact: false }).first().waitFor();
  const roles = await invoke(page, 'roles:list');
  const accountant = roles.data.find((role) => role.name === 'Accountant');
  assert.ok(accountant);
  assert.equal((await invoke(page, 'users:create', { username: 'smoke-accountant', password, roleIds: [accountant.id] })).ok, true);

  await navigate('/periods', 'Fiscal Years and Periods');
  await page.getByLabel('Year name').fill('Desktop FY 2024');
  await page.getByLabel('Start date').fill('2024-01-01');
  await page.getByLabel('End date').fill('2024-12-31');
  await page.getByRole('button', { name: 'Create fiscal year' }).click();
  await page.locator('select').filter({ has: page.getByRole('option', { name: 'Desktop FY 2024' }) }).waitFor();
  await page.getByRole('button', { name: 'Generate monthly periods' }).click();
  const january = page.getByRole('row').filter({ hasText: '2024-01-01' });
  const february = page.getByRole('row').filter({ hasText: '2024-02-01' });
  await january.waitFor();

  await navigate('/journals', 'Journal Entries');
  await page.getByRole('button', { name: 'New journal entry' }).click();
  await page.getByLabel('Entry date').fill('2024-01-30');
  await page.getByLabel('Accounting date').fill('2024-01-31');
  const draftForm = page.locator('form').filter({ has: page.getByRole('button', { name: 'Save draft' }) });
  await draftForm.locator('tbody select').nth(0).selectOption({ label: '1110 Cash' });
  await draftForm.locator('tbody select').nth(1).selectOption({ label: '3100 Capital' });
  await draftForm.locator('tbody input[inputmode=decimal]').nth(0).fill('100.50');
  await draftForm.locator('tbody input[inputmode=decimal]').nth(3).fill('100.00');
  await draftForm.getByText('Difference: 0.50', { exact: true }).waitFor();
  await draftForm.getByRole('button', { name: 'Save draft' }).click();
  const draft = page.getByRole('row').filter({ hasText: 'DRAFT-' });
  await draft.waitFor();
  page.on('dialog', (dialog) => dialog.accept());
  await draft.getByRole('button', { name: 'Post', exact: true }).click();
  await page.getByRole('alert').getByText(/not balanced/i).waitFor();
  await draft.getByRole('button', { name: 'Edit', exact: true }).click();
  await draftForm.locator('tbody input[inputmode=decimal]').nth(3).fill('100.50');
  await draftForm.getByRole('button', { name: 'Save draft' }).click();
  await draftForm.waitFor({ state: 'hidden' });
  await draft.getByRole('button', { name: 'Post', exact: true }).click();
  const posted = page.getByRole('row').filter({ hasText: '2024-01-30' });
  await posted.getByText('posted', { exact: true }).waitFor();
  assert.equal(await posted.getByRole('button', { name: 'Edit', exact: true }).count(), 0);
  await posted.getByRole('button', { name: 'Details' }).click();
  await page.getByRole('heading', { name: /Details: JV-/ }).waitFor();
  const original = (await invoke(page, 'journal-entries:list', { status: 'posted' })).data.data[0];

  await posted.getByRole('button', { name: 'Reverse', exact: true }).click();
  const reverseForm = page.locator('form').filter({ has: page.getByLabel('Reason') });
  await reverseForm.getByLabel('Accounting date').fill('2024-02-29');
  await reverseForm.getByLabel('Reason').fill('Desktop reversal verification');
  await reverseForm.getByRole('button', { name: 'Reverse', exact: true }).click();
  await page.getByRole('row').filter({ hasText: '2024-02-29' }).getByText('posted', { exact: true }).waitFor();
  const reversal = (await invoke(page, 'journal-entries:list', { status: 'posted' })).data.data.find((entry) => entry.reversalOfId === original.id);
  assert.ok(reversal);
  assert.equal((await invoke(page, 'journal-entries:get', { id: original.id })).data.totalDebit, 10050);

  await navigate('/periods', 'Fiscal Years and Periods');
  await february.getByRole('button', { name: 'Lock', exact: true }).click();
  const lockForm = page.locator('form').filter({ has: page.getByLabel('Reason') });
  await lockForm.getByLabel('Reason').fill('Desktop period lock');
  await lockForm.getByRole('button', { name: 'Lock', exact: true }).click();
  await february.getByText('locked', { exact: true }).waitFor();
  const rejected = await invoke(page, 'journal-entries:reverse', { id: reversal.id, effectiveDate: '2024-02-29', reason: 'Posting into locked month' });
  assert.equal(rejected.errorCode, 'PERIOD_LOCKED');

  await navigate('/integrity', 'Accounting Integrity');
  await page.getByRole('button', { name: 'Run integrity check' }).click();
  assert.deepEqual((await invoke(page, 'accounting:integrity-check')).data, []);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByLabel('Username').fill('smoke-accountant');
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Financial overview' }).waitFor();
  await navigate('/journals', 'Journal Entries');
  await page.getByRole('row').filter({ hasText: '2024-01-30' }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Reverse', exact: true }).count(), 0);
  assert.equal((await invoke(page, 'journal-entries:post', { id: original.id })).errorCode, 'FORBIDDEN');
  console.log(mode, 'PASS accounting flow through Renderer, Preload, Main and SQLite');
}

async function reopened(page) {
  await page.getByRole('button', { name: 'Sign in' }).waitFor();
  assert.match(await page.locator('html').getAttribute('class'), /dark/);
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Financial overview' }).waitFor();
  const response = await invoke(page, 'auth:me');
  assert.equal(response.data.user.username, username);
  assert.ok(response.data.permissions.includes('users.manage'));
  assert.doesNotMatch(JSON.stringify(response), /password|salt|token/);
}

function verifyFile(profile, hasLedger = false) {
  const filename = path.join(profile, 'db', 'accounting.sqlite');
  const db = new Database(filename, { readonly: true, fileMustExist: true });
  try {
    assert.equal(db.prepare('SELECT name_en FROM companies').pluck().get(), 'Smoke Company');
    assert.equal(db.prepare('SELECT COUNT(*) FROM users').pluck().get(), hasLedger ? 2 : 1);
    assert.equal(db.prepare('SELECT COUNT(*) FROM roles').pluck().get(), 5);
    if (hasLedger) {
      assert.equal(db.prepare("SELECT COUNT(*) FROM journal_entries WHERE status = 'posted'").pluck().get(), 2);
      assert.equal(db.prepare("SELECT COUNT(*) FROM audit_logs WHERE action = 'journal_post'").pluck().get(), 2);
      assert.equal(db.prepare("SELECT COUNT(*) FROM audit_logs WHERE action = 'journal_reverse'").pluck().get(), 1);
      assert.equal(db.prepare("SELECT status FROM fiscal_periods WHERE start_date = '2024-02-01'").pluck().get(), 'locked');
    } else {
      assert.equal(db.prepare('SELECT COUNT(*) FROM audit_logs').pluck().get(), 1);
    }
    assert.equal(db.prepare('SELECT COUNT(*) FROM schema_migrations').pluck().get(), 4);
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    assert.deepEqual(db.pragma('foreign_key_check'), []);
  } finally {
    db.close();
  }
}

async function main() {
  assert.ok(['production', 'development', 'packaged'].includes(mode));
  assert.ok(mode !== 'packaged' || args[0], 'Supply the packaged executable path.');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'accounting-electron-'));
  let vite;
  try {
    if (mode === 'development') vite = await startVite();
    await useWindow(profile, firstRun);
    verifyFile(profile);
    await useWindow(profile, async (page) => {
      await reopened(page);
      await verifyAccountingWorkflow(page);
    });
    verifyFile(profile, true);
    await useWindow(profile, async (page) => {
      await reopened(page);
      const ledger = await invoke(page, 'journal-entries:list', { status: 'posted' });
      assert.equal(ledger.data.total, 2);
    });
    verifyFile(profile, true);
    console.log('PASS', mode, 'startup, first run, IPC, auth, preferences and restart');
  } finally {
    vite?.kill();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
