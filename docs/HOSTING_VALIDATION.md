# Panduan Validasi Hosting & Persiapan Test cPanel (Rumahweb)

Dokumen ini menjadi panduan verifikasi untuk **ASSISTEN PLENGER** (entrypoint `app.cjs` / `start.js`, backend Express + Discord.js, MariaDB/MySQL, dan frontend React/Vite).

---

## 1. Pilihan Topologi Deployment

### Topologi A (Direkomendasikan untuk cPanel): cPanel API/Web + VPS/Lokal Worker
- **Rumahweb cPanel (Setup Node.js App):**
  - Application Root: root repository (`F:\matiasbot` / folder repo di cPanel)
  - **Startup File:** **`app.cjs`** *(gunakan `app.cjs` — wrapper CommonJS untuk Phusion Passenger agar tidak memicu `ERR_REQUIRE_ESM` pada Node 18/20)*
  - Env penting:
    - `NODE_ENV=production`
    - `ENABLE_INLINE_BOT=false` *(wajib `false` di shared cPanel bila LVE menghentikan proses daemon 24/7)*
    - `DATABASE_POOL_LIMIT=5` *(hemat slot `max_user_connections` shared hosting)*
    - `API_URL=https://api.bot.blankboyz.xyz` (atau `https://bot.blankboyz.xyz` bila all-in-one)
    - `FRONTEND_URL=https://bot.blankboyz.xyz`
    - `APP_URL=https://bot.blankboyz.xyz`
    - `DISCORD_REDIRECT_URI=https://api.bot.blankboyz.xyz/api/v1/auth/callback`
    - `GOOGLE_REDIRECT_URI=https://api.bot.blankboyz.xyz/api/v1/stream/auth/google/callback` *(bila mengaktifkan YouTube OAuth2)*
- **Bot & Live Worker (VPS / PM2 / PC Lokal saat Live):**
  - Jalankan: `node start.js bot` (Discord Gateway + Timers + Notification Poller) dengan **MySQL Advisory Leader Lock** (`assisten_plenger_bot_runtime_leader`) sehingga tidak terjadi double-login atau polling ganda.

### Topologi B (Single-Host / VPS All-in-One)
- Build frontend & backend sekaligus (`npm run build` di root).
- Set `ENABLE_INLINE_BOT=true`, `DATABASE_POOL_LIMIT=10`, dan jalankan `node start.js` (atau `node app.cjs` via PM2/systemd).

---

## 2. Checklist Validasi cPanel (Rumahweb)

### A. Backend API, MySQL & Migrasi (`001`–`008`)
- [ ] **Setup Node.js App** tersedia di cPanel dengan Node.js LTS (20+ atau 22+).
- [ ] Startup File disetel ke **`app.cjs`**.
- [ ] Database & user MySQL telah dibuat; jalankan build & migrasi produksi tanpa `tsx`:
  ```bash
  npm run build
  npm run db:migrate:prod
  ```
- [ ] Pastikan seluruh migrasi **`001` sampai `008`** tercatat di tabel `schema_migrations`:
  - `001_initial_schema.sql`
  - `002_runtime_indexes.sql`
  - `003_dyno_management.sql`
  - `004_discord_dashboard_alignment.sql`
  - `005_stream_panel_foundation.sql`
  - `006_stream_alerts_widgets.sql`
  - `007_advanced_features.sql`
  - `008_stream_platform_connections.sql`
- [ ] Pastikan `GET /api/v1/health` mengembalikan `"status": "ok"` dan `"database": "connected"`.
- [ ] Pastikan `DATABASE_POOL_LIMIT=5` terpasang untuk shared hosting agar tidak melebihi batas koneksi MySQL.

### B. SSE Overlay & Reverse Proxy Check
- [ ] Buka `/overlay/alerts/:token` di browser dan klik **Test Alert** di `/stream/alerts`.
- [ ] Pastikan endpoint SSE (`GET /api/v1/overlays/:token/stream`) mengirim header `Content-Type: text/event-stream` dan `X-Accel-Buffering: no`, serta event alert muncul real-time tanpa tertahan buffer proxy cPanel.

### C. Validasi Proses Long-Lived (Discord Gateway & Live Worker)
- [ ] Shared hosting cPanel (LVE) umumnya membatasi proses long-lived (Discord Gateway 24/7, YouTube Live Chat poller, TikTok Live WebSocket).
- [ ] Jika `ENABLE_INLINE_BOT=true` sering ter-restart oleh LVE, set `ENABLE_INLINE_BOT=false` di cPanel (khusus REST API + Dashboard) dan jalankan worker secara terpisah di VPS/PM2 atau PC lokal saat sedang live.

### D. Vercel (Opsional — Frontend Terpisah)
- [ ] Root Directory diset ke `frontend` (`frontend/vercel.json` sudah menyediakan SPA rewrite).
- [ ] `VITE_API_URL=https://api.bot.blankboyz.xyz/api/v1` terpasang di Vercel Environment Variables.
- [ ] Custom domain `bot.blankboyz.xyz` aktif dengan HTTPS valid.

---

## 3. Checklist Keamanan Sebelum Go-Live
- [ ] `SESSION_SECRET` dan `ENCRYPTION_KEY` menggunakan string acak kriptografis minimal 32 byte (64 karakter hex) dan bukan placeholder.
- [ ] `NODE_ENV=production` aktif sehingga cookie sesi memakai `HttpOnly` + `Secure` (HTTPS).
- [ ] `DISCORD_REDIRECT_URI` dan `GOOGLE_REDIRECT_URI` cocok persis dengan konfigurasi di Discord Developer Portal & Google Cloud Console.
- [ ] Seluruh token/secret hanya berada di environment backend dan tidak pernah di-commit ke Git atau diekspos ke log/frontend.
- [ ] Backup MySQL terjadwal aktif melalui fasilitas cPanel / cron VPS.
