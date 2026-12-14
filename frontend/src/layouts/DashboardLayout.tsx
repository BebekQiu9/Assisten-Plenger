import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AtSign,
  BarChart3,
  Bell,
  Blocks,
  Bot,
  Camera,
  Clock,
  Code2,
  FileText,
  Film,
  Github,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareCode,
  Monitor,
  Radio,
  Rss,
  ScrollText,
  Send,
  Server,
  Settings,
  Shield,
  ShieldAlert,
  UserPlus,
  Users,
  Webhook,
  X,
  Youtube,
} from 'lucide-react';
import { API_BASE_URL, fetchAuthMe, logoutUser } from '../lib/api';
import { useActiveServer } from '../lib/serverContext';

interface NavGroup {
  label: string;
  items: {
    to: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string;
  }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'GENERAL',
    items: [
      { to: '/overview', label: 'Overview', icon: LayoutDashboard },
      { to: '/stats', label: 'Server Stats', icon: BarChart3 },
      { to: '/modules', label: 'Modules', icon: Blocks },
      { to: '/servers', label: 'Discord Servers', icon: Server },
      { to: '/logs', label: 'Activity Logs', icon: Activity },
    ],
  },
  {
    label: 'AUTOMATION',
    items: [
      { to: '/welcome', label: 'Welcome & Auto-Role', icon: UserPlus },
      { to: '/commands', label: 'Custom Commands', icon: MessageSquareCode },
      { to: '/timers', label: 'Timers', icon: Clock },
      { to: '/moderation', label: 'Moderation', icon: Shield },
      { to: '/server-logging', label: 'Server Logging', icon: ScrollText },
      { to: '/engagement', label: 'Tickets & Forms', icon: FileText },
    ],
  },
  {
    label: 'NOTIFICATIONS',
    items: [
      { to: '/notifications/youtube', label: 'YouTube', icon: Youtube },
      { to: '/notifications/twitch', label: 'Twitch', icon: Radio },
      { to: '/notifications/tiktok', label: 'TikTok', icon: Film, badge: 'Opt' },
      { to: '/notifications/instagram', label: 'Instagram', icon: Camera, badge: 'Opt' },
      { to: '/notifications/twitter', label: 'X / Twitter', icon: AtSign, badge: 'Opt' },
      { to: '/notifications/reddit', label: 'Reddit', icon: Bell },
      { to: '/notifications/rss', label: 'RSS Feeds', icon: Rss },
      { to: '/notifications/github', label: 'GitHub', icon: Github },
      { to: '/notifications/webhooks', label: 'Webhooks', icon: Webhook },
    ],
  },
  {
    label: 'TOOLS',
    items: [
      { to: '/tools/embed-builder', label: 'Embed Builder', icon: Code2 },
      { to: '/tools/test-notification', label: 'Test Notification', icon: Send },
      { to: '/tools/templates', label: 'Templates', icon: FileText },
    ],
  },
  {
    label: 'SYSTEM',
    items: [
      { to: '/system/integrations', label: 'API & Integrations', icon: KeyRound },
      { to: '/system/users', label: 'User Management', icon: Users },
      { to: '/system/settings', label: 'Settings', icon: Settings },
    ],
  },
];

const STREAM_NAV_GROUPS: NavGroup[] = [
  {
    label: 'LIVE STREAM',
    items: [
      { to: '/stream', label: 'Stream Overview', icon: Radio },
      { to: '/stream/alerts', label: 'Alerts', icon: Bell },
      { to: '/stream/widgets', label: 'Widgets', icon: Blocks },
      { to: '/stream/desktop-chat', label: 'Desktop Chat Overlay', icon: Monitor },
      { to: '/stream/bot', label: 'Chat Bot', icon: Bot },
      { to: '/stream/loyalty', label: 'Loyalty & Mini-Games', icon: KeyRound },
      { to: '/stream/profile', label: 'Stream Profile', icon: Users },
    ],
  },
];

