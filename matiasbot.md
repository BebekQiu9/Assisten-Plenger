# ASSISTEN PLENGER — Product Requirements Document (PRD)

- **Versi:** 1.0
- **Tanggal:** 1 Desember 2026
- **Status:** Draft rancangan awal
- **Brand/Organisasi:** BlankBoyz
- **Domain utama yang direncanakan:** https://bot.blankboyz.xyz

---

## 1. Ringkasan Produk

**ASSISTEN PLENGER** adalah platform bot dan automation multi-platform dengan dashboard web. Produk ini menggabungkan konsep:

- **Nightbot:** custom commands, timers, chat automation, moderation.
- **Botrix:** dukungan aktivitas livestream, chat integration, dan stream alerts.
- **Pingcord:** notifikasi otomatis dari platform eksternal ke Discord.
- **NotifMe:** pengelolaan notifikasi, template pesan, routing, dan custom embed.

Tujuan produk adalah menyediakan satu tempat untuk mengelola bot Discord, notifikasi sosial, livestream, dan automasi komunitas. Pengguna menghubungkan server Discord dan sumber konten, kemudian mengatur channel tujuan, format pesan, role mention, filter, serta jadwal notifikasi melalui dashboard.

Produk direncanakan sebagai aplikasi multi-server (multi-tenant), sehingga beberapa komunitas dapat menggunakan satu layanan dengan konfigurasi dan data yang terisolasi.

- **Nama produk yang digunakan pada UI:** ASSISTEN PLENGER
- **Tagline sementara:** *Your All-in-One Community & Streaming Assistant.*

---

## 2. Tujuan dan Indikator Keberhasilan

### Tujuan Utama
1. Menggabungkan fitur chat automation dan notification automation.
2. Menyediakan dashboard web yang mudah digunakan tanpa mengedit file konfigurasi.
3. Mendukung banyak Discord server dalam satu akun.
4. Memungkinkan setiap server memiliki pengaturan, integrasi, dan template sendiri.
5. Memulai deployment dengan kombinasi Vercel dan Rumahweb cPanel, dengan opsi memisahkan worker ke VPS bila diperlukan.
6. Menjaga arsitektur modular agar integrasi baru dapat ditambahkan tanpa mengubah seluruh sistem.

### Indikator Keberhasilan Awal
- Pengguna dapat login menggunakan Discord OAuth2.
- Pengguna dapat mengundang bot ke server yang dikelolanya.
- Dashboard dapat menampilkan server yang dapat dikelola pengguna.
- Pengguna dapat membuat, mengedit, menonaktifkan, dan menghapus konfigurasi notifikasi.
- Sistem dapat mengirim notifikasi uji coba ke channel Discord.
- Custom command dan timer dapat dikonfigurasi dari dashboard.
- Log aktivitas dan kegagalan dapat ditinjau.
- Data antar-server tidak dapat diakses oleh tenant lain.

---

## 3. Target Pengguna dan Akses

### Target Pengguna
- Pemilik dan administrator komunitas Discord.
- Streamer YouTube dan Twitch.
- Pengelola komunitas gaming dan roleplay.
- Moderator dan pengelola server.
- Komunitas yang membutuhkan notifikasi otomatis.

### Model Akses
- **Public multi-server:** pengguna lain dapat mengundang bot dan menghubungkan server masing-masing.
- **Private deployment** tetap dimungkinkan melalui konfigurasi.
- Setiap akun hanya dapat mengelola server yang dimiliki atau memiliki izin Discord yang sesuai.
- Hak akses dashboard mengikuti izin Discord dan role internal aplikasi.

### Role Aplikasi yang Direncanakan
- **Owner:** pemilik akun/tenant.
- **Administrator:** mengelola semua fitur dalam server.
- **Moderator:** mengelola moderation dan sebagian automasi.
- **Editor:** mengelola commands, timers, dan notifikasi.
- **Viewer:** hanya melihat konfigurasi dan log.

> Kontrol akses harus diperiksa di backend pada setiap endpoint. Menyembunyikan tombol di frontend tidak dianggap sebagai pengamanan.

---

## 4. Branding dan Desain UI/UX

