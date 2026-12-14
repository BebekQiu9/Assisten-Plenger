# ASSISTEN PLENGER

**ASSISTEN PLENGER** adalah platform all-in-one untuk **manajemen server Discord**, **kontrol live stream YouTube & TikTok**, **OBS Browser Overlays**, dan **Desktop Transparent Chat Overlay (Tauri v2)** dalam satu arsitektur terpadu.

---

## Fitur Utama

### 1. Discord Server Management & Automation
- **OAuth2 Login & Multi-Server Dashboard:** Kelola banyak server Discord dengan validasi role & izin channel (`ViewChannel`, `SendMessages`, `EmbedLinks`).
- **Automasi & Moderasi:** Modules Center, Custom Commands, Timers, Auto-Moderation, Welcome & Auto-Roles, Server Logging, Tickets & Forms, serta Activity Logs.
- **Notifikasi Discord & Custom Embed + Live Preview:**
  - Pengumuman **YouTube Live** otomatis (1x per sesi/video) dan notifikasi upload/RSS/Twitch/Webhook.
  - Kustomisasi **Custom Embed** (judul, deskripsi dengan variabel `{title}`, `{url}`, `{channel}`, `{platform}`, warna hex, toggle thumbnail/link/timestamp) lengkap dengan **Live Embed Preview**.

### 2. Live Stream Worker (YouTube & TikTok — Single / Multi-Platform)
- **YouTube Live Chat & Bot Moderator:**
  - Pembacaan live chat, Super Chat, Super Sticker, Membership, dan deteksi **Subscriber Baru** (`subscriptions.list` dengan baseline dedup).
  - Pemisahan identitas **Global Permanent Bot** (`YOUTUBE_BOT_REFRESH_TOKEN`) untuk balas command/timer, hapus pesan, & timeout, terpisah dari **Streamer Connected Account**.
- **TikTok Live Reader & Safe Bot Sender:**
  - Terhubung ke room TikTok Live berdasarkan `@username` dengan *auto-reconnect exponential backoff* (`5s → 15s → 30s → 60s`).
  - Membaca `chat`, `gift`, dan `follow` lalu meneruskannya ke overlay & engine Custom Commands / Chat Timers.
  - **Safe Bot Sender:** Sesi akun bot (`sessionid`) dienkripsi **AES-256-GCM**, dilindungi FIFO queue, jeda kirim minimal **3 detik**, cooldown command **15 detik**, timer minimal **3 menit** + aktivitas chat, serta *auto-pause* bila `session_expired` / `rate_limited`.

### 3. OBS Browser Overlays & Desktop Transparent Chat Overlay (Tauri v2)
- **OBS Overlays (`/stream/alerts` & `/stream/widgets`):** Alert Box kustom (template pesan, warna, font, animasi, GIF, audio SFX + volume, Custom CSS tersanitasi) dan 6 widget OBS dengan **Live Preview**.
- **Desktop Transparent Chat Overlay (`desktop-overlay/`):**
  - Aplikasi desktop ringan berbasis **Tauri v2** (WebView2 Windows) dengan jendela **transparan**, **frameless**, **always-on-top**, dan **click-through** untuk streamer 1 monitor (mode *Borderless Windowed*).
  - **Auto-Login via Overlay Token** (tersimpan lokal di `config.json` AppConfig, read-only, terpisah dari sesi login admin).
  - **Real-Time UI Customizer** dari dashboard (`/stream/desktop-chat`): ubah font, ukuran, warna, transparansi background hingga `rgba(0,0,0,0)`, auto-fade, badge `[YT]`/`[TT]`, filter platform (`all` / `youtube` / `tiktok`), hingga Custom CSS langsung tanpa restart aplikasi desktop.
  - **Global Shortcuts:** `Ctrl+Shift+L` atau `F9` (dan menu **System Tray**) untuk toggle **LOCKED** (*click-through* tembus ke game) vs **UNLOCKED** (drag, resize, ganti token).

