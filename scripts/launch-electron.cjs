const { spawn } = require('node:child_process');

async function launch() {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const args = process.argv.slice(2);
  if (args.includes('--dev')) {
    const port = Number(env.ACCOUNTING_DEV_PORT ?? 5173);
    await require('wait-on')({ resources: [`http-get://127.0.0.1:${port}`], timeout: 30000 });
  }

  const child = spawn(require('electron'), ['.', ...args], { env, stdio: 'inherit' });
  child.on('error', reportError);
  child.on('exit', (code) => { process.exitCode = code ?? 1; });
}

function reportError(error) {
  console.error(error);
  process.exitCode = 1;
}

launch().catch(reportError);