- **Nama:** ASSISTEN PLENGER
- **Organisasi:** BlankBoyz
- **Domain:** `bot.blankboyz.xyz`
- **Tema:** Dark modern.

### Palet Warna
- **Background utama:** hitam pekat / charcoal.
- **Surface:** abu-abu gelap.
- **Border:** abu-abu netral.
- **Accent:** hijau.
- **Status sukses:** hijau.
- **Warning:** amber.
- **Error:** merah.

### Prinsip Desain
- Modern SaaS dashboard.
- Sidebar navigasi di desktop.
- Navigasi responsif untuk layar kecil.
- Komponen konsisten dan tidak terlalu ramai.
- Tabel, filter, pencarian, pagination, toast, modal konfirmasi.
- Empty state yang menjelaskan tindakan berikutnya.
- Form memiliki validasi dan pesan kesalahan yang jelas.
- Hindari menampilkan token bot, secret, atau kredensial dalam bentuk teks biasa.

### Navigasi Utama

**GENERAL**
- Overview
- Discord Servers
- Activity Logs

**AUTOMATION**
- Custom Commands
- Timers
- Moderation
- Stream Assistant

**NOTIFICATIONS**
- YouTube
- Twitch
- TikTok
- Instagram
- X / Twitter
- Reddit
- RSS Feeds
- GitHub
- Webhooks

**TOOLS**
- Embed Builder
- Test Notification
- Templates

**SYSTEM**
- API & Integrations
- User Management
- Settings
- Subscription / Usage *(opsional untuk fase berikutnya)*

---

## 5. Ruang Lingkup Fitur

### 5.1. Authentication dan Akun
- Login menggunakan Discord OAuth2.
- Logout dan pengelolaan sesi.
- Mengambil identitas Discord yang diperlukan.
- Menampilkan daftar server yang dapat dikelola pengguna.
- Meminta izin Discord seminimal mungkin.
- Tidak menyimpan password Discord.
- Mendukung pembatasan akses berdasarkan izin server.
- Menyediakan halaman profil dan preferensi akun.

### 5.2. Discord Server Management
- Menampilkan server yang telah dihubungkan.
- Mengundang bot melalui OAuth2 bot invite URL.
- Menampilkan status bot: online, offline, atau tidak memiliki akses.
- Memilih server aktif dari dashboard.
- Memilih channel notifikasi.
- Memeriksa apakah bot memiliki izin mengirim pesan dan embed.
- Menampilkan peringatan bila bot tidak memiliki permission yang diperlukan.
- Memungkinkan administrator menghapus koneksi server dari dashboard.

### 5.3. Overview Dashboard
Informasi yang ditampilkan:
- Total server terhubung.
- Total integrasi aktif.
- Jumlah notifikasi terkirim.
- Jumlah notifikasi gagal.
- Custom commands aktif.
- Status layanan bot.
- Aktivitas terbaru.
- Ringkasan penggunaan per server.

> Data harus berasal dari database/log aktual, bukan angka statis.

### 5.4. Notification Engine

**Fungsi umum:**
- Menerima event dari provider atau polling worker.
- Memvalidasi event dan sumbernya.
- Mencocokkan event dengan subscription yang aktif.
- Menerapkan filter dan deduplication.
- Merender template pesan.
- Mengirim pesan ke channel Discord.
- Menyimpan hasil pengiriman dan error.
- Melakukan retry terbatas untuk kegagalan sementara.
- Menghormati rate limit provider dan Discord.

**Pengaturan per subscription:**
- Server Discord.
- Channel tujuan.
- Sumber/platform.
- Akun, channel, feed, atau repository yang dipantau.
- Template embed.
- Role mention opsional.
- Filter kata kunci.
- Filter kategori event.
- Cooldown.
- Status aktif/nonaktif.
- Waktu terakhir diperiksa.
- Waktu event terakhir dikirim.

**Deduplication:**
- Setiap event memiliki external event ID atau fingerprint.
- Event yang sama tidak boleh dikirim berulang hanya karena polling ulang.
- Simpan kunci unik event sesuai provider dan subscription.
- Sediakan mekanisme replay manual yang aman untuk administrator.

### 5.5. YouTube Notifications

