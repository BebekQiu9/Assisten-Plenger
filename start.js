import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ROOT_DIR = __dirname;
const BACKEND_DIR = path.join(ROOT_DIR, 'backend');
const FRONTEND_DIR = path.join(ROOT_DIR, 'frontend');
const BACKEND_ENV_PATH = path.join(BACKEND_DIR, '.env');
const BACKEND_PACKAGE_JSON = path.join(BACKEND_DIR, 'package.json');
const FRONTEND_INDEX_PATH = path.join(FRONTEND_DIR, 'dist', 'index.html');

const COLORS = {
  reset: '\x1b[0m',
  cyan: '\x1b[36m',
  magenta: '\x1b[35m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
};

function formatPrefix(label, color) {
  if (process.stdout.isTTY && color) {
    return `${color}[${label}]${COLORS.reset}`;
  }
  return `[${label}]`;
}

function loadBackendEnv() {
  if (!fs.existsSync(BACKEND_ENV_PATH)) {
    console.warn(
      `[startup] backend/.env not found at ${BACKEND_ENV_PATH}. Using host environment variables and defaults.`
    );
    return false;
  }

  try {
    const backendRequire = createRequire(BACKEND_PACKAGE_JSON);
    const dotenv = backendRequire('dotenv');
    const result = dotenv.config({ path: BACKEND_ENV_PATH });
    if (result.error) {
      throw result.error;
    }
    return true;
  } catch (err) {
    // Fallback parser if backend/node_modules/dotenv is not yet installed
    try {
      const content = fs.readFileSync(BACKEND_ENV_PATH, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIndex = line.indexOf('=');
        if (eqIndex <= 0) continue;
        const key = line.slice(0, eqIndex).trim();
        let value = line.slice(eqIndex + 1).trim();
        if (
          (value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))
        ) {
          value = value.slice(1, -1);
        }
        if (process.env[key] === undefined) {
          process.env[key] = value;
        }
      }
      return true;
    } catch {
      console.warn(
        `[startup] Could not load backend/.env (${err instanceof Error ? err.message : String(err)}). Using host environment variables.`
      );
      return false;
    }
  }
}

function printHelp() {
  console.log(`
ASSISTEN PLENGER — Unified Entrypoint

Usage:
  node start.js             Run Backend API + Inline Discord Bot (if ENABLE_INLINE_BOT=true)
                            + Static Web Dashboard (if frontend/dist/index.html exists)
  node app.js               Alias for "node start.js" (cPanel / hosting friendly)
  node start.js --dev       Run backend dev server & frontend Vite dev server together
  node start.js bot         Run standalone Discord Bot worker only
  node start.js --help      Show this help message
`);
}

function registerProcessGuards() {
  process.on('unhandledRejection', (reason) => {
    console.error('[startup] Unhandled Promise Rejection:', reason);
  });

  process.on('uncaughtException', (err) => {
    console.error('[startup] Uncaught Exception:', err);
    process.exit(1);
  });
}

function killProcessTree(child) {
  if (!child || child.exitCode !== null || child.killed) {
    return;
  }

  if (process.platform === 'win32' && child.pid) {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    return;
  }

  try {
    child.kill('SIGTERM');
  } catch {
    // ignore already-exited process
  }
}

function pipeWithPrefix(stream, label, color, target) {
  if (!stream) return;
  const prefix = formatPrefix(label, color);
  const rl = readline.createInterface({ input: stream });
  rl.on('line', (line) => {
    target.write(`${prefix} ${line}\n`);
  });
}

