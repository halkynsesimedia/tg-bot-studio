import React, { lazy } from 'react';
import { Link, Route, Routes, useParams } from 'react-router-dom';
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
const SecurityPage = lazy(() => import('./pages/SecurityPage'));
const ModuleConfigPage = lazy(() => import('./pages/ModuleConfigPage'));
const ConnectionsPage = lazy(() => import('./pages/ConnectionsPage'));
const QuickReplyPage = lazy(() => import('./pages/QuickReplyPage'));
const CrudPage = lazy(() => import('./components/CrudPage'));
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
      return module.crud ? (
        <CrudPage key={botId + moduleKey} botId={botId} module={module} />
      ) : (
        <ModuleConfigPage key={botId + moduleKey} botId={botId} module={module} />
      );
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
  return (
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
          <Route path="/security" element={<SecurityPage />} />
          <Route path="/bots/:botId" element={<BotDashboardPage />} />
          <Route path="/bots/:botId/reply" element={<QuickReplyPage />} />
          <Route path="/bots/:botId/modules" element={<ModulesManagerPage />} />
          <Route path="/bots/:botId/mini-apps" element={<MiniAppsPage />} />
          <Route
            path="/bots/:botId/connections/:connectionId/settings"
            element={<ConnectionSettingsPage />}
          />
          <Route
            path="/bots/:botId/chats/:connectionId/:moduleKey?"
            element={<ChatWorkspacePage />}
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
