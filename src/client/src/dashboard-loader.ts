import { prepareDashboard } from './i18n';

// Start the expected landing page alongside the route shell. Only code and translation
// assets are loaded here. API calls still depend on a successful login.
export function loadLandingPage(returnTo: string) {
  const path = returnTo.split(/[?#]/)[0];
  if (/^\/bots\/[^/]+\/?$/.test(path)) return import('./pages/BotDashboardPage');
  if (path === '/') return import('./pages/BotsOverviewPage');
  return Promise.resolve();
}
export async function loadDashboard() {
  const [routes] = await Promise.all([import('./AuthenticatedRoutes'), prepareDashboard()]);
  return routes;
}
