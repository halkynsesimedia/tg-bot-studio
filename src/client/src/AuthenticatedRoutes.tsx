import { NavigationGuard } from './hooks/useUnsavedGuard';
import { replyPath } from './registry/featureNavigation';
import React, { lazy } from 'react';
import {
  Link,
  Navigate,
  Route,
  Routes,
  useMatch,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Alert, Button } from '@mui/material';
import { ChatWorkspaceProvider } from './context/ChatWorkspaceContext';
import { ModuleDocsProvider } from './context/ModuleDocsContext';
import { useLocalizedModule } from './registry/localize';
import Layout from './components/Layout';

const BotsOverviewPage = lazy(() => import('./pages/BotsOverviewPage'));
const BotDashboardPage = lazy(() => import('./pages/BotDashboardPage'));
const ModulesManagerPage = lazy(() => import('./pages/ModulesManagerPage'));
const MiniAppsPage = lazy(() => import('./pages/MiniAppsPage'));
const ChatWorkspacePage = lazy(() => import('./pages/ChatWorkspacePage'));
const ConnectionSettingsPage = lazy(() => import('./pages/ConnectionSettingsPage'));
const NotificationsPage = lazy(() => import('./pages/notifications/NotificationsPage'));
const SecurityPage = lazy(() => import('./pages/SecurityPage'));
const ModuleConfigPage = lazy(() => import('./pages/ModuleConfigPage'));
const ConnectionsPage = lazy(() => import('./pages/ConnectionsPage'));
const CrudPage = lazy(() => import('./pages/crud/CrudPage'));
const BroadcastPage = lazy(() => import('./pages/modules/BroadcastPage'));
const UsersCrmPage = lazy(() => import('./pages/modules/UsersCrmPage'));
const SupportPage = lazy(() => import('./pages/modules/SupportPage'));
const MonetizationPage = lazy(() => import('./pages/modules/MonetizationPage'));
const WebhooksPage = lazy(() => import('./pages/modules/WebhooksPage'));
const EngagementPage = lazy(() => import('./pages/modules/EngagementPage'));
const ReferralsPage = lazy(() => import('./pages/modules/ReferralsPage'));
const MessageScorePage = lazy(() => import('./pages/modules/MessageScorePage'));
const MediaLibraryPage = lazy(() => import('./pages/modules/MediaLibraryPage'));
const InlineModePage = lazy(() => import('./pages/modules/InlineModePage'));
const FlowBuilderPage = lazy(() => import('./pages/modules/FlowBuilderPage'));
const YoutubeRssPage = lazy(() => import('./pages/modules/YoutubeRssPage'));
const LiveModuleFallbackPage = lazy(() => import('./telegram/LiveModuleFallbackPage'));

/**
 * Dispatches a module route to the matching dashboard page component based
 * on the registry page type.
 * @param {object} props - Component props.
 * @param {number} props.botId - Active bot id.
 * @param {string} props.moduleKey - Module registry key.
 * @returns {React.ReactElement | null} The rendered module page.
 */
function ModulePageDispatcher({
  botId,
  moduleKey,
}: {
  botId: string;
  moduleKey: string;
}): React.ReactElement | null {
  const module = useLocalizedModule(moduleKey);
  if (!module) return <LiveModuleFallbackPage botId={botId} moduleKey={moduleKey} />;

  switch (module.pageType) {
    case 'config':
      return <ModuleConfigPage key={botId + moduleKey} botId={botId} module={module} />;
    case 'crud':
      return <CrudPage key={botId + moduleKey} botId={botId} module={module} />;
    case 'broadcast':
      return <BroadcastPage key={botId + moduleKey} botId={botId} module={module} />;
    case 'crm':
      return <UsersCrmPage key={botId + moduleKey} botId={botId} module={module} />;
    case 'support':
      return <SupportPage key={botId + moduleKey} botId={botId} module={module} />;
    case 'monetization':
      return <MonetizationPage botId={botId} module={module} />;
    case 'webhooks':
      return <WebhooksPage botId={botId} module={module} />;
    case 'engagement':
      return <EngagementPage botId={botId} module={module} />;
    case 'referrals':
      return <ReferralsPage botId={botId} module={module} />;
    case 'connections':
      return <ConnectionsPage botId={botId} module={module} />;
    case 'message-score':
      return <MessageScorePage botId={botId} module={module} />;
    case 'media-library':
      return <MediaLibraryPage botId={botId} module={module} />;
    case 'inline':
      return <InlineModePage botId={botId} module={module} />;
    case 'flows':
      return <FlowBuilderPage key={botId + moduleKey} botId={botId} module={module} />;
    case 'youtube-rss':
      return <YoutubeRssPage key={botId + moduleKey} botId={botId} module={module} />;
    default:
      return <ModuleConfigPage key={botId + moduleKey} botId={botId} module={module} />;
  }
}

export default function AuthenticatedRoutes(): React.ReactElement {
  const { t } = useTranslation();
  const botScope = useMatch('/bots/:botId/*')?.params.botId;
  const connection = useMatch('/bots/:botId/connections/:connectionId/*')?.params.connectionId;
  const chat = useMatch('/bots/:botId/chats/:connectionId/*')?.params.connectionId;

  return (
    <NavigationGuard>
      <ModuleDocsProvider>
        <Routes>
          <Route
            element={
              <ChatWorkspaceProvider>
                <Layout />
              </ChatWorkspaceProvider>
            }
          >
            <Route path="/" element={<BotsOverviewPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/notifications/open/:deliveryId" element={<NotificationsPage />} />
            <Route path="/security" element={<SecurityPage />} />
            <Route
              path="/bots/:botId"
              element={<BotDashboardPage key={JSON.stringify([botScope, connection, chat])} />}
            />
            <Route path="/bots/:botId/reply" element={<LegacyReplyRedirect />} />
            <Route
              path="/bots/:botId/modules"
              element={<ModulesManagerPage key={JSON.stringify([botScope, connection, chat])} />}
            />
            <Route
              path="/bots/:botId/mini-apps"
              element={<MiniAppsPage key={JSON.stringify([botScope, connection, chat])} />}
            />
            <Route
              path="/bots/:botId/connections/:connectionId/settings"
              element={
                <ConnectionSettingsPage key={JSON.stringify([botScope, connection, chat])} />
              }
            />
            <Route
              path="/bots/:botId/chats/:connectionId/:moduleKey?"
              element={<ChatWorkspacePage key={JSON.stringify([botScope, connection, chat])} />}
            />
            <Route path="/bots/:botId/m/:moduleKey" element={<ModuleRoute />} />
            <Route
              path="*"
              element={
                <Alert
                  severity="info"
                  action={
                    <Button component={Link} to="/">
                      {t('nav.allBots')}
                    </Button>
                  }
                >
                  {t('ux.pageMissing')}
                </Alert>
              }
            />
          </Route>
        </Routes>
      </ModuleDocsProvider>
    </NavigationGuard>
  );
}

/**
 * Route wrapper extracting path parameters for module pages.
 * @returns {React.ReactElement | null} The dispatched module page.
 */
function ModuleRoute(): React.ReactElement | null {
  const { botId, moduleKey } = useParams<{ botId: string; moduleKey: string }>();
  if (!botId) return null;
  return (
    <ModulePageDispatcher key={botId + '/' + moduleKey} botId={botId} moduleKey={moduleKey ?? ''} />
  );
}

function LegacyReplyRedirect() {
  const { botId } = useParams();
  const [params] = useSearchParams();
  return botId ? <Navigate replace to={replyPath(botId, params.get('rule'))} /> : null;
}
