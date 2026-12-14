import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BellRing,
  CheckCircle2,
  Layers,
  Radio,
  Server,
  Shield,
  Sparkles,
  Terminal,
  Youtube,
} from 'lucide-react';
import { API_BASE_URL, fetchAuthMe } from '../lib/api';

const FEATURES = [
  {
    icon: Youtube,
    badge: 'Auto Moderation',
    title: 'YouTube Live Moderation & Commands',
    description:
      'Balas command kustom, jalankan timer otomatis, hapus spam, dan beri timeout live chat menggunakan Akun Bot Global terpisah.',
  },
  {
    icon: Layers,
    badge: 'OBS Studio Ready',
    title: 'OBS Overlay Kustom + Live Preview',
    description:
      'Kustomisasi Alert Box (Subscriber Baru, Super Chat, Member, Donasi) & Chat Overlay dengan tema visual, GIF/SFX, serta Custom CSS aman.',
  },
  {
    icon: Server,
    badge: 'Discord Suite',
    title: 'Discord Server & Live/Upload Notif',
    description:
      'Kelola automod, welcome, custom commands, audit izin channel, dan kirim Custom Embed otomatis saat live dimulai atau video baru terbit.',
  },
  {
    icon: Radio,
    badge: 'Multi-Platform',
    title: 'Siap Ekspansi Multi-Platform',
    description:
      'Arsitektur terpisah antara Discord Dashboard dan Live Stream Panel, siap diperluas ke TikTok Live dan platform siaran lainnya.',
  },
];

const STEPS = [
  {
    step: '01',
    title: 'Masuk dengan Discord',
    detail: 'Autentikasi aman berbasis session untuk menghubungkan server Discord dan profil streamer Anda.',
  },
  {
    step: '02',
    title: 'Hubungkan YouTube & Atur Bot',
    detail: 'Tautkan channel streamer untuk deteksi subscriber baru & aktifkan Akun Bot Global sebagai moderator.',
  },
  {
    step: '03',
    title: 'Salin OBS Overlay & Go Live',
    detail: 'Uji tampilan di Live Preview, tempel URL Browser Source ke OBS Studio, dan mulai siaran tanpa ribet.',
  },
];