---

## Struktur Direktori

```text
matiasbot/
├── backend/                  # Express API (/api/v1 & /api/overlay), Discord.js Bot, YouTube & TikTok Workers, MariaDB migrations
├── frontend/                 # React 19 + TypeScript + Vite + Tailwind CSS v4 (Landing Page, Dashboard, OBS & Desktop Overlays)
├── desktop-overlay/          # Aplikasi Desktop Transparent Chat Overlay berbasis Tauri v2 (Rust + TypeScript)
├── docs/                     # Dokumentasi deployment & hosting (cPanel / VPS)
├── start.js                  # Entrypoint produksi all-in-one (API + Static Frontend + Inline Discord Bot)
├── app.cjs / app.js          # Entrypoint kompatibilitas cPanel Phusion Passenger
└── .gitignore                # Aturan ignore aman (secret, node_modules, target Rust, installer)
```

---

## Panduan Instalasi & Menjalankan

### Prasyarat
- **Node.js** v20+ & **npm**
- **MariaDB / MySQL** (untuk database `assisten_plenger`)
- **Rust / Cargo** (`rustup`) + **Microsoft Edge WebView2** *(khusus jika ingin mem-build installer `.exe` Tauri di `desktop-overlay/`)*

### 1. Install Dependensi & Konfigurasi `.env`
```powershell
npm.cmd install --prefix backend
npm.cmd install --prefix frontend
```
Salin `backend/.env.example` menjadi `backend/.env` lalu isi kredensial yang dibutuhkan (`DATABASE_*`, `DISCORD_*`, `YOUTUBE_API_KEY`, `GOOGLE_*`, `SESSION_SECRET`, `ENCRYPTION_KEY`, opsional `YOUTUBE_BOT_REFRESH_TOKEN` dan `DESKTOP_OVERLAY_DOWNLOAD_URL`).

### 2. Build & Jalankan Mode Production (All-in-One)
```powershell
npm.cmd run build --prefix backend
npm.cmd run build --prefix frontend
node start.js
```
Aplikasi akan berjalan terpadu di `http://localhost:4000` (Landing Page `/`, Dashboard `/overview`, Live Stream Panel `/stream`, OBS Overlay `/overlay/...`, dan Desktop Chat Overlay `/overlay/desktop-chat?token=...`).

### 3. Menjalankan Unit Test Backend
```powershell
npm.cmd test --prefix backend
```

### 4. Menjalankan / Build Desktop Transparent Chat Overlay (Tauri v2)
```powershell
cd desktop-overlay
npm.cmd install
npm.cmd run tauri:dev      # uji coba langsung di Windows
npm.cmd run tauri:build    # build installer .exe / .msi
```
1. Buka dashboard → **Live Stream → Desktop Chat Overlay** (`/stream/desktop-chat`).
2. Klik **Copy Key** (atau **Regenerate Key** untuk membuat token baru).
3. Buka aplikasi **Assisten Plenger Overlay**, masukkan **Server URL** (mis. `https://bot.blankboyz.xyz` atau `http://localhost:4000`) dan **Overlay Token**.
4. Tekan **`Ctrl+Shift+L`** atau **`F9`** untuk mengunci jendela agar tembus klik di atas game.

---

## Catatan Keamanan Sebelum Push ke GitHub
- **JANGAN pernah meng-commit** `backend/.env`, `google.json`, `config.json` lokal, `sessionid`/cookie bot TikTok, atau `overlay_token` aktif.
- Jika token overlay atau kredensial sempat terekspos:
  - Klik **Regenerate Key** di `/stream/desktop-chat` (token lama otomatis ditolak dengan HTTP `401`).
  - Hapus/ganti sesi bot TikTok di `/stream/profile`.
  - Rotasi `SESSION_SECRET`, `ENCRYPTION_KEY`, `DISCORD_BOT_TOKEN`, dan OAuth secrets di `backend/.env`.

---

*Powered by Matias*