**Fitur:**
- Memantau channel YouTube.
- Notifikasi video baru.
- Notifikasi livestream yang akan dimulai atau sedang live bila data provider mendukung.
- Menampilkan judul, channel, thumbnail, waktu publikasi, dan tautan.
- Custom embed.
- Filter kata kunci.
- Pilihan channel Discord tujuan.

**Implementasi:**
- Gunakan YouTube Data API resmi jika diperlukan dan tersedia.
- RSS YouTube dapat menjadi opsi untuk deteksi upload sederhana.
- Live status dan data tambahan bergantung pada API dan batas kuota.
- Jangan menjanjikan deteksi instan jika sumber data menggunakan polling.
- Simpan API key di environment variable, bukan frontend.

### 5.6. Twitch Notifications dan Stream Assistant

**Fitur:**
- Memantau channel Twitch.
- Notifikasi ketika streamer mulai live.
- Notifikasi ketika stream berakhir bila event tersedia.
- Menampilkan judul stream, kategori/game, thumbnail, dan tautan.
- Custom embed dan role mention.
- Pengaturan per server dan channel.

**Implementasi:**
- Integrasi Twitch API dan EventSub sesuai ketentuan Twitch.
- OAuth dan token dikelola di backend.
- Validasi signature webhook/EventSub.
- Jika shared hosting tidak mendukung endpoint/webhook atau worker persisten secara andal, gunakan worker terpisah.

### 5.7. RSS Feeds

**Fitur:**
- Menambahkan URL RSS/Atom.
- Mengatur interval pemeriksaan.
- Notifikasi item baru.
- Filter berdasarkan kata kunci.
- Custom title, description, author, thumbnail, dan link jika tersedia.
- Mengatur channel tujuan.
- Mencegah item yang sama terkirim berulang.
- Menangani feed yang tidak valid atau sementara tidak tersedia.

**Keamanan:**
- Validasi URL dan cegah SSRF.
- Batasi protokol ke HTTP/HTTPS.
- Blokir alamat IP private, localhost, link-local, dan metadata service.
- Terapkan timeout, batas ukuran response, dan batas redirect.

### 5.8. Reddit Notifications
Fitur yang direncanakan:
- Memantau subreddit atau feed yang diizinkan.
- Notifikasi post baru.
- Filter kata kunci/flair bila data tersedia.
- Embed berisi judul, author, subreddit, thumbnail opsional, dan link.
- Mengikuti Reddit API terms, OAuth, rate limit, dan kebijakan data terbaru.

### 5.9. GitHub Notifications
- Memantau repository publik atau repository yang diotorisasi.
- Notifikasi release baru.
- Notifikasi issue/pull request tertentu sebagai fitur lanjutan.
- Embed berisi repository, tag, judul release, dan link.
- Menggunakan GitHub API/webhook sesuai kebutuhan.
- Token harus disimpan terenkripsi atau sebagai secret backend.

### 5.10. X / Twitter, TikTok, dan Instagram

**Fitur target:**
- Update post/video baru dari akun yang dipantau.
- Custom embed atau pesan ringkas.
- Filter dan channel tujuan.

**Catatan penting:**
- Akses API resmi dapat memerlukan persetujuan, paket berbayar, atau izin khusus.
- Ketersediaan data dan event dapat berubah berdasarkan kebijakan platform.
- Jangan mengandalkan scraping yang melanggar ketentuan layanan.
- Integrasi ini harus dianggap opsional sampai akses API dan biaya dapat dipastikan.
- Dashboard harus menampilkan status integrasi: tersedia, memerlukan kredensial, terbatas, atau belum didukung.

### 5.11. Webhook Notifications
- Menyediakan endpoint webhook untuk sumber eksternal.
- Mendukung secret per webhook.
- Validasi signature atau shared secret.
- Memetakan payload ke template Discord.
- Rate limit per webhook.
- Log request tanpa menyimpan data rahasia.
- Pengguna dapat membuat beberapa webhook per server.

### 5.12. Custom Commands

**Konsep:**
- Pengguna membuat command seperti `!discord`, `!rules`, `!website`, `!social`.
- Setiap command mempunyai trigger, response, permission, cooldown, dan status.
- Command dapat memiliki response teks dan variabel yang didukung.
- Per-server configuration.
- Mendukung command publik dan moderator-only.

