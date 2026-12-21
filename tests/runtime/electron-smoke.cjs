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
  const packaged = mode === 'packaged' || (mode === 'integrity-benchmark' && Boolean(args[0]));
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
  let page;
  try {
    page = await electronApp.firstWindow({ timeout: 15000 });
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
    await test(page, electronApp);
    assert.deepEqual(issues, []);
  } catch (error) {
    if (issues.length) console.error('Renderer errors:', issues);
    if (page && !page.isClosed()) {
      const body = await page.locator('body').innerText({ timeout: 1500 }).catch(() => '');
      console.error('Desktop page at failure:', page.url(), body.slice(0, 300));
      // Leave any dirty test editor before Playwright closes the isolated window.
      await page.evaluate(() => { location.hash = '#/'; }).catch(() => undefined);
      await page.locator('form input[name=entryDate]').waitFor({ state: 'detached', timeout: 1500 }).catch(() => undefined);
    }
    throw error;
  } finally {
    const process = electronApp.process();
    const dispose = setTimeout(() => process.kill(), 15000);
    try {
      await electronApp.close();
    } finally {
      clearTimeout(dispose);
    }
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


async function pickAccount(input, code) {
  await input.fill(code);
  const codeLabel = input.page().locator('bdi').filter({ hasText: new RegExp('^' + code + '$') });
  await input.page().getByRole('listbox').getByRole('option').filter({ has: codeLabel }).waitFor();
  await input.press('ArrowDown');
  await input.press('Enter');
}

function addChartFixture(profile) {
  const filename = path.join(profile, 'db', 'accounting.sqlite');
  const fixture = new Database(filename, { fileMustExist: true });
  try {
    const root = fixture.prepare("SELECT id FROM accounts WHERE code = '1100'").pluck().get();
    const insert = fixture.prepare(`
      INSERT INTO accounts (id, code, name_ar, name_en, parent_id, account_type, subtype,
        normal_balance, is_posting, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'assets', 'current_assets', 'debit', ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `);
    fixture.transaction(() => {
      for (let index = 0; index < 125; index++) {
        const code = 'UI-' + String(index).padStart(3, '0');
        insert.run(code, code, 'مجموعة ' + index, 'Desktop group ' + index, root, 0, 1);
        for (let child = 0; child < 7; child++) {
          const leaf = code + '-' + child;
          insert.run(leaf, leaf, 'أُصول ' + index + ' فرع ' + child, 'Desktop account ' + index + ' line ' + child, code, 1, Number(child !== 0));
        }
      }
    }).immediate();
  } finally {
    fixture.close();
  }
}

async function verifyChartWorkflow(page, profile) {
  addChartFixture(profile);
  const sample = await invoke(page, 'accounts:list', { pageSize: 100 });
  assert.equal(sample.data.total, 1034);
  const search = page.getByRole('textbox', { name: 'Search', exact: true });
  const dialog = page.getByRole('dialog');
  const create = page.getByRole('button', { name: 'Create account', exact: true });
  const fillAccount = async (code, english, arabic) => {
    await dialog.getByLabel('Code', { exact: true }).fill(code);
    await dialog.getByLabel('English name').fill(english);
    await dialog.getByLabel('Arabic name').fill(arabic);
  };
  const save = async () => {
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
  };
  await create.click();
  await fillAccount('ZZ-R2', 'Desktop R2 root', 'مجموعة الاختبار');
  await dialog.getByRole('checkbox', { name: 'Posting' }).uncheck();
  await save();
  await page.getByRole('region', { name: 'Details' }).getByRole('button', { name: 'Create child account' }).click();
  await fillAccount('ZZ-R2-SUB', 'Desktop R2 group', 'مجموعة فرعية');
  await dialog.getByRole('checkbox', { name: 'Posting' }).uncheck();
  await save();
  await page.getByRole('region', { name: 'Details' }).getByRole('button', { name: 'Create child account' }).click();
  await fillAccount('ZZ-R2-CASH', 'Desktop Lookup Cash', 'نقدية الاختبار');
  await dialog.getByLabel('Subtype').selectOption('cash');
  await dialog.getByLabel('Report group').selectOption('chart-assets');
  await save();
  await create.click();
  await fillAccount('ZZ-R2-CONTRA', 'Desktop accumulated depreciation', 'مجمع الإهلاك');
  await dialog.getByLabel('Subtype').selectOption('contra_assets');
  assert.equal(await dialog.getByLabel('Normal balance').inputValue(), 'credit');
  await save();

  await page.getByRole('button', { name: 'Expand ZZ-R2', exact: true }).click();
  await page.getByRole('button', { name: 'Expand ZZ-R2-SUB', exact: true }).click();
  await page.getByRole('button', { name: 'ZZ-R2-CASH Desktop Lookup Cash', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Collapse ZZ-R2', exact: true }).click();
  await page.getByRole('button', { name: 'ZZ-R2-CASH Desktop Lookup Cash', exact: true }).waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Expand 1000', exact: true }).click();
  await page.getByRole('button', { name: 'Expand 1100', exact: true }).click();
  const wideBranch = page.locator('li:has(> div > button[aria-label="Collapse 1100"]) > div').last();
  for (let branchPage = 2; branchPage <= 6; branchPage++) {
    await wideBranch.getByRole('button', { name: 'Next page' }).click();
    await wideBranch.getByText(new RegExp('^' + branchPage + ' / 6 · Matching accounts')).waitFor();
  }
  await wideBranch.getByRole('button', { name: 'Expand UI-124' }).click();
  await wideBranch.getByRole('button', { name: 'UI-124-6 Desktop account 124 line 6' }).waitFor();
  await page.getByRole('button', { name: 'Collapse 1000', exact: true }).click();
  await search.fill('اصول 124 فرع 6');
  await page.getByRole('button', { name: 'UI-124-6 Desktop account 124 line 6' }).waitFor();
  await page.getByText('Desktop group 124', { exact: true }).waitFor();
  await search.fill('Desktop R2 group');
  await page.getByRole('button', { name: 'ZZ-R2-SUB Desktop R2 group' }).waitFor();
  const summaries = await invoke(page, 'accounts:lookup', { context: 'parent-account', pageSize: 100 });
  assert.ok(!summaries.data.data.some((account) => account.id === 'UI-124'));
  await page.getByRole('button', { name: 'ZZ-R2-SUB Desktop R2 group' }).click();
  await page.getByRole('region', { name: 'Details' }).getByRole('button', { name: 'Edit', exact: true }).click();
  await dialog.getByLabel('English name').fill('Edited desktop group');
  const parent = dialog.getByRole('combobox', { name: 'Parent account' });
  const timings = [];
  for (const term of ['UI-124', 'Desktop group 123', 'مجموعة 122', 'UI-123', 'Desktop group 124', 'مجموعة 123',
    'UI-122', 'Desktop group 122', 'مجموعة 124']) {
    const start = performance.now();
    await parent.fill(term);
    await dialog.getByRole('listbox').getByRole('option').first().waitFor();
    timings.push(performance.now() - start);
  }
  await pickAccount(parent, 'UI-124');
  await save();
  const stats = timings.sort((a, b) => a - b);
  console.log('R2_ELECTRON_LOOKUP', JSON.stringify({ accounts: sample.data.total + 4, samples: stats.length,
    medianMs: Number(stats[Math.ceil(stats.length / 2) - 1].toFixed(2)), p95Ms: Number(stats[Math.ceil(stats.length * 0.95) - 1].toFixed(2)) }));

  const moved = (await invoke(page, 'accounts:list', { search: 'ZZ-R2-SUB' })).data.data[0];
  const leaf = (await invoke(page, 'accounts:list', { search: 'ZZ-R2-CASH' })).data.data[0];
  assert.equal(moved.parentId, 'UI-124');
  assert.equal(leaf.level, moved.level + 1);
  assert.equal((await invoke(page, 'accounts:update', { id: 'UI-124', patch: { parentId: moved.id } })).errorCode, 'ACCOUNTING_ERROR');
  assert.ok(!(await invoke(page, 'accounts:lookup', { context: 'manual-journal', pageSize: 100 })).data.data.some((account) => account.id === leaf.id));

  await search.fill('');
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await page.getByLabel('Page size').selectOption('10');
  await page.getByText(/1 \/ 104 · Matching accounts/).waitFor();
  await page.getByRole('button', { name: 'Next page' }).click();
  await page.getByText(/2 \/ 104 · Matching accounts/).waitFor();
  await page.getByLabel('Active status').selectOption('false');
  await page.getByText(/Matching accounts 125/).waitFor();
  await page.getByLabel('Active status').selectOption('');
  await search.fill('ZZ-R2-CONTRA');
  const contra = page.getByRole('row').filter({ hasText: 'ZZ-R2-CONTRA' });
  const accept = (prompt) => prompt.accept();
  page.on('dialog', accept);
  try {
    await contra.getByRole('button', { name: 'Deactivate' }).click();
    await contra.getByText('Inactive', { exact: true }).waitFor();
    await contra.getByRole('button', { name: 'Reactivate' }).click();
    await contra.getByText('Active', { exact: true }).waitFor();
    await contra.getByRole('button', { name: 'Delete' }).click();
    await contra.waitFor({ state: 'hidden' });
    await page.getByText('No accounts found.', { exact: true }).waitFor();
  } finally {
    page.off('dialog', accept);
  }

  await page.getByRole('link', { name: 'Preferences' }).click();
  await page.getByLabel('Theme').selectOption('dark');
  await page.getByLabel('Language').selectOption('ar');
  await page.waitForFunction(() => document.documentElement.dir === 'rtl' && document.documentElement.classList.contains('dark'));
  await page.getByRole('link', { name: 'شجرة الحسابات' }).click();
  await page.getByRole('textbox', { name: 'بحث', exact: true }).fill('ZZ-R2-CASH');
  await page.getByRole('button', { name: 'ZZ-R2-CASH نقدية الاختبار' }).waitFor();
  await page.getByRole('button', { name: 'إنشاء حساب', exact: true }).click();
  await pickAccount(dialog.getByRole('combobox', { name: 'الحساب الأب' }), 'UI-124');
  await dialog.getByText('مجموعة 124', { exact: true }).waitFor();
  await dialog.getByRole('button', { name: 'إلغاء' }).click();
  await page.getByRole('link', { name: 'التفضيلات' }).click();
  await page.getByLabel('اللغة').selectOption('en');
  await page.getByLabel('Theme').selectOption('light');
  await page.waitForFunction(() => document.documentElement.dir === 'ltr' && !document.documentElement.classList.contains('dark'));
  await page.getByRole('link', { name: 'Chart of Accounts' }).click();
  await search.fill('ZZ-R2-CASH');
  await page.getByRole('button', { name: 'ZZ-R2-CASH Desktop Lookup Cash' }).waitFor();
  await page.getByRole('link', { name: 'Preferences' }).click();
  await page.getByLabel('Theme').selectOption('dark');
  await page.waitForFunction(() => document.documentElement.classList.contains('dark'));
  console.log(mode, 'PASS R2 chart management, paged search, bilingual lookup and theme workflows');
}

async function verifyAccountingWorkflow(page, profile) {
  const navigate = async (route, heading) => {
    await page.evaluate((value) => { location.hash = value; }, route);
    await page.getByRole('heading', { name: heading }).waitFor();
  };
  await navigate('/accounts', 'Chart of Accounts');
  await page.getByRole('button', { name: 'Initialize account template' }).click();
  await page.getByRole('button', { name: '1000 Assets', exact: true }).waitFor();
  await verifyChartWorkflow(page, profile);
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
  const draftForm = page.locator('form').filter({ has: page.getByRole('button', { name: 'Save draft' }) });
  await draftForm.getByLabel('Entry date', { exact: true }).fill('2024-01-30');
  await draftForm.getByLabel('Accounting date', { exact: true }).fill('2024-01-31');
  await pickAccount(draftForm.getByRole('combobox', { name: 'Account', exact: true }).nth(0), 'ZZ-R2-CASH');
  await pickAccount(draftForm.getByRole('combobox', { name: 'Account', exact: true }).nth(1), '3100');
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
  await draftForm.getByText('Desktop Lookup Cash', { exact: true }).waitFor();
  await draftForm.getByText('Capital', { exact: true }).waitFor();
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
  const historical = (await invoke(page, 'journal-entries:get', { id: original.id })).data;
  assert.equal(historical.lines[0].accountCode, 'ZZ-R2-CASH');

  await posted.getByRole('button', { name: 'Reverse', exact: true }).click();
  const reverseForm = page.locator('form').filter({ has: page.getByLabel('Reason') });
  await reverseForm.getByLabel('Accounting date').fill('2024-02-29');
  await reverseForm.getByLabel('Reason').fill('Desktop reversal verification');
  await reverseForm.getByRole('button', { name: 'Reverse', exact: true }).click();
  await page.getByRole('row').filter({ hasText: '2024-02-29' }).getByText('posted', { exact: true }).waitFor();
  const reversal = (await invoke(page, 'journal-entries:list', { status: 'posted' })).data.data.find((entry) => entry.reversalOfId === original.id);
  assert.ok(reversal);
  assert.equal((await invoke(page, 'journal-entries:get', { id: original.id })).data.totalDebit, 10050);
  await verifyJournalQueries(page, original, reversal);

  await navigate('/periods', 'Fiscal Years and Periods');
  await february.getByRole('button', { name: 'Lock', exact: true }).click();
  const lockForm = page.locator('form').filter({ has: page.getByLabel('Reason') });
  await lockForm.getByLabel('Reason').fill('Desktop period lock');
  await lockForm.getByRole('button', { name: 'Lock', exact: true }).click();
  await february.getByText('locked', { exact: true }).waitFor();
  const rejected = await invoke(page, 'journal-entries:reverse', { id: reversal.id, effectiveDate: '2024-02-29', reason: 'Posting into locked month' });
  assert.equal(rejected.errorCode, 'PERIOD_LOCKED');

  await navigate('/accounts', 'Chart of Accounts');
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search', exact: true }).fill('ZZ-R2-CASH');
  await page.getByRole('row').filter({ hasText: 'Desktop Lookup Cash' }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alert').getByText(/referenced accounts cannot be deleted/i).waitFor();
  assert.equal((await invoke(page, 'accounts:update', { id: historical.lines[0].accountId, patch: { subtype: 'inventory' } })).errorCode, 'ACCOUNTING_ERROR');

  await navigate('/integrity', 'Accounting Integrity');
  await page.getByRole('button', { name: 'Run integrity check' }).click();
  await page.getByRole('status').getByText('No integrity issues detected.').waitFor();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByLabel('Username').fill('smoke-accountant');
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Financial overview' }).waitFor();
  await navigate('/journals', 'Journal Entries');
  await page.getByRole('row').filter({ hasText: '2024-01-30' }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Reverse', exact: true }).count(), 0);
  assert.equal((await invoke(page, 'journal-entries:post', { id: original.id })).errorCode, 'FORBIDDEN');
  assert.equal((await invoke(page, 'journal-entries:audit', { id: original.id })).errorCode, 'FORBIDDEN');
  await navigate('/accounts', 'Chart of Accounts');
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search', exact: true }).fill('ZZ-R2-CASH');
  const restricted = page.getByRole('row').filter({ hasText: 'Desktop Lookup Cash' });
  await restricted.getByRole('button', { name: 'Details' }).waitFor();
  assert.equal(await restricted.getByRole('button', { name: 'Delete' }).count(), 0);
  console.log(mode, 'PASS accounting flow through Renderer, Preload, Main and SQLite');
}

async function verifyJournalQueries(page, original, reversal) {
  const details = page.getByRole('region', { name: 'Details', exact: true });
  await details.getByRole('button', { name: original.entryNumber, exact: true }).click();
  await details.getByRole('button', { name: reversal.entryNumber, exact: true }).waitFor();
  await details.getByRole('button', { name: 'Close' }).click();
  const originalRow = page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: original.entryNumber, exact: true }) });
  await originalRow.getByRole('button', { name: 'Audit history', exact: true }).click();
  const audit = page.getByRole('region', { name: 'Audit history', exact: true });
  const change = audit.locator('details').filter({ has: page.locator('summary').filter({ hasText: 'Draft updated' }) });
  await change.locator('summary').click();
  await change.getByRole('heading', { name: 'Line changes', exact: true }).waitFor();
  await change.getByText('100.50', { exact: true }).first().waitFor();
  await audit.getByText('Rejected operation', { exact: false }).waitFor();
  await audit.getByRole('button', { name: 'Close' }).click();

  const fixtures = [];
  for (let index = 0; index < 26; index += 1) {
    const response = await invoke(page, 'journal-entries:create-draft', { entry: {
      entryDate: '2024-02-20', accountingEffectiveDate: '2024-02-20',
      fiscalYearId: reversal.fiscalYearId, fiscalPeriodId: reversal.fiscalPeriodId,
      entryType: 'general', description: `R3 desktop pagination ${index}`, lines: [],
    } });
    assert.equal(response.ok, true, JSON.stringify(response));
    fixtures.push(response.data.entry);
  }
  const search = page.getByRole('searchbox', { name: 'Search journals' });
  await search.fill('R3 desktop pagination');
  await page.getByText('Matching journals 26').waitFor();
  await page.getByRole('button', { name: 'Last page' }).click();
  await page.getByText('2/2', { exact: true }).waitFor();
  assert.equal(await page.getByRole('row').filter({ hasText: 'R3 desktop pagination' }).count(), 1);
  await search.fill(original.entryNumber);
  await originalRow.waitFor();
  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('totalDebit');
  await page.getByRole('combobox', { name: 'Sort direction' }).selectOption('asc');
  await page.getByText('Advanced filters', { exact: true }).click();
  await page.getByRole('combobox', { name: 'Entry type', exact: true }).selectOption('general');
  await page.getByLabel('Minimum debit').fill('١٠٠٫٥٠');
  await page.getByLabel('Maximum debit').fill('100.50');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await page.getByText('Matching journals 1', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Reset filters' }).click();
  await search.fill('R3 desktop pagination 25');
  const disposable = page.getByRole('row').filter({ hasText: 'R3 desktop pagination 25' });
  await disposable.getByRole('button', { name: 'Delete', exact: true }).click();
  await audit.getByText('Draft deleted', { exact: false }).waitFor();
  for (const fixture of fixtures.slice(0, -1)) {
    assert.equal((await invoke(page, 'journal-entries:delete-draft', { id: fixture.id })).ok, true);
  }
  assert.equal((await invoke(page, 'journal-entries:audit', { id: fixtures.at(-1).id })).data.total, 2);
  const persisted = (await invoke(page, 'journal-entries:get', { id: original.id })).data;
  const account = (await invoke(page, 'accounts:get', { id: persisted.lines[1].accountId })).data;
  await page.getByRole('link', { name: 'Preferences' }).click();
  await page.getByLabel('Language').selectOption('ar');
  await page.getByRole('link', { name: 'قيود اليومية' }).click();
  await page.getByRole('searchbox', { name: 'البحث في القيود' }).fill(account.nameAr);
  await originalRow.getByText('مرحّل', { exact: true }).waitFor();
  await page.getByRole('link', { name: 'التفضيلات' }).click();
  await page.getByLabel('اللغة').selectOption('en');
  await page.getByRole('link', { name: 'Journal Entries' }).click();
  console.log(mode, 'PASS R3 journal search, pagination, sort, filters, audit diffs, retention, reversal links and Arabic journal UI');
}

async function verifyFiscalCalendar(page) {
  await page.getByRole('link', { name: 'Preferences' }).click();
  await page.getByLabel('Theme').selectOption('light');
  await page.waitForFunction(() => !document.documentElement.classList.contains('dark'));

  await page.getByRole('link', { name: 'Fiscal Periods' }).click();
  await page.getByRole('heading', { name: 'Fiscal Years and Periods' }).waitFor();
  const yearForm = page.getByRole('form', { name: 'Create fiscal year' });
  await yearForm.getByLabel('Year name').fill('Desktop custom calendar');
  await yearForm.getByLabel('Start date').fill('2026-01-01');
  await yearForm.getByLabel('End date').fill('2026-12-30');
  await yearForm.getByRole('button', { name: 'Create fiscal year' }).click();
  await page.getByRole('heading', { name: 'Desktop custom calendar' }).waitFor();
  await page.getByRole('button', { name: 'Edit fiscal year' }).click();
  const editYear = page.getByRole('form', { name: 'Edit fiscal year' });
  await editYear.getByLabel('Year name').fill('Desktop FY 2026');
  await editYear.getByLabel('End date').fill('2026-12-31');
  await editYear.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('heading', { name: 'Desktop FY 2026' }).waitFor();
  const fiscalYear = (await invoke(page, 'fiscal-years:list')).data.find((year) => year.name === 'Desktop FY 2026');
  assert.equal(fiscalYear.endDate, '2026-12-31');

  const addPeriod = async (name, startDate, endDate) => {
    await page.getByRole('button', { name: 'Create custom period' }).click();
    const form = page.getByRole('form', { name: 'Create custom period' });
    await form.getByLabel('Period name').fill(name);
    await form.getByLabel('Start date').fill(startDate);
    await form.getByLabel('End date').fill(endDate);
    await form.getByRole('button', { name: 'Save' }).click();
    return form;
  };
  const row = (name) => page.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) });
  await addPeriod('P1', '2026-01-01', '2026-01-15');
  await row('P1').waitFor();
  await page.getByText('Incomplete coverage', { exact: true }).waitFor();
  await page.getByText('2026-01-16 – 2026-12-31', { exact: true }).waitFor();
  await addPeriod('P2', '2026-01-16', '2026-02-28');
  await row('P2').waitFor();
  await addPeriod('P3', '2026-03-01', '2026-06-30');
  await row('P3').waitFor();
  await addPeriod('Disposable', '2026-07-02', '2026-12-30');
  await row('Disposable').getByRole('button', { name: 'Edit period' }).click();
  const editPeriod = page.getByRole('form', { name: 'Edit period' });
  await editPeriod.getByLabel('Period name').fill('P4 preview');
  await editPeriod.getByLabel('Start date').fill('2026-07-01');
  await editPeriod.getByLabel('End date').fill('2026-12-31');
  await editPeriod.getByRole('button', { name: 'Save' }).click();
  await row('P4 preview').waitFor();
  await page.getByText('Complete coverage', { exact: true }).waitFor();

  const invalid = await addPeriod('Overlap', '2026-01-15', '2026-01-16');
  await page.getByRole('alert').getByText('Accounting periods cannot overlap.').waitFor();
  await invalid.getByRole('button', { name: 'Cancel' }).click();
  await row('P4 preview').getByRole('button', { name: 'Delete period' }).click();
  const confirmation = page.getByRole('form', { name: 'Delete period' });
  await confirmation.getByRole('button', { name: 'Confirm deletion' }).click();
  await row('P4 preview').waitFor({ state: 'hidden' });
  await page.getByText('2026-07-01 – 2026-12-31', { exact: true }).waitFor();
  await addPeriod('P4', '2026-07-01', '2026-12-31');
  await row('P4').waitFor();
  await page.getByText('Complete coverage', { exact: true }).waitFor();
  const coverage = (await invoke(page, 'fiscal-periods:coverage', { fiscalYearId: fiscalYear.id })).data;
  assert.equal(coverage.coveredDays, 365);
  assert.deepEqual(coverage.missingRanges, []);
  assert.deepEqual(coverage.periods.map((period) => period.name), ['P1', 'P2', 'P3', 'P4']);

  await page.getByRole('link', { name: 'Journal Entries' }).click();
  const journal = async (entryDate, effectiveDate, account, amount, period, post) => {
    await page.getByRole('button', { name: 'New journal entry' }).click();
    const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Save draft' }) });
    await form.getByLabel('Entry date').fill(entryDate);
    await form.getByLabel('Accounting date').fill(effectiveDate);
    await pickAccount(form.getByRole('combobox', { name: 'Account', exact: true }).nth(0), '1110');
    await pickAccount(form.getByRole('combobox', { name: 'Account', exact: true }).nth(1), account.split(' ')[0]);
    await form.locator('tbody input[inputmode=decimal]').nth(0).fill(amount);
    await form.locator('tbody input[inputmode=decimal]').nth(3).fill(amount);
    await form.getByRole('button', { name: 'Save draft' }).click();
    const entry = page.getByRole('row').filter({ hasText: entryDate });
    await entry.getByText(period, { exact: true }).waitFor();
    if (post) {
      await entry.getByRole('button', { name: 'Post', exact: true }).click();
      await entry.getByText('posted', { exact: true }).waitFor();
    } else {
      await entry.getByText('draft', { exact: true }).waitFor();
    }
  };
  await journal('2026-01-15', '2026-01-15', '3100 Capital', '100000.00', 'P1', true);
  await journal('2026-01-16', '2026-01-16', '4100 Sales Revenue', '10000.00', 'P2', true);
  await journal('2026-02-14', '2026-02-14', '4100 Sales Revenue', '1.00', 'P2', false);

  await page.getByRole('link', { name: 'Fiscal Periods' }).click();
  const p1Delete = row('P1').getByRole('button', { name: 'Delete period' });
  await p1Delete.waitFor();
  assert.equal(await p1Delete.isDisabled(), true);
  await row('P1').getByText('This period is referenced by journal entries.').waitFor();
  const p1 = coverage.periods[0];
  assert.equal((await invoke(page, 'fiscal-periods:delete', { id: p1.id })).errorCode, 'ACCOUNTING_ERROR');
  await row('P1').getByRole('button', { name: 'Edit period' }).click();
  assert.equal(await editPeriod.getByLabel('Start date').getAttribute('readonly'), '');
  await editPeriod.getByRole('button', { name: 'Cancel' }).click();
  assert.equal((await invoke(page, 'fiscal-periods:update', { id: p1.id, startDate: '2026-01-02' })).errorCode, 'ACCOUNTING_ERROR');

  await row('P2').getByRole('button', { name: 'Lock', exact: true }).click();
  const lockForm = page.locator('form').filter({ has: page.getByLabel('Reason') });
  await lockForm.getByLabel('Reason').fill('Custom period lock smoke');
  await lockForm.getByRole('button', { name: 'Lock', exact: true }).click();
  await row('P2').getByText('locked', { exact: true }).waitFor();
  await page.getByText('Complete coverage', { exact: true }).waitFor();
  await page.getByRole('link', { name: 'Journal Entries' }).click();
  await page.getByRole('row').filter({ hasText: '2026-02-14' }).getByRole('button', { name: 'Post', exact: true }).click();
  await page.getByRole('alert').getByText(/posting is prohibited/i).waitFor();

  await page.getByRole('link', { name: 'Preferences' }).click();
  await page.getByLabel('Theme').selectOption('dark');
  await page.waitForFunction(() => document.documentElement.classList.contains('dark'));
  await page.getByLabel('Language').selectOption('ar');
  await page.waitForFunction(() => document.documentElement.dir === 'rtl' && document.documentElement.lang === 'ar');
  await page.getByRole('link', { name: 'الفترات المالية' }).click();
  await page.getByRole('heading', { name: 'السنوات والفترات المالية' }).waitFor();
  await page.getByText('تغطية كاملة', { exact: true }).waitFor();
  await row('P2').getByText('مقفلة', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'إنشاء فترة مخصصة' }).click();
  const arabic = page.getByRole('form', { name: 'إنشاء فترة مخصصة' });
  await arabic.getByLabel('اسم الفترة').fill('فترة متداخلة');
  await arabic.getByLabel('تاريخ البداية').fill('2026-01-03');
  await arabic.getByLabel('تاريخ النهاية').fill('2026-01-04');
  await arabic.getByRole('button', { name: 'حفظ' }).click();
  await page.getByRole('alert').getByText('لا يجوز أن تتداخل الفترات المحاسبية.').waitFor();
  await page.getByRole('link', { name: 'التفضيلات' }).click();
  await page.getByLabel('اللغة').selectOption('en');
  await page.waitForFunction(() => document.documentElement.dir === 'ltr' && document.documentElement.lang === 'en');
  console.log(mode, 'PASS fiscal year edits, custom periods, coverage, posting, deletion protection, and Arabic and English calendar UI');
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

