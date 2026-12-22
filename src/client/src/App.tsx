import { QueryClientProvider } from '@tanstack/react-query';
import { studioClient } from './services/query';
import React, { Suspense, lazy } from 'react';
import {
  createBrowserRouter,
  Navigate,
  Route,
  RouterProvider,
  Routes,
  useLocation,
} from 'react-router-dom';
import { Box, CircularProgress } from '@mui/material';
import { loadDashboard } from './dashboard-loader';
import { StudioThemeProvider } from './theme';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SnackbarProvider } from './context/SnackbarContext';
import { BotProvider } from './context/BotContext';
import { ConnectionsProvider } from './context/ConnectionsContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import ScrollToTop from './components/ScrollToTop';

// Route-level code splitting: every page is its own chunk, loaded on first
// navigation instead of up front.
const LoginPage = lazy(() => import('./pages/LoginPage'));
const AuthenticatedRoutes = lazy(loadDashboard);

function RouteFallback(): React.ReactElement {
  return (
    <Box
      role="status"
      aria-live="polite"
      sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', py: 10 }}
    >
      <CircularProgress size={32} />
    </Box>
  );
}

function AppRoutes(): React.ReactElement {
  const { authenticated, checking } = useAuth();
  const location = useLocation();
  const from = location.state?.returnTo;
  const returnTo =
    typeof from === 'string' &&
    from.startsWith('/') &&
    !from.startsWith('//') &&
    !/^\/login\/?(?:[?#]|$)/i.test(from) &&
    !from.includes('\\')
      ? from
      : '/';

  if (checking) {
    return <RouteFallback />;
  }

  if (!authenticated) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage returnTo={returnTo} />} />
        <Route
          path="*"
          element={
            <Navigate
              to="/login"
              replace
              state={{ returnTo: location.pathname + location.search + location.hash }}
            />
          }
        />
      </Routes>
    );
  }

  if (/^\/login\/?$/i.test(location.pathname)) return <Navigate to={returnTo} replace />;
  return <AuthenticatedRoutes />;
}

/**
 * Data router (required by `useBlocker` guards) — the whole route tree hangs
 * off a single catch-all element so the declarative <Routes> markup and the
 * auth gate keep working unchanged.
 */
const router = createBrowserRouter([
  {
    path: '*',
    element: (
      <Suspense fallback={<RouteFallback />}>
        <ScrollToTop />
        <BotProvider>
          <ConnectionsProvider>
            <AppRoutes />
          </ConnectionsProvider>
        </BotProvider>
      </Suspense>
    ),
  },
]);

/**
 * Application root composing providers and routes.
 * @returns {React.ReactElement} The application.
 */
export default function App(): React.ReactElement {
  return (
    <QueryClientProvider client={studioClient}>
      <ErrorBoundary>
        <StudioThemeProvider>
          <AuthProvider>
            <SnackbarProvider>
              <RouterProvider router={router} />
            </SnackbarProvider>
          </AuthProvider>
        </StudioThemeProvider>
      </ErrorBoundary>
    </QueryClientProvider>
  );
}