**Contoh:**
- Trigger: `!discord` → Response: `Join komunitas kami: https://discord.gg/example`
- Trigger: `!website` → Response: `Website resmi: https://blankboyz.xyz`

**Fitur lanjutan:**
- Alias command.
- Random response.
- Role restriction.
- User cooldown dan global cooldown.
- Counter sederhana.
- Command usage statistics.

### 5.13. Timers
- Pesan otomatis berdasarkan interval.
- Memilih channel/platform yang didukung.
- Minimal jumlah pesan/chat activity sebelum timer berjalan, jika sumber mendukung.
- Mengatur interval dan status.
- Randomisasi urutan timer.
- Mencegah spam dengan batas minimum interval.
- Preview pesan.

### 5.14. Moderation

**Fitur target:**
- Anti-spam.
- Link filter.
- Blocked words.
- Caps filter.
- Flood protection.
- Warning system.
- Timeout/kick/ban hanya pada platform yang menyediakan izin dan API resmi.
- Log tindakan moderator.

**Batasan:**
- Moderasi Twitch/YouTube dan Discord memiliki API, permission, dan perilaku berbeda.
- Jangan menyamakan satu konfigurasi moderation dengan kemampuan identik di semua platform.
- Setiap platform harus memiliki capability matrix.
- Aksi moderasi yang berdampak pada pengguna harus memiliki audit log.

### 5.15. Stream Assistant
- Status live.
- Chat integration untuk platform yang didukung.
- Event alerts.
- Custom response.
- Stream commands.
- Integrasi event follow/subscription/donation hanya jika API/platform dan izin akun mendukung.
- Dashboard status koneksi.
- Reconnect dan token refresh.
- Log event.

### 5.16. Embed Builder
- Judul, deskripsi, URL, warna embed.
- Thumbnail, image, author, footer, timestamp.
- Field name/value/inline.
- Preview dan test send.
- Template tersimpan.
- Variabel dinamis yang diizinkan.

> Semua input harus disanitasi dan panjang field mengikuti batas Discord API.

### 5.17. Activity Logs
- Timestamp, server, integrasi, event, channel tujuan.
- Status pengiriman, error ringkas, external event ID.
- Filter berdasarkan tanggal, server, provider, dan status.
- Pagination dan retensi log yang dapat dikonfigurasi.

> Jangan menyimpan access token, bot token, client secret, atau data pribadi yang tidak diperlukan ke log.

### 5.18. Settings
- Profil pengguna, preferensi bahasa, zona waktu.
- Pengaturan server dan notifikasi.
- API credentials, status worker, retensi log.
- Pengaturan keamanan dan penghapusan koneksi/integrasi.

### 5.19. API
- API internal untuk dashboard.
- Authentication berbasis sesi/token yang aman.
- Permission check per server.
- Rate limiting dan request validation.
- Versioning, misalnya `/api/v1`.
- Dokumentasi endpoint.
- Webhook API untuk integrasi eksternal.
- API key hanya ditampilkan saat dibuat dan disimpan dalam bentuk hash bila memungkinkan.

---

## 6. Arsitektur Teknis

### Rekomendasi Stack

**Frontend:**
- React + TypeScript + Vite
- Tailwind CSS
- Komponen UI yang konsisten
- React Router
- TanStack Query atau solusi data-fetching sejenis

**Backend:**
- Node.js versi LTS yang didukung hosting
- Express atau Fastify
- TypeScript
- Discord.js
- REST API
- WebSocket/Socket.IO hanya bila dibutuhkan
- Validasi schema menggunakan Zod atau library setara

**Database:**
- MySQL/MariaDB yang tersedia di Rumahweb
- Migration tool
- Index untuk query yang sering digunakan
- Foreign key dan unique constraints
- Backup database terjadwal melalui fasilitas hosting

**Queue / Worker:**
- Worker terpisah dari request web.
- Queue untuk event notifikasi, retry, dan polling.
- Shared hosting mungkin tidak menyediakan Redis atau proses worker permanen.
- Untuk tahap awal dapat menggunakan tabel queue MySQL dengan polling terbatas jika sesuai batas hosting.
- Untuk skala produksi, gunakan Redis/queue dan worker pada VPS atau layanan worker yang persisten.

### Pembagian Deployment