async function verifySessionExpiry(profile) {
  env.ACCOUNTING_SESSION_IDLE_MS = '8000';
  const member = { username: 'smoke-session-accountant', password: 'desktop session password' };
  await useWindow(profile, async (page) => {
    await reopened(page);
    const roles = (await invoke(page, 'roles:list')).data;
    const roleId = roles.find((role) => role.name === 'Accountant').id;
    const created = await invoke(page, 'users:create', { ...member, roleIds: [roleId] });
    assert.equal(created.ok, true, JSON.stringify(created));
    const postedBefore = (await invoke(page, 'journal-entries:list', { status: 'posted' })).data;
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByLabel('Username').fill(member.username);
    await page.getByLabel('Password').fill(member.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('link', { name: 'Chart of Accounts' }).waitFor();
    assert.equal(await page.getByRole('link', { name: 'Integrity', exact: true }).count(), 0);
    const posted = postedBefore.data[0];
    const reverse = { id: posted.id, effectiveDate: posted.accountingEffectiveDate, reason: 'Denied smoke fixture' };
    assert.equal((await invoke(page, 'journal-entries:reverse', reverse)).errorCode, 'FORBIDDEN');

    const database = new Database(path.join(profile, 'db', 'accounting.sqlite'), { fileMustExist: true });
    try {
      database.prepare(`
        DELETE FROM role_permissions WHERE role_id = ?
        AND permission_id = (SELECT id FROM permissions WHERE code = 'accounts.view')
      `).run(roleId);
    } finally {
      database.close();
    }
    assert.equal((await invoke(page, 'accounts:list', {})).errorCode, 'FORBIDDEN');
    await page.getByRole('link', { name: 'Chart of Accounts' }).waitFor({ state: 'hidden' });
    await page.getByRole('link', { name: 'Journal Entries' }).click();
    await page.getByRole('button', { name: 'New journal entry' }).click();
    const description = page.locator('form input[name=description]');
    await description.fill('Unsaved journal input across reauthentication');
    await page.getByRole('button', { name: 'Sign in' }).waitFor({ timeout: 16000 });
    assert.equal((await invoke(page, 'journal-entries:list', {})).errorCode, 'UNAUTHORIZED');
    assert.equal(await description.isVisible(), false);
    assert.equal(await page.getByLabel('Username').inputValue(), member.username);
    await page.getByLabel('Password').fill(member.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await description.waitFor();
    assert.equal(await description.inputValue(), 'Unsaved journal input across reauthentication');
    assert.deepEqual((await invoke(page, 'journal-entries:list', { status: 'posted' })).data, postedBefore);
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('link', { name: 'Fiscal Periods' }).click();
    await description.waitFor({ state: 'detached' });
  });
  console.log(mode, 'PASS role navigation, live grant revocation, idle expiry, reauthentication and ledger preservation');
}

async function verifyDesktopAccessibility(page, electronApp) {
  page.setDefaultTimeout(12000);
  await reopened(page);
  if (mode === 'accessibility') {
    assert.equal((await invoke(page, 'accounts:template-init')).ok, true);
    const year = await invoke(page, 'fiscal-years:create', { name: 'Accessibility FY', startDate: '2026-01-01', endDate: '2026-12-31' });
    assert.equal(year.ok, true, JSON.stringify(year));
    const period = await invoke(page, 'fiscal-periods:create', {
      fiscalYearId: year.data.id, name: 'P1', startDate: '2026-01-01', endDate: '2026-01-31',
    });
    assert.equal(period.ok, true, JSON.stringify(period));
  }
  const smallWindow = await electronApp.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    window.setSize(900, 640);
    window.webContents.setZoomFactor(1.25);
    return window.getSize();
  });
  assert.deepEqual(smallWindow, [900, 640]);
  await page.keyboard.press('Tab');
  const skip = page.getByRole('button', { name: 'Skip to main content' });
  assert.equal(await skip.evaluate((node) => node === document.activeElement), true);
  await page.keyboard.press('Enter');
  assert.equal(await page.getByRole('main').evaluate((node) => node === document.activeElement), true);
  const cdp = await page.context().newCDPSession(page);
  const tree = await cdp.send('Accessibility.getFullAXTree');
  assert.ok(tree.nodes.some(({ role, name }) => role?.value === 'navigation' && name?.value === 'Main navigation'));
  await cdp.detach();

  await page.getByRole('link', { name: 'Preferences' }).click();
  await page.getByLabel('Theme').selectOption('light');
  await page.waitForFunction(() => !document.documentElement.classList.contains('dark'));
  await page.getByLabel('Language').selectOption('ar');
  await page.waitForFunction(() => document.documentElement.dir === 'rtl' && document.documentElement.lang === 'ar');
  const role = (await invoke(page, 'roles:list')).data.find((item) => item.name === 'Financial Manager');
  const approver = { username: 'smoke-r8-approver', password: 'Arabic test approval password' };
  assert.equal((await invoke(page, 'users:create', { ...approver, roleIds: [role.id] })).ok, true);
  for (const key of ['journal.approval_required', 'journal.segregation_of_duties']) {
    assert.equal((await invoke(page, 'accounting:settings-set', { key, value: 'true' })).ok, true);
  }
  async function switchUser(credentials) {
    await page.getByRole('button', { name: 'تسجيل الخروج', exact: true }).click();
    await page.getByLabel('اسم المستخدم').fill(credentials.username);
    await page.getByLabel('كلمة المرور', { exact: true }).fill(credentials.password);
    await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
    await page.getByRole('link', { name: 'قيود اليومية' }).click();
  }
  await page.getByRole('link', { name: 'قيود اليومية' }).click();
  const name = 'حساب سيولة بتسمية طويلة ممزوجة بالإنجليزية للتحقق من عرض شجرة الحسابات Mixed accounting label';
  const created = await invoke(page, 'accounts:create', {
    code: 'R8-LONG-CASH', nameAr: name, nameEn: name, accountType: 'assets',
    subtype: 'cash', normalBalance: 'debit', isPosting: true,
  });
  assert.equal(created.ok, true, JSON.stringify(created));
  await page.getByRole('button', { name: 'قيد يومي جديد', exact: true }).press('Enter');
  const form = page.getByRole('form', { name: 'قيد يومي جديد' });
  assert.equal(await form.locator('[name=entryDate]').evaluate((node) => node === document.activeElement), true);
  await form.locator('[name=entryDate]').fill('2026-01-06');
  await form.getByLabel('التاريخ المحاسبي', { exact: true }).fill('2026-01-06');
  const description = 'R8 تحقق عربي من لوحة المفاتيح ومبلغ كبير';
  await form.locator('[name=description]').fill(description);
  const accountInputs = form.getByRole('combobox', { name: 'الحساب', exact: true });
  await pickAccount(accountInputs.nth(0), 'R8-LONG-CASH');
  await pickAccount(accountInputs.nth(1), '3100');
  await form.getByText(name, { exact: false }).waitFor();
  await form.locator('tbody input[inputmode=decimal]').nth(0).fill('٩٠٠٠٠٠٠٠٠٠٠٠٠٫٠٧');
  await form.locator('tbody input[inputmode=decimal]').nth(3).fill('9000000000000.07');
  await form.getByRole('button', { name: 'إضافة سطر', exact: true }).press('Enter');
  assert.equal(await form.locator('tbody tr').count(), 3);
  await form.getByRole('button', { name: 'حفظ المسودة' }).press('Enter');
  const row = page.getByRole('row').filter({ hasText: description });
  await row.waitFor();
  const draft = (await invoke(page, 'journal-entries:list', { search: description })).data.data[0];
  assert.equal(draft.totalDebit, 900000000000007);
  assert.equal(draft.totalDebit, draft.totalCredit);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true);
  const selfApproval = await invoke(page, 'journal-entries:approve', { id: draft.id, expectedVersion: draft.version });
  assert.equal(selfApproval.ok, false);
  await switchUser(approver);
  await row.getByRole('button', { name: 'اعتماد', exact: true }).press('Enter');
  await row.getByText('معتمد', { exact: true }).waitFor();
  await switchUser({ username, password });
  page.once('dialog', (dialog) => dialog.accept());
  await row.getByRole('button', { name: 'ترحيل', exact: true }).press('Enter');
  await row.getByText('مرحّل', { exact: true }).waitFor();
  assert.equal((await invoke(page, 'accounting:settings-set', { key: 'journal.approval_required', value: 'false' })).ok, true);
  await row.getByRole('button', { name: 'عكس', exact: true }).press('Enter');
  const reverse = page.locator('form').filter({ has: page.getByLabel('السبب', { exact: true }) });
  await reverse.locator('[name=effectiveDate]').fill('2026-01-07');
  await reverse.getByLabel('السبب', { exact: true }).fill('عكس اختبار واجهة الاستخدام');
  await reverse.getByRole('button', { name: 'عكس', exact: true }).press('Enter');
  const details = page.getByRole('region', { name: 'تفاصيل' });
  await details.waitFor();
  await page.keyboard.press('Escape');
  await details.waitFor({ state: 'hidden' });
  const original = (await invoke(page, 'journal-entries:get', { id: draft.id })).data;
  const reversal = (await invoke(page, 'journal-entries:get', { id: original.reversalId })).data;
  assert.equal(reversal.totalDebit, draft.totalCredit);
  assert.equal(reversal.totalCredit, draft.totalDebit);
  assert.equal(reversal.lines[0].creditAmount, draft.totalDebit);
  console.log(mode, 'PASS keyboard navigation, accessibility landmarks, small window, Zoom, Arabic draft, separate approval, posting and reversal');
}