function runDevMode(envLoaded) {
  const missingDeps = [];
  if (!fs.existsSync(path.join(BACKEND_DIR, 'node_modules'))) {
    missingDeps.push('backend');
  }
  if (!fs.existsSync(path.join(FRONTEND_DIR, 'node_modules'))) {
    missingDeps.push('frontend');
  }

  if (missingDeps.length > 0) {
    console.error(
      `[startup] Missing node_modules in: ${missingDeps.join(', ')}.\n` +
        '          Run "npm run install:all" at the project root (or "npm install" in each folder) first.'
    );
    process.exit(1);
  }

  const port = process.env.PORT || '4000';
  const inlineBotEnabled = (process.env.ENABLE_INLINE_BOT || 'false').toLowerCase() === 'true';

  console.log('==========================================================');
  console.log('  ASSISTEN PLENGER — Development Mode');
  console.log(`  Env File   : ${envLoaded ? 'backend/.env (loaded)' : 'host env / defaults'}`);
  console.log(`  Backend    : http://localhost:${port} (API + ${inlineBotEnabled ? 'Inline Bot' : 'No Inline Bot'})`);
  console.log('  Frontend   : http://localhost:5173 (Vite dev server)');
  console.log('  Stop       : Press Ctrl+C to stop both services');
  console.log('==========================================================');

  const children = [];
  let shuttingDown = false;

  const spawnService = (name, cwd, color) => {
    const child = spawn('npm', ['run', 'dev'], {
      cwd,
      shell: process.platform === 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });

    pipeWithPrefix(child.stdout, name, color, process.stdout);
    pipeWithPrefix(child.stderr, name, color, process.stderr);

    child.on('error', (err) => {
      console.error(`[startup] Failed to start ${name} dev process:`, err.message);
      shutdownAll(1);
    });

    child.on('exit', (code, signal) => {
      if (shuttingDown) return;
      const reason = signal ? `signal ${signal}` : `exit code ${code ?? 0}`;
      console.error(`[startup] ${name} dev process exited unexpectedly (${reason}). Stopping all services...`);
      shutdownAll(code && code !== 0 ? code : 1);
    });

    children.push(child);
    return child;
  };

  const shutdownAll = (exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;

    console.log('\n[startup] Stopping backend and frontend dev processes...');
    for (const child of children) {
      killProcessTree(child);
    }

    setTimeout(() => {
      process.exit(exitCode);
    }, 300).unref();
  };

  process.on('SIGINT', () => shutdownAll(0));
  process.on('SIGTERM', () => shutdownAll(0));

  spawnService('backend', BACKEND_DIR, COLORS.cyan);
  spawnService('frontend', FRONTEND_DIR, COLORS.magenta);
}

async function runCompiledEntry({ mode, relativeTarget, envLoaded }) {
  const absoluteTarget = path.join(ROOT_DIR, relativeTarget);

  if (!fs.existsSync(path.join(BACKEND_DIR, 'node_modules'))) {
    console.error(
      '[startup] backend/node_modules not found.\n' +
        '          Please run "npm install" inside backend/ (or "npm run install:all" at root) first.'
    );
    process.exit(1);
  }

  if (!fs.existsSync(absoluteTarget)) {
    console.error(
      `[startup] Compiled backend entry not found: ${relativeTarget}\n` +
        '          Please run "npm run build" at the project root (or "npm run build" inside backend/) first.'
    );
    process.exit(1);
  }

  registerProcessGuards();

  const port = process.env.PORT || '4000';
  const inlineBotEnabled = (process.env.ENABLE_INLINE_BOT || 'false').toLowerCase() === 'true';
  const frontendBuilt = fs.existsSync(FRONTEND_INDEX_PATH);

  console.log('==========================================================');
  console.log('  ASSISTEN PLENGER — Unified Startup');
  console.log(`  Mode       : ${mode}`);
  console.log(`  Node Env   : ${process.env.NODE_ENV || 'development'}`);
  console.log(`  Env File   : ${envLoaded ? 'backend/.env (loaded)' : 'host env / defaults'}`);
  if (mode === 'all-in-one') {
    console.log(`  API Port   : ${port}`);
    console.log(
      `  Inline Bot : ${inlineBotEnabled ? 'ENABLED (Commands + Timers + Moderation + Poller)' : 'DISABLED (Run "node start.js bot" separately)'}`
    );
    console.log(
      `  Frontend   : ${frontendBuilt ? `READY (http://localhost:${port})` : 'NOT BUILT (frontend/dist missing)'}`
    );
  } else if (mode === 'bot-worker') {
    console.log('  Workers    : Discord Bot + Commands + Timers + Moderation + Notification Poller');
  }
  console.log(`  Entrypoint : ${relativeTarget}`);
  console.log('==========================================================');

  if (mode === 'all-in-one' && !frontendBuilt) {
    console.warn(
      '[startup] Frontend build not found at frontend/dist/index.html.\n' +
        '          Build it with "npm run build" inside frontend/ (or "npm run build" at root),\n' +
        '          or run development mode with "node start.js --dev".'
    );
  }

  await import(pathToFileURL(absoluteTarget).href);
}

async function main() {
  const args = process.argv.slice(2).map((arg) => arg.trim().toLowerCase());

  if (args.includes('--help') || args.includes('-h') || args.includes('help')) {
    printHelp();
    return;
  }

  const envLoaded = loadBackendEnv();

  if (args.includes('--dev') || args.includes('dev')) {
    runDevMode(envLoaded);
    return;
  }

  if (args.includes('bot') || args.includes('--bot') || args.includes('worker')) {
    await runCompiledEntry({
      mode: 'bot-worker',
      relativeTarget: path.join('backend', 'dist', 'bot', 'index.js'),
      envLoaded,
    });
    return;
  }

  await runCompiledEntry({
    mode: 'all-in-one',
    relativeTarget: path.join('backend', 'dist', 'index.js'),
    envLoaded,
  });
}

main().catch((err) => {
  console.error('[startup] Failed to boot ASSISTEN PLENGER:', err);
  process.exit(1);
});