**A. Vercel**
- Frontend dashboard, static assets, client-side routing.
- Environment variable untuk URL API publik.
- Jangan menyimpan bot token, OAuth client secret, atau database password di frontend.
- Hindari menjalankan Discord Gateway di Vercel Functions.

**B. Rumahweb cPanel**
- Backend API Node.js, endpoint OAuth callback, endpoint webhook bila didukung, akses MySQL.
- Bot Discord/worker hanya jika kebijakan hosting mengizinkan proses persisten.
- Pastikan proses tidak bergantung pada terminal SSH yang harus tetap terbuka.

**C. Worker Alternatif**
Jika cPanel menghentikan proses bot:
- Pindahkan bot Discord Gateway dan notification worker ke VPS/worker hosting.
- Backend API dan dashboard tetap di cPanel/Vercel.
- Worker berkomunikasi dengan backend/database melalui koneksi yang aman.
- Jangan menjalankan dua instance bot dengan token yang sama tanpa rancangan sharding/leader election.

### Domain
- `bot.blankboyz.xyz` — dashboard frontend di Vercel.
- `api.bot.blankboyz.xyz` — backend API di cPanel (opsi yang disarankan).
- `status.bot.blankboyz.xyz` — status page opsional.

DNS dan SSL harus dikonfigurasi sesuai target deployment.

> **Catatan domain:** Pengguna sebelumnya menyebut kemungkinan menggunakan `bot.blankboyz.xyz`. Rancangan ini mengasumsikan domain tersebut untuk dashboard dan `api.bot.blankboyz.xyz` untuk API, tetapi subdomain dapat diubah sebelum deployment.

---

## 7. Rancangan Database Awal

### Daftar Tabel Inti

| Tabel | Kolom Utama |
| --- | --- |
| `users` | `id`, `discord_id` (unique), `username`, `global_name`, `avatar`, `email` (nullable), `created_at`, `updated_at` |
| `servers` | `id`, `discord_guild_id` (unique), `name`, `icon`, `owner_discord_id`, `bot_present`, `created_at`, `updated_at` |
| `server_memberships` | `id`, `user_id`, `server_id`, `permission_snapshot`, `created_at`, `updated_at` |
| `integrations` | `id`, `server_id`, `provider`, `display_name`, `encrypted_credentials` (nullable), `status`, `settings_json`, `created_at`, `updated_at` |
| `notification_subscriptions` | `id`, `server_id`, `integration_id`, `destination_channel_id`, `event_type`, `template_id`, `filters_json`, `cooldown_seconds`, `enabled`, `created_at`, `updated_at` |
| `notification_events` | `id`, `subscription_id`, `provider_event_id`, `fingerprint`, `payload_json`, `occurred_at`, `created_at` |
| `notification_deliveries` | `id`, `event_id`, `destination_channel_id`, `status`, `attempts`, `error_code`, `sent_at`, `created_at` |
| `embed_templates` | `id`, `server_id`, `name`, `template_json`, `created_at`, `updated_at` |
| `custom_commands` | `id`, `server_id`, `trigger`, `response`, `permission_level`, `cooldown_seconds`, `enabled`, `created_at`, `updated_at` |
| `timers` | `id`, `server_id`, `destination_channel_id`, `message`, `interval_seconds`, `enabled`, `last_sent_at`, `created_at`, `updated_at` |
| `moderation_rules` | `id`, `server_id`, `platform`, `rule_type`, `configuration_json`, `enabled`, `created_at`, `updated_at` |
| `activity_logs` | `id`, `server_id`, `actor_user_id`, `action`, `category`, `metadata_json`, `created_at` |
| `api_keys` | `id`, `server_id`, `name`, `key_hash`, `last_used_at`, `expires_at`, `created_at` |

### Catatan Database
- Gunakan `BIGINT` atau `VARCHAR` yang sesuai untuk Discord snowflake IDs; jangan menyimpan ID Discord sebagai integer 32-bit.
- Tambahkan index pada foreign key, `server_id`, `provider`, `status`, dan `created_at`.
- Gunakan unique constraint untuk mencegah event duplikat.
- Credentials harus dienkripsi saat disimpan bila memang harus disimpan.
- Jangan menyimpan bot token di tabel konfigurasi biasa.
- Struktur final harus disesuaikan melalui migration dan pengujian.