async function verifyConcurrentPosting(page) {
  function data(response) {
    assert.equal(response.ok, true, JSON.stringify(response));
    return response.data;
  }
  const year = data(await invoke(page, 'fiscal-years:create', {
    name: 'Concurrent desktop FY', startDate: '2031-01-01', endDate: '2031-12-31',
  }));
  const periods = [];
  for (const month of ['01', '02']) {
    periods.push(data(await invoke(page, 'fiscal-periods:create', {
      fiscalYearId: year.id, name: 'Concurrency P' + month, startDate: `2031-${month}-01`, endDate: `2031-${month}-28`,
    })));
  }
  const cash = data(await invoke(page, 'accounts:list', { search: '1110' })).data.find((item) => item.code === '1110');
  const capital = data(await invoke(page, 'accounts:list', { search: '3100' })).data.find((item) => item.code === '3100');
  async function draft(period) {
    return data(await invoke(page, 'journal-entries:create-draft', { entry: {
      entryDate: period.startDate, accountingEffectiveDate: period.startDate, fiscalYearId: year.id, fiscalPeriodId: period.id,
      entryType: 'general', lines: [
        { lineNumber: 1, accountId: cash.id, debitAmount: 125 },
        { lineNumber: 2, accountId: capital.id, creditAmount: 125 },
      ],
    } })).entry;
  }
  function race(requests) {
    return page.evaluate((calls) => Promise.all(calls.map(([channel, payload]) => window.electronAPI.invoke(channel, payload))), requests);
  }
  const post = (entry, key) => ['journal-entries:post', { id: entry.id, expectedVersion: entry.version, idempotencyKey: key }];
  const lock = (period) => ['fiscal-periods:lock', { id: period.id, reason: 'Desktop concurrency fixture' }];
  const simultaneous = await draft(periods[0]);
  const duplicate = post(simultaneous, 'desktop-concurrent-duplicate');
  const [first, replay] = (await race([duplicate, duplicate])).map(data);
  assert.deepEqual(first, replay);
  const audit = data(await invoke(page, 'journal-entries:audit', { id: simultaneous.id }));
  assert.equal(audit.data.filter(({ action, result }) => action === 'journal_post' && result === 'success').length, 1);

  const denied = await draft(periods[0]);
  const [locked, rejected] = await race([lock(periods[0]), post(denied, 'desktop-lock-first')]);
  assert.equal(data(locked).status, 'locked');
  assert.equal(rejected.errorCode, 'PERIOD_LOCKED');
  assert.equal(data(await invoke(page, 'journal-entries:get', { id: denied.id })).status, 'draft');

  const beforeLock = await draft(periods[1]);
  const [posted, lockAfter] = (await race([post(beforeLock, 'desktop-post-first'), lock(periods[1])])).map(data);
  assert.equal(posted.entry.status, 'posted');
  assert.equal(lockAfter.status, 'locked');
  const fiscalEntries = data(await invoke(page, 'journal-entries:list', { fiscalYearId: year.id, status: 'posted' }));
  assert.equal(fiscalEntries.total, 2);
  assert.equal(fiscalEntries.data.reduce((total, entry) => total + BigInt(entry.totalDebit), 0n), 250n);
  assert.equal(fiscalEntries.data.reduce((total, entry) => total + BigInt(entry.totalCredit), 0n), 250n);
  console.log(mode, 'PASS simultaneous duplicate IPC posting and both post-versus-lock orderings');
}

