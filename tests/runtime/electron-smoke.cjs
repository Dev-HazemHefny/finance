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
  const child = spawn(process.execPath, [path.join(project, 'node_modules/vite/bin/vite.js')], {
    cwd: project, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { output += chunk; });
  try {
    const deadline = Date.now() + 45000;
    while (Date.now() < deadline && child.exitCode === null) {
      if (/Local:/.test(output)) {
        try {
          const response = await fetch(devOrigin, { signal: AbortSignal.timeout(3000) });
          if (response.ok) return child;
        } catch (error) {
          if (error.name !== 'TimeoutError' && error.name !== 'TypeError') throw error;
        }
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

function verifyFile(profile) {
  const filename = path.join(profile, 'db', 'accounting.sqlite');
  const db = new Database(filename, { readonly: true, fileMustExist: true });
  try {
    assert.equal(db.prepare('SELECT name_en FROM companies').pluck().get(), 'Smoke Company');
    assert.equal(db.prepare('SELECT COUNT(*) FROM users').pluck().get(), 1);
    assert.equal(db.prepare('SELECT COUNT(*) FROM roles').pluck().get(), 5);
    assert.equal(db.prepare('SELECT COUNT(*) FROM audit_logs').pluck().get(), 1);
    assert.equal(db.prepare('SELECT COUNT(*) FROM schema_migrations').pluck().get(), 2);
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
    await useWindow(profile, reopened);
    verifyFile(profile);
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