---

## 8. Keamanan dan Privasi

### Persyaratan Keamanan
- HTTPS untuk semua domain.
- OAuth state validation dan proteksi CSRF.
- Session cookie `HttpOnly`, `Secure`, dan `SameSite` yang sesuai.
- Validasi input di backend.
- Rate limiting pada login, API, dan webhook.
- Proteksi SQL injection melalui parameterized query/ORM.
- Proteksi XSS pada output dashboard.
- Validasi permission Discord di backend.
- Secret disimpan dalam environment variables atau secret manager.
- Credential provider dienkripsi saat disimpan.
- Rotasi token dan penanganan token revoked.
- Audit log untuk tindakan administratif.
- Validasi URL untuk mencegah SSRF.
- CORS hanya mengizinkan domain dashboard yang ditentukan.
- Batasi ukuran payload dan file.
- Jangan mengembalikan secret ke frontend setelah disimpan.
- Sediakan proses revoke dan disconnect integration.

### Privasi
- Ambil data seminimal mungkin.
- Jelaskan data apa yang diproses.
- Sediakan penghapusan akun/koneksi sesuai kebijakan produk.
- Tetapkan masa retensi log.
- Jangan menggunakan data komunitas untuk tujuan lain tanpa dasar dan pemberitahuan yang sesuai.

---

## 9. Keterbatasan dan Risiko

1. **Shared cPanel:** Shared hosting mungkin menghentikan proses Node.js yang berjalan terus-menerus, membatasi WebSocket, cron, memory, CPU, atau koneksi keluar. Kemampuan Setup Node.js App tidak otomatis berarti Discord Gateway worker dapat berjalan 24/7.
2. **Vercel:** Vercel cocok untuk frontend dan fungsi request singkat, bukan untuk proses Discord Gateway yang harus terus terhubung.
3. **API pihak ketiga:** YouTube, Twitch, Reddit, GitHub, X, Instagram, dan TikTok memiliki kebijakan, rate limit, OAuth, kuota, dan ketersediaan API yang berbeda.
4. **Social media:** Integrasi X, Instagram, dan TikTok mungkin memerlukan akses developer berbayar/terbatas. Jangan menjanjikan dukungan penuh sebelum API dan hak akses diverifikasi.
5. **Livestream events:** Follow, subscriber, donation, dan event lainnya hanya dapat diintegrasikan jika platform menyediakan API/event yang sesuai dan pengguna memberi otorisasi.
6. **Discord:** Bot harus memiliki permission yang diperlukan. Rate limit dan batas embed harus dipatuhi.
7. **Reliability:** Sistem perlu retry, deduplication, monitoring, dan pemulihan setelah restart.
8. **Biaya:** API provider, domain, hosting, VPS, dan database dapat menimbulkan biaya. MVP sebaiknya memprioritaskan layanan gratis atau berbiaya rendah yang sah.

---

## 10. MVP dan Prioritas Pengembangan

### Phase 0 — Validasi Hosting
*Prioritas: wajib sebelum coding penuh.*
- Pastikan Node.js App tersedia.
- Periksa versi Node.js yang didukung.
- Uji aplikasi Express sederhana.
- Uji koneksi MySQL.
- Uji apakah proses background dapat bertahan setelah terminal ditutup.
- Uji koneksi Discord Gateway dalam periode yang cukup.
- Periksa kebijakan Rumahweb tentang bot/daemon/worker.
- Uji cron dan outbound HTTPS.
- Putuskan apakah worker harus dipisahkan ke VPS.

### Phase 1 — Foundation
- Setup repository.
- Setup frontend React + TypeScript.
- Setup backend Node.js + TypeScript.
- Setup MySQL dan migration.
- Discord OAuth2.
- Discord bot login.
- Server management.
- Dashboard overview.
- Activity logs dasar.
- Deployment Vercel dan cPanel.

### Phase 2 — Notification MVP
- RSS feeds.
- YouTube upload notifications.
- Twitch live notifications jika API siap.
- Discord channel selector.
- Custom embed sederhana.
- Test notification.
- Deduplication.
- Delivery logs dan retry.