async function benchmarkIntegrity(profile) {
  const startup = [];
  const scans = [];
  const ipc = [];
  for (let launch = 0; launch < 2; launch++) {
    const started = performance.now();
    await useWindow(profile, async (page) => {
      startup.push(performance.now() - started);
      await reopened(page);
      if (launch === 0) {
        const cancelled = await page.evaluate(async () => {
          const api = window.electronAPI;
          const scan = api.invoke('accounting:integrity-check');
          const duplicate = await api.invoke('accounting:integrity-check');
          const cancel = await api.invoke('accounting:integrity-cancel');
          return { duplicate, cancel, result: await scan };
        });
        assert.equal(cancelled.duplicate.errorCode, 'SCAN_IN_PROGRESS');
        assert.equal(cancelled.cancel.data.cancelled, true);
        assert.equal(cancelled.result.errorCode, 'SCAN_CANCELLED');
        // A terminated worker must exit before the next scan acquires the slot.
        await page.waitForFunction(async () => {
          const response = await window.electronAPI.invoke('accounting:integrity-check');
          return response.ok;
        });
      }
      for (let index = 0; index < 8; index++) {
        const sample = await page.evaluate(async () => {
          const api = window.electronAPI;
          let pending = true;
          const began = performance.now();
          const scan = api.invoke('accounting:integrity-check').then((reply) => {
            pending = false;
            return { reply, duration: performance.now() - began };
          });
          const probeBegan = performance.now();
          const probe = await api.invoke('app:info');
          const overlap = pending;
          const ipcMs = performance.now() - probeBegan;
          return { ...(await scan), probeOk: probe.ok, overlap, ipcMs };
        });
        assert.deepEqual(sample.reply.data, [], JSON.stringify(sample.reply));
        assert.equal(sample.probeOk, true);
        assert.equal(sample.overlap, true);
        scans.push(sample.duration);
        ipc.push(sample.ipcMs);
      }
    });
  }
  const summarize = (values) => {
    values.sort((a, b) => a - b);
    return {
      median: Number(((values[7] + values[8]) / 2).toFixed(2)),
      p95: Number(values[Math.ceil(values.length * 0.95) - 1].toFixed(2)),
    };
  };
  const results = { startupMs: startup, scanMs: summarize(scans), concurrentIpcMs: summarize(ipc), samples: scans.length };
  assert.ok(results.concurrentIpcMs.p95 < 250, JSON.stringify(results));
  console.log('R7_DESKTOP_INTEGRITY_BENCHMARK', JSON.stringify(results));
}

