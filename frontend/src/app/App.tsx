import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ActiveServerProvider } from '../lib/serverContext';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { LandingPage } from '../pages/LandingPage';
import { OverviewPage } from '../pages/OverviewPage';
import { ServerStatsPage } from '../pages/ServerStatsPage';
import { ModulesPage } from '../pages/ModulesPage';
import { ServersPage } from '../pages/ServersPage';
import { ActivityLogsPage } from '../pages/ActivityLogsPage';
import { CustomCommandsPage } from '../pages/CustomCommandsPage';
import { TimersPage } from '../pages/TimersPage';
import { ModerationPage } from '../pages/ModerationPage';
import { WelcomePage } from '../pages/WelcomePage';
import { ServerLoggingPage } from '../pages/ServerLoggingPage';
import { TicketsFormsPage } from '../pages/TicketsFormsPage';
import { StreamOverviewPage } from '../pages/StreamOverviewPage';
import { StreamProfilePage } from '../pages/StreamProfilePage';
import { StreamChatBotPage } from '../pages/StreamChatBotPage';
import { StreamAlertsPage } from '../pages/StreamAlertsPage';
import { StreamWidgetsPage } from '../pages/StreamWidgetsPage';
import { StreamLoyaltyGamesPage } from '../pages/StreamLoyaltyGamesPage';
import { DesktopChatCustomizerPage } from '../pages/DesktopChatCustomizerPage';
import { DesktopChatOverlayPage } from '../pages/DesktopChatOverlayPage';
import { PublicOverlayPage } from '../pages/PublicOverlayPage';
import { NotificationProviderPage } from '../pages/NotificationProviderPage';
import { EmbedBuilderPage } from '../pages/EmbedBuilderPage';
import { TestNotificationPage } from '../pages/TestNotificationPage';
import { TemplatesPage } from '../pages/TemplatesPage';
import { IntegrationsPage } from '../pages/IntegrationsPage';
import { UsersManagementPage } from '../pages/UsersManagementPage';
import { SettingsPage } from '../pages/SettingsPage';
import { NotFoundPage } from '../pages/NotFoundPage';

const queryClient = new QueryClient();

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ActiveServerProvider>
        <BrowserRouter>
          <Routes>
            {/* Public Landing Page */}
            <Route path="/" element={<LandingPage />} />

            {/* Public Tokenized Desktop Transparent Chat Overlay (Tauri v2 / Restream-Style) */}
            <Route path="/overlay/desktop-chat" element={<DesktopChatOverlayPage />} />

            {/* Public Tokenized OBS Browser Source Overlays (zero chrome, transparent) */}
            <Route path="/overlay/:widgetType/:token" element={<PublicOverlayPage />} />

            <Route element={<DashboardLayout />}>
              {/* GENERAL */}
              <Route path="/overview" element={<OverviewPage />} />
              <Route path="/stats" element={<ServerStatsPage />} />
              <Route path="/modules" element={<ModulesPage />} />
              <Route path="/servers" element={<ServersPage />} />
              <Route path="/logs" element={<ActivityLogsPage />} />

              {/* AUTOMATION */}
              <Route path="/welcome" element={<WelcomePage />} />
              <Route path="/commands" element={<CustomCommandsPage />} />
              <Route path="/timers" element={<TimersPage />} />
              <Route path="/moderation" element={<ModerationPage />} />
              <Route path="/server-logging" element={<ServerLoggingPage />} />
              <Route path="/engagement" element={<TicketsFormsPage />} />
              <Route path="/stream-assistant" element={<Navigate to="/stream" replace />} />

              {/* LIVE STREAM PANEL (Streamer-scoped, independent of Discord) */}
              <Route path="/stream" element={<StreamOverviewPage />} />
              <Route path="/stream/alerts" element={<StreamAlertsPage />} />
              <Route path="/stream/widgets" element={<StreamWidgetsPage />} />
              <Route path="/stream/desktop-chat" element={<DesktopChatCustomizerPage />} />
              <Route path="/stream/loyalty" element={<StreamLoyaltyGamesPage />} />
              <Route path="/stream/profile" element={<StreamProfilePage />} />
              <Route path="/stream/bot" element={<StreamChatBotPage />} />

              {/* NOTIFICATIONS */}
              <Route path="/notifications/youtube" element={<NotificationProviderPage key="youtube" provider="youtube" />} />
              <Route path="/notifications/twitch" element={<NotificationProviderPage key="twitch" provider="twitch" />} />
              <Route path="/notifications/tiktok" element={<NotificationProviderPage key="tiktok" provider="tiktok" />} />
              <Route path="/notifications/instagram" element={<NotificationProviderPage key="instagram" provider="instagram" />} />
              <Route path="/notifications/twitter" element={<NotificationProviderPage key="twitter" provider="twitter" />} />
              <Route path="/notifications/reddit" element={<NotificationProviderPage key="reddit" provider="reddit" />} />
              <Route path="/notifications/rss" element={<NotificationProviderPage key="rss" provider="rss" />} />
              <Route path="/notifications/github" element={<NotificationProviderPage key="github" provider="github" />} />
              <Route path="/notifications/webhooks" element={<NotificationProviderPage key="webhooks" provider="webhooks" />} />

              {/* TOOLS */}
              <Route path="/tools/embed-builder" element={<EmbedBuilderPage />} />
              <Route path="/tools/test-notification" element={<TestNotificationPage />} />
              <Route path="/tools/templates" element={<TemplatesPage />} />

              {/* SYSTEM */}
              <Route path="/system/integrations" element={<IntegrationsPage />} />
              <Route path="/system/users" element={<UsersManagementPage />} />
              <Route path="/system/settings" element={<SettingsPage />} />

              {/* Fallback */}
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </ActiveServerProvider>
    </QueryClientProvider>
  );
}