### Phase 3 — Chat Automation
- Custom commands.
- Timers.
- Cooldown.
- Role/permission restriction.
- Moderation dasar untuk Discord.
- Audit logs.

### Phase 4 — Stream Assistant
- Twitch chat integration.
- YouTube live chat jika API dan kuota memungkinkan.
- Stream status.
- Event alerts.
- Custom stream responses.

### Phase 5 — Advanced Integrations
- Reddit & GitHub.
- X/Twitter jika akses API tersedia.
- Instagram/TikTok jika akses resmi tersedia.
- Advanced filters.
- Webhook builder.
- Template marketplace (opsional).

### Phase 6 — Scale and Public Release
- Multi-tenant hardening & usage quotas.
- Worker queue terpisah.
- Monitoring, alerting, dan backup/restore test.
- Documentation & public onboarding.
- Terms of Service dan Privacy Policy.
- Abuse prevention dan rate limits.

---

## 11. Kriteria Penerimaan MVP

MVP dianggap siap untuk pengujian jika:
- [ ] Pengguna dapat login dengan Discord OAuth2.
- [ ] Pengguna dapat melihat server yang memenuhi syarat.
- [ ] Bot dapat diundang dan statusnya dapat diperiksa.
- [ ] Pengguna dapat memilih channel Discord.
- [ ] Pengguna dapat membuat RSS subscription.
- [ ] RSS item baru dapat dikirim sebagai Discord embed.
- [ ] Event duplikat tidak terkirim dua kali.
- [ ] Pengguna dapat mengaktifkan dan menonaktifkan subscription.
- [ ] Pengguna dapat menguji embed.
- [ ] Log sukses dan gagal tersimpan.
- [ ] Pengguna tidak dapat mengakses konfigurasi server lain tanpa izin.
- [ ] Secret tidak terlihat di browser atau log.
- [ ] Aplikasi dapat pulih dengan benar setelah restart.
- [ ] Batas hosting dan status worker telah divalidasi.

---

## 12. Struktur Repository yang Direkomendasikan

```text
assisten-plenger/
|-- frontend/
|   |-- public/
|   |-- src/
|       |-- app/
|       |-- components/
|       |-- layouts/
|       |-- pages/
|       |-- features/
|       |   |-- auth/
|       |   |-- dashboard/
|       |   |-- servers/
|       |   |-- notifications/
|       |   |-- commands/
|       |   |-- timers/
|       |   |-- moderation/
|       |   |-- integrations/
|       |-- hooks/
|       |-- lib/
|       |-- services/
|       |-- styles/
|   |-- package.json
|
|-- backend/
|   |-- src/
|       |-- config/
|       |-- api/
|       |   |-- routes/
|       |   |-- controllers/
|       |   |-- middleware/
|       |   |-- validators/
|       |-- auth/
|       |-- bot/
|       |   |-- client/
|       |   |-- events/
|       |   |-- commands/
|       |   |-- handlers/
|       |-- integrations/
|       |   |-- youtube/
|       |   |-- twitch/
|       |   |-- rss/
|       |   |-- reddit/
|       |   |-- github/
|       |   |-- webhooks/
|       |-- notifications/
|       |   |-- dispatcher/
|       |   |-- templates/
|       |   |-- deduplication/
|       |   |-- retry/
|       |-- workers/
|       |-- database/
|       |   |-- migrations/
|       |   |-- models/
|       |-- services/
|       |-- utils/
|       |-- tests/
|   |-- package.json
|
|-- docs/
|   |-- PRD.md
|   |-- API.md
|   |-- DEPLOYMENT.md
|   |-- DATABASE.md
|
|-- .gitignore
|-- README.md
```

**Catatan:**
- Struktur ini adalah rancangan logis; implementasi dapat disederhanakan untuk MVP.
- Jangan memaksa semua modul dibuat sekaligus.
- Pisahkan bot process dan API process jika hosting memerlukan konfigurasi start command berbeda.
- Tambahkan test untuk permission, deduplication, dan notification delivery.

---

## 13. Environment Variables

Contoh nama variabel (nilai rahasia tidak boleh dimasukkan ke repository):