function verifyFile(profile, hasLedger = false) {
  const filename = path.join(profile, 'db', 'accounting.sqlite');
  const db = new Database(filename, { readonly: true, fileMustExist: true });
  try {
    assert.equal(db.prepare('SELECT name_en FROM companies').pluck().get(), 'Smoke Company');
    assert.equal(db.prepare('SELECT COUNT(*) FROM users').pluck().get(), hasLedger ? 2 : 1);
    assert.equal(db.prepare('SELECT COUNT(*) FROM roles').pluck().get(), 5);
    if (hasLedger) {
      assert.equal(db.prepare("SELECT COUNT(*) FROM journal_entries WHERE status = 'posted'").pluck().get(), 4);
      assert.equal(db.prepare("SELECT COUNT(*) FROM audit_logs WHERE action = 'journal_post' AND result = 'success'").pluck().get(), 4);
      assert.equal(db.prepare("SELECT COUNT(*) FROM audit_logs WHERE action = 'journal_reverse' AND result = 'success'").pluck().get(), 1);
      assert.equal(db.prepare("SELECT status FROM fiscal_periods WHERE start_date = '2024-02-01'").pluck().get(), 'locked');
      const movements = db.prepare(`
        SELECT SUM(l.debit_amount) AS debit, SUM(l.credit_amount) AS credit,
          SUM(CASE WHEN a.code = '1110' THEN l.debit_amount - l.credit_amount ELSE 0 END) AS cash
        FROM journal_entry_lines l
        JOIN journal_entries j ON j.id = l.journal_entry_id
        JOIN accounts a ON a.id = l.account_id
        WHERE j.status = 'posted' AND j.effective_date BETWEEN '2026-01-01' AND '2026-12-31'
      `).get();
      assert.deepEqual(movements, { debit: 11000000, credit: 11000000, cash: 11000000 });
    } else {
      assert.equal(db.prepare('SELECT COUNT(*) FROM audit_logs').pluck().get(), 1);
    }
    assert.equal(db.prepare('SELECT COUNT(*) FROM schema_migrations').pluck().get(), 7);
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    assert.deepEqual(db.pragma('foreign_key_check'), []);
  } finally {
    db.close();
  }
}