export function LandingPage() {
  const { data: authData } = useQuery({
    queryKey: ['auth-me'],
    queryFn: fetchAuthMe,
    retry: false,
  });

  const isAuthenticated = Boolean(authData?.authenticated);

  return (
    <div className="min-h-screen bg-[#070908] text-neutral-100 selection:bg-[#00FF00]/30 selection:text-[#00FF00]">
      {/* Subtle cyberpunk grid background (shared with DashboardLayout) */}
      <div className="pointer-events-none fixed inset-0 ap-grid-bg opacity-20" />

      {/* Top Navigation */}
      <header className="relative z-10 border-b border-emerald-950/70 bg-[#070908]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#00FF00]/40 bg-[#00FF00]/10 p-1 shadow-[0_0_18px_rgba(0,255,0,0.18)]">
              <img src="/logo.png" alt="Assisten Plenger" className="h-full w-full object-contain" />
            </span>
            <div>
              <div className="font-mono text-sm font-bold tracking-wider text-neutral-100">
                ASSISTEN <span className="text-[#00FF00]">PLENGER</span>
              </div>
              <div className="text-[10px] font-mono uppercase tracking-widest text-emerald-500/80">
                Discord &amp; Live Stream Command Center
              </div>
            </div>
          </Link>

          <div className="flex items-center gap-2.5">
            {isAuthenticated ? (
              <>
                <Link
                  to="/stream"
                  className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
                >
                  <Radio className="h-3.5 w-3.5" />
                  Live Stream Panel
                </Link>
                <Link
                  to="/overview"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#00FF00] px-4 py-2 text-xs font-bold text-neutral-950 shadow-[0_0_20px_rgba(0,255,0,0.25)] hover:bg-emerald-400"
                >
                  Buka Dashboard
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </>
            ) : (
              <>
                <Link
                  to="/overview"
                  className="hidden sm:inline-flex items-center rounded-lg border border-neutral-800 bg-neutral-950 px-3.5 py-2 text-xs font-medium text-neutral-300 hover:border-emerald-500/40 hover:text-neutral-100"
                >
                  Dashboard
                </Link>
                <a
                  href={`${API_BASE_URL}/auth/discord`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#00FF00] px-4 py-2 text-xs font-bold text-neutral-950 shadow-[0_0_20px_rgba(0,255,0,0.25)] hover:bg-emerald-400"
                >
                  Masuk dengan Discord
                  <ArrowRight className="h-3.5 w-3.5" />
                </a>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <main className="relative z-10">
        <section className="mx-auto max-w-6xl px-5 pb-16 pt-16 sm:pt-24">
          <div className="mx-auto max-w-3xl text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#2e8b57]/60 bg-[#2e8b57]/15 px-3.5 py-1 font-mono text-[11px] font-semibold text-[#00FF00]">
              <Terminal className="h-3.5 w-3.5" />
              SYSTEM ONLINE • DISCORD + YOUTUBE LIVE + OBS OVERLAY
            </div>

            <h1 className="mt-6 text-4xl font-extrabold tracking-tight text-white sm:text-5xl lg:text-6xl">
              Satu Command Center untuk{' '}
              <span className="bg-gradient-to-r from-[#00FF00] via-emerald-400 to-[#2e8b57] bg-clip-text text-transparent">
                Discord &amp; Live Stream
              </span>
            </h1>

            <p className="mx-auto mt-5 max-w-2xl text-sm leading-relaxed text-neutral-400 sm:text-base">
              Kendalikan moderasi YouTube Live otomatis, kustomisasi OBS Browser Source dengan Live Preview, dan kirim notifikasi Live &amp; Upload ke Discord secara otomatis dari satu dashboard terpadu Assisten Plenger.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              {isAuthenticated ? (
                <Link
                  to="/overview"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#00FF00] px-6 py-3 text-sm font-bold text-neutral-950 shadow-[0_0_28px_rgba(0,255,0,0.3)] transition-transform hover:scale-[1.02] hover:bg-emerald-400"
                >
                  Masuk ke Dashboard
                  <ArrowRight className="h-4 w-4" />
                </Link>
              ) : (
                <a
                  href={`${API_BASE_URL}/auth/discord`}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#00FF00] px-6 py-3 text-sm font-bold text-neutral-950 shadow-[0_0_28px_rgba(0,255,0,0.3)] transition-transform hover:scale-[1.02] hover:bg-emerald-400"
                >
                  Mulai Sekarang via Discord
                  <ArrowRight className="h-4 w-4" />
                </a>
              )}

              <Link
                to="/stream"
                className="inline-flex items-center gap-2 rounded-xl border border-[#2e8b57]/60 bg-neutral-950/90 px-6 py-3 text-sm font-semibold text-emerald-300 hover:border-[#00FF00]/60 hover:bg-[#2e8b57]/15"
              >
                <Sparkles className="h-4 w-4 text-[#00FF00]" />
                Buka Live Stream Panel
              </Link>
            </div>

            {/* Status Strip */}
            <div className="mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 font-mono text-xs text-neutral-400">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#00FF00]" />
                Akun Bot Global Terpisah
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#00FF00]" />
                Alert Subscriber &amp; Super Chat Real-Time
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#00FF00]" />
                Custom Embed Discord + Live Preview
              </span>
            </div>
          </div>
        </section>

        {/* Feature Grid */}
        <section className="mx-auto max-w-6xl px-5 py-12">
          <div className="mb-8 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="font-mono text-xs uppercase tracking-widest text-[#00FF00]">
                Fitur Unggulan
              </div>
              <h2 className="mt-1 text-2xl font-bold text-white">
                Dirancang untuk Streamer &amp; Komunitas Discord
              </h2>
            </div>
            <span className="inline-flex items-center gap-1.5 font-mono text-xs text-neutral-500">
              <Shield className="h-3.5 w-3.5 text-emerald-500" />
              Aman • Terisolasi • Siap Produksi
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {FEATURES.map((feat) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.title}
                  className="group rounded-2xl border border-neutral-800/90 bg-neutral-950/80 p-6 transition-colors hover:border-[#2e8b57]"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#2e8b57]/50 bg-[#2e8b57]/15 text-[#00FF00]">
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-emerald-300">
                      {feat.badge}
                    </span>
                  </div>
                  <h3 className="mt-4 text-base font-bold text-neutral-100 group-hover:text-[#00FF00] transition-colors">
                    {feat.title}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-neutral-400">
                    {feat.description}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Quick Setup Flow */}
        <section className="mx-auto max-w-6xl px-5 py-12">
          <div className="rounded-2xl border border-[#2e8b57]/40 bg-gradient-to-br from-neutral-950 via-[#0a130e] to-neutral-950 p-6 sm:p-8">
            <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-[#00FF00]">
              <BellRing className="h-4 w-4" />
              Alur Setup Cepat
            </div>
            <h2 className="mt-1 text-xl font-bold text-white sm:text-2xl">
              Siap Live dalam 3 Langkah Singkat
            </h2>

            <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
              {STEPS.map((item) => (
                <div
                  key={item.step}
                  className="rounded-xl border border-neutral-800 bg-black/50 p-5"
                >
                  <div className="font-mono text-lg font-extrabold text-[#00FF00]">
                    {item.step}
                  </div>
                  <h3 className="mt-2 text-sm font-bold text-neutral-100">{item.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-neutral-400">{item.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Clean Footer */}
      <footer className="relative z-10 mt-10 border-t border-emerald-950/70 bg-black/60">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-5 py-6 text-xs text-neutral-500 sm:flex-row">
          <div className="flex flex-wrap items-center justify-center gap-2 font-mono sm:justify-start">
            <span>
              © {new Date().getFullYear()} <span className="text-neutral-300">ASSISTEN PLENGER</span>
            </span>
            <span className="text-neutral-700">•</span>
            <span className="text-emerald-400 font-semibold">Powered by Matias</span>
          </div>
          <div className="flex items-center gap-4">
            <Link to="/overview" className="hover:text-[#00FF00] transition-colors">
              Discord Dashboard
            </Link>
            <Link to="/stream" className="hover:text-[#00FF00] transition-colors">
              Live Stream
            </Link>
            <Link to="/stream/alerts" className="hover:text-[#00FF00] transition-colors">
              OBS Overlay
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