```env
NODE_ENV=
PORT=
APP_URL=https://bot.blankboyz.xyz
API_URL=https://api.bot.blankboyz.xyz
FRONTEND_URL=https://bot.blankboyz.xyz

DATABASE_HOST=
DATABASE_PORT=
DATABASE_NAME=
DATABASE_USER=
DATABASE_PASSWORD=

DISCORD_CLIENT_ID=
DISCORD_CLIENT_SECRET=
DISCORD_BOT_TOKEN=
DISCORD_REDIRECT_URI=

YOUTUBE_API_KEY=

TWITCH_CLIENT_ID=
TWITCH_CLIENT_SECRET=
TWITCH_REDIRECT_URI=

SESSION_SECRET=
ENCRYPTION_KEY=
```

> Contoh ini hanya daftar nama variabel. Nilai aktual harus dibuat sendiri dan disimpan melalui environment configuration di hosting. Jangan pernah memasukkan file `.env` ke Git.

---

## 14. Domain dan Deployment Plan

### Rencana Domain
- `bot.blankboyz.xyz` → Vercel frontend.
- `api.bot.blankboyz.xyz` → Rumahweb cPanel backend.
- `status.bot.blankboyz.xyz` → status page opsional.

### Urutan Deployment
1. Buat repository Git.
2. Buat aplikasi frontend.
3. Deploy frontend ke Vercel.
4. Hubungkan `bot.blankboyz.xyz` ke Vercel melalui DNS.
5. Buat backend Node.js App di cPanel.
6. Konfigurasikan environment variables backend.
7. Buat database dan user MySQL.
8. Jalankan migration.
9. Hubungkan `api.bot.blankboyz.xyz` ke backend.
10. Aktifkan SSL untuk kedua subdomain.
11. Konfigurasikan Discord OAuth redirect URI.
12. Konfigurasikan CORS dan cookie/session.
13. Uji endpoint API dan login.
14. Uji Discord bot Gateway dan worker.
15. Jika worker tidak stabil di cPanel, deploy worker ke VPS terpisah.

> Jangan menganggap deployment selesai hanya karena halaman dashboard dapat dibuka. Bot Gateway, scheduler, queue, webhook, dan notification delivery harus diuji secara terpisah.

---

## 15. Keputusan yang Masih Terbuka

### Keputusan yang Perlu Ditetapkan Sebelum Implementasi
- Apakah produk public multi-server atau private saja pada rilis pertama.
- Bahasa dashboard: Indonesia, English, atau keduanya.
- Apakah nama domain API menggunakan `api.bot.blankboyz.xyz`.
- Apakah Rumahweb mengizinkan proses Discord Gateway 24/7.
- Apakah worker akan tetap di cPanel atau dipisahkan ke VPS.
- Provider mana yang masuk MVP.
- Apakah perlu sistem paket/limit penggunaan.
- Retensi log dan kebijakan privasi.
- Apakah akun dapat memiliki beberapa server dengan role internal.

### Rekomendasi Default
- Public multi-server.
- Dashboard bilingual Indonesia/English, dengan default English atau pilihan pengguna.
- `bot.blankboyz.xyz` untuk frontend dan `api.bot.blankboyz.xyz` untuk backend.
- **MVP:** Discord OAuth, server management, RSS, YouTube upload, Twitch live (jika akses API siap), embed builder, logs.
- Worker hosting divalidasi sebelum memilih lokasi produksi.

---

## 16. Penutup

ASSISTEN PLENGER dirancang sebagai platform modular untuk menggabungkan Discord automation, livestream assistant, dan social notification dalam satu dashboard.

Prioritas pertama bukan membangun semua integrasi sekaligus, melainkan memastikan fondasi autentikasi, multi-server permission, database, bot Discord, notification engine, dan deployment berjalan stabil.

Kombinasi Vercel + Rumahweb cPanel merupakan rencana awal yang layak untuk diuji. Namun proses bot Discord yang membutuhkan koneksi persisten harus ditempatkan pada lingkungan yang secara eksplisit mendukung proses tersebut. Jika shared hosting tidak memenuhi kebutuhan, worker dapat dipisahkan tanpa harus memindahkan frontend atau membangun ulang seluruh aplikasi.

Dokumen ini merupakan PRD awal dan dapat diperbarui setelah validasi hosting, API provider, dan keputusan produk final.
