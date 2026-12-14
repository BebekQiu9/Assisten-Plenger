import './style.css';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { listen } from '@tauri-apps/api/event';
import { register, unregisterAll } from '@tauri-apps/plugin-global-shortcut';
import {
  BaseDirectory,
  exists,
  mkdir,
  readTextFile,
  writeTextFile,
} from '@tauri-apps/plugin-fs';

interface OverlayLocalConfig {
  serverUrl: string;
  overlayToken: string;
}

const CONFIG_FILE = 'config.json';
const DEFAULT_SERVER_URL = 'http://localhost:4000';
const SHORTCUT_PRIMARY = 'CommandOrControl+Shift+L';
const SHORTCUT_ALT = 'F9';

let isLocked = false;
let currentConfig: OverlayLocalConfig | null = null;
let showSetup = false;

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function loadLocalConfig(): Promise<OverlayLocalConfig | null> {
  try {
    if (isTauriRuntime()) {
      const hasFile = await exists(CONFIG_FILE, { baseDir: BaseDirectory.AppConfig });
      if (!hasFile) return null;
      const raw = await readTextFile(CONFIG_FILE, { baseDir: BaseDirectory.AppConfig });
      const parsed = JSON.parse(raw) as Partial<OverlayLocalConfig>;
      if (parsed.serverUrl && parsed.overlayToken) {
        return {
          serverUrl: parsed.serverUrl.replace(/\/$/, ''),
          overlayToken: parsed.overlayToken.trim(),
        };
      }
      return null;
    }
    const raw = localStorage.getItem('ap_desktop_overlay_config');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OverlayLocalConfig>;
    if (parsed.serverUrl && parsed.overlayToken) {
      return {
        serverUrl: parsed.serverUrl.replace(/\/$/, ''),
        overlayToken: parsed.overlayToken.trim(),
      };
    }
  } catch {
    return null;
  }
  return null;
}

async function saveLocalConfig(cfg: OverlayLocalConfig): Promise<void> {
  const normalized: OverlayLocalConfig = {
    serverUrl: cfg.serverUrl.trim().replace(/\/$/, '') || DEFAULT_SERVER_URL,
    overlayToken: cfg.overlayToken.trim(),
  };
  currentConfig = normalized;

  if (isTauriRuntime()) {
    try {
      await mkdir('', { baseDir: BaseDirectory.AppConfig, recursive: true });
    } catch {
      // directory may already exist
    }
    await writeTextFile(CONFIG_FILE, JSON.stringify(normalized, null, 2), {
      baseDir: BaseDirectory.AppConfig,
    });
  } else {
    localStorage.setItem('ap_desktop_overlay_config', JSON.stringify(normalized));
  }
}

async function applyLockState(locked: boolean): Promise<void> {
  isLocked = locked;
  if (isTauriRuntime()) {
    const win = getCurrentWindow();
    await win.setIgnoreCursorEvents(locked);
  }
  const shell = document.getElementById('overlay-shell');
  if (shell) {
    shell.classList.toggle('locked', locked);
    shell.classList.toggle('unlocked', !locked);
  }
}

async function toggleLock(): Promise<void> {
  if (showSetup || !currentConfig) return;
  await applyLockState(!isLocked);
}

async function initTauriBindings(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await unregisterAll();
    await register([SHORTCUT_PRIMARY, SHORTCUT_ALT], (event) => {
      if (event.state === 'Pressed') {
        void toggleLock();
      }
    });
  } catch {
    // shortcut registration failure is non-fatal
  }

  try {
    await listen('overlay:toggle-lock', () => {
      void toggleLock();
    });
  } catch {
    // ignore
  }
}

function render(): void {
  const root = document.getElementById('app');
  if (!root) return;

  if (showSetup || !currentConfig) {
    void applyLockState(false);
    root.innerHTML = `
      <div class="setup-wrap" data-tauri-drag-region>
        <form id="setup-form" class="setup-card">
          <h1>ASSISTEN PLENGER OVERLAY</h1>
          <p>Masukkan Server URL dan Overlay Token dari Dashboard (<strong>Live Stream → Desktop Chat Overlay</strong>). Tersimpan lokal di <code>config.json</code>.</p>
          <div class="field">
            <label for="server-url">Server URL</label>
            <input id="server-url" type="url" required value="${currentConfig?.serverUrl || DEFAULT_SERVER_URL}" placeholder="https://bot.blankboyz.xyz atau http://localhost:4000" />
          </div>
          <div class="field">
            <label for="overlay-token">Overlay Token</label>
            <input id="overlay-token" type="password" required value="${currentConfig?.overlayToken || ''}" placeholder="ovl_..." />
          </div>
          <button type="submit" class="btn btn-primary">Simpan &amp; Buka Live Chat</button>
          <div class="setup-note">Shortcut Lock / Click-Through: <strong>Ctrl+Shift+L</strong> atau <strong>F9</strong></div>
        </form>
      </div>
    `;

    const form = document.getElementById('setup-form') as HTMLFormElement | null;
    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const serverInput = document.getElementById('server-url') as HTMLInputElement;
      const tokenInput = document.getElementById('overlay-token') as HTMLInputElement;
      await saveLocalConfig({
        serverUrl: serverInput.value,
        overlayToken: tokenInput.value,
      });
      showSetup = false;
      render();
    });
    return;
  }

  const targetUrl = `${currentConfig.serverUrl}/overlay/desktop-chat?token=${encodeURIComponent(
    currentConfig.overlayToken
  )}`;

  root.innerHTML = `
    <div id="overlay-shell" class="shell ${isLocked ? 'locked' : 'unlocked'}">
      <div class="drag-bar" data-tauri-drag-region>
        <div class="drag-title" data-tauri-drag-region>
          <span>●</span>
          <span>ASSISTEN PLENGER CHAT (UNLOCKED)</span>
        </div>
        <div class="drag-actions">
          <button id="btn-lock" type="button" class="btn btn-primary">Lock (Ctrl+Shift+L)</button>
          <button id="btn-settings" type="button" class="btn">Token</button>
        </div>
      </div>
      <iframe
        class="overlay-frame"
        src="${targetUrl}"
        allowtransparency="true"
        referrerpolicy="no-referrer"
      ></iframe>
    </div>
  `;

  document.getElementById('btn-lock')?.addEventListener('click', () => {
    void applyLockState(true);
  });

  document.getElementById('btn-settings')?.addEventListener('click', () => {
    showSetup = true;
    render();
  });
}

async function bootstrap(): Promise<void> {
  currentConfig = await loadLocalConfig();
  await initTauriBindings();
  render();
}

void bootstrap();