export function DashboardLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { servers, activeServerId, setActiveServerId } = useActiveServer();
  const isStreamArea = location.pathname.startsWith('/stream');
  const activeNavGroups = isStreamArea ? STREAM_NAV_GROUPS : NAV_GROUPS;

  const authError = searchParams.get('authError');
  const authMessage = searchParams.get('authMessage');

  const dismissAuthError = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('authError');
    next.delete('authMessage');
    setSearchParams(next, { replace: true });
  };

  const { data: authData } = useQuery({
    queryKey: ['auth-me'],
    queryFn: fetchAuthMe,
    retry: false,
  });

  const logoutMutation = useMutation({
    mutationFn: logoutUser,
    onSuccess: () => {
      try {
        localStorage.removeItem('assisten_plenger_active_server_id');
      } catch {
        // ignore storage errors
      }
      queryClient.clear();
    },
  });

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#080c0a] border-r border-emerald-950/80">
      <div className="flex items-center justify-between px-4 py-4 border-b border-emerald-950/80">
        <Link to="/" className="flex items-center gap-2.5 group">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#00FF00]/10 border border-[#00FF00]/40 p-1 shadow-[0_0_16px_rgba(0,255,0,0.16)]">
            <img src="/logo.png" alt="Assisten Plenger" className="h-full w-full object-contain" />
          </div>
          <div>
            <div className="font-mono text-sm font-bold tracking-wider text-neutral-100">
              ASSISTEN <span className="text-[#00FF00]">PLENGER</span>
            </div>
            <div className="text-[10px] font-mono uppercase tracking-widest text-emerald-500/80">
              Command Center
            </div>
          </div>
        </Link>
        <button
          type="button"
          className="lg:hidden rounded-md p-1.5 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100"
          onClick={() => setMobileOpen(false)}
          aria-label="Close sidebar"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Product Area Switcher (Discord Dashboard vs Live Stream Panel) */}
      <div className="px-3 pt-3">
        <div className="grid grid-cols-2 gap-1 rounded-lg border border-emerald-950/90 bg-[#0c120f] p-1">
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              if (isStreamArea) navigate('/overview');
            }}
            className={`rounded-md px-2 py-1.5 text-xs font-bold transition-colors ${
              !isStreamArea
                ? 'bg-[#00FF00] text-neutral-950 shadow-[0_0_12px_rgba(0,255,0,0.22)]'
                : 'text-neutral-400 hover:text-neutral-100'
            }`}
          >
            Discord
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              if (!isStreamArea) navigate('/stream');
            }}
            className={`rounded-md px-2 py-1.5 text-xs font-bold transition-colors ${
              isStreamArea
                ? 'bg-[#00FF00] text-neutral-950 shadow-[0_0_12px_rgba(0,255,0,0.22)]'
                : 'text-neutral-400 hover:text-neutral-100'
            }`}
          >
            Live Stream
          </button>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {activeNavGroups.map((group) => (
          <div key={group.label}>
            <div className="px-2.5 mb-1.5 text-[11px] font-semibold tracking-wider text-neutral-500">
              {group.label}
            </div>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.to === '/overview' || item.to === '/stream'}
                      onClick={() => setMobileOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors ${
                          isActive
                            ? 'bg-[#2e8b57]/20 text-[#00FF00] font-medium border border-[#2e8b57]/60 shadow-[inset_0_0_12px_rgba(0,255,0,0.06)]'
                            : 'text-neutral-400 hover:bg-[#0e1511] hover:text-neutral-100 border border-transparent'
                        }`
                      }
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.badge && (
                        <span className="rounded bg-neutral-800 px-1.5 py-0.5 text-[10px] font-medium text-neutral-400">
                          {item.badge}
                        </span>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-emerald-950/80 space-y-2.5">
        {authData?.authenticated && authData.user ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-950/90 bg-[#0c120f] px-3 py-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-neutral-100 truncate">
                {authData.user.globalName || authData.user.username}
              </div>
              <div className="text-[11px] text-neutral-500 truncate">
                @{authData.user.username}
              </div>
            </div>
            <button
              type="button"
              onClick={() => logoutMutation.mutate()}
              disabled={logoutMutation.isPending}
              className="rounded-md p-1.5 text-neutral-400 hover:bg-neutral-800 hover:text-red-400 transition-colors"
              title="Logout"
              aria-label="Logout"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <a
            href={`${API_BASE_URL}/auth/discord`}
            className="ap-glow-btn flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-bold"
          >
            Login with Discord
          </a>
        )}
        <div className="text-center font-mono text-[10px] tracking-wider text-neutral-500">
          Powered by <span className="text-emerald-400">Matias</span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="relative min-h-screen flex bg-[#070908] text-neutral-100">
      <div className="pointer-events-none fixed inset-0 ap-grid-bg opacity-15" />
      {/* Desktop Sidebar */}
      <aside className="relative z-10 hidden lg:block lg:w-64 lg:shrink-0">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/75" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Content */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-emerald-950/80 bg-[#070908]/85 backdrop-blur-md px-4 py-3 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="lg:hidden rounded-md p-1.5 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100"
              onClick={() => setMobileOpen(true)}
              aria-label="Open sidebar"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="text-xs text-neutral-400 hidden md:inline">
              Your All-in-One Community &amp; Streaming Assistant
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {servers.length > 0 && (
              <div className="flex items-center gap-2">
                <Server className="h-3.5 w-3.5 text-emerald-400 hidden sm:block" />
                <select
                  aria-label="Pilih server aktif"
                  value={activeServerId ?? ''}
                  onChange={(e) => setActiveServerId(Number(e.target.value))}
                  className="max-w-[200px] truncate rounded-lg border border-neutral-800 bg-neutral-900 px-2.5 py-1.5 text-xs font-medium text-neutral-200 focus:border-emerald-500 focus:outline-none"
                >
                  {servers.map((srv) => (
                    <option key={srv.id} value={srv.id}>
                      {srv.name} ({srv.role})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-800 bg-neutral-900 px-3 py-1 text-xs text-neutral-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              bot.blankboyz.xyz
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8 max-w-7xl w-full mx-auto space-y-5">
          {authError && (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="h-5 w-5 shrink-0 text-red-400 mt-0.5" />
                <div>
                  <div className="font-semibold">Autentikasi Discord Gagal ({authError})</div>
                  <p className="mt-0.5 text-xs text-red-200/80">
                    {authMessage || 'Terjadi kendala saat menyelesaikan OAuth2 callback. Periksa konfigurasi dan log backend.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={dismissAuthError}
                className="rounded p-1 text-red-300 hover:bg-red-500/20"
                aria-label="Tutup pesan error"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          <Outlet />
        </main>
      </div>
    </div>
  );
}