async function main() {
  assert.ok(['production', 'development', 'packaged', 'integrity-benchmark', 'accessibility'].includes(mode));
  if (mode === 'integrity-benchmark') {
    assert.ok(process.env.ACCOUNTING_BENCHMARK_PROFILE, 'Supply the isolated benchmark profile.');
    await benchmarkIntegrity(path.resolve(process.env.ACCOUNTING_BENCHMARK_PROFILE));
    return;
  }
  assert.ok(mode !== 'packaged' || args[0], 'Supply the packaged executable path.');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'accounting-electron-'));
  let vite;
  try {
    if (mode === 'development') vite = await startVite();
    await useWindow(profile, firstRun);
    if (mode === 'accessibility') {
      await useWindow(profile, verifyDesktopAccessibility);
      return;
    }
    verifyFile(profile);
    await useWindow(profile, async (page) => {
      await reopened(page);
      await verifyAccountingWorkflow(page, profile);
      await page.getByRole('button', { name: 'Sign out' }).click();
      await reopened(page);
      await verifyFiscalCalendar(page);
    });
    verifyFile(profile, true);
    await useWindow(profile, async (page) => {
      await reopened(page);
      const ledger = await invoke(page, 'journal-entries:list', { status: 'posted' });
      assert.equal(ledger.data.total, 4);
      await page.getByRole('link', { name: 'Chart of Accounts' }).click();
      await page.getByRole('textbox', { name: 'Search', exact: true }).fill('ZZ-R2-CASH');
      await page.getByRole('button', { name: 'ZZ-R2-CASH Desktop Lookup Cash' }).waitFor();
      const saved = ledger.data.data.find((entry) => entry.entryDate === '2024-01-30');
      assert.equal((await invoke(page, 'journal-entries:get', { id: saved.id })).data.lines[0].accountCode, 'ZZ-R2-CASH');
      await page.getByRole('link', { name: 'Fiscal Periods' }).click();
      await page.getByRole('heading', { name: 'Desktop FY 2026' }).waitFor();
      await page.getByText('Complete coverage', { exact: true }).waitFor();
      await page.getByRole('row').filter({ hasText: 'P2' }).getByText('locked', { exact: true }).waitFor();
      assert.equal(await page.getByRole('rowheader', { name: 'P4 preview' }).count(), 0);
      await page.getByRole('link', { name: 'Journal Entries' }).click();
      await page.getByRole('row').filter({ hasText: '2026-01-15' }).getByText('P1', { exact: true }).waitFor();
      await page.getByRole('row').filter({ hasText: '2026-01-16' }).getByText('P2', { exact: true }).waitFor();
      console.log(mode, 'PASS custom calendar and posted period assignments after Electron restart');
    });
    verifyFile(profile, true);
    await verifySessionExpiry(profile);
    delete env.ACCOUNTING_SESSION_IDLE_MS;
    await useWindow(profile, async (page, app) => {
      await verifyDesktopAccessibility(page, app);
      await verifyConcurrentPosting(page);
    });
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
