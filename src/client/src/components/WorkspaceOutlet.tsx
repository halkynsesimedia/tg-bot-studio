import { Suspense } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ErrorBoundary } from './ErrorBoundary';
import { LoadingState } from './ui/Feedback';

/** Keep navigation usable while an editor loads, or if a route chunk fails. */
export function WorkspaceOutlet() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  return (
    <ErrorBoundary key={pathname}>
      <Suspense fallback={<LoadingState label={t('common.loading')} />}>
        <Outlet />
      </Suspense>
    </ErrorBoundary>
  );
}
