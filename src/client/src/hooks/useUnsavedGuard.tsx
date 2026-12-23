import React, { useEffect } from 'react';
import { useBlocker } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import ConfirmDialog from '../components/ui/ConfirmDialog';

const GuardContext = React.createContext<(key: symbol, active: boolean) => void>(() => {});
export function useUnsavedGuard(when: boolean): null {
  const register = React.useContext(GuardContext);
  useEffect(() => {
    if (!when) return;
    const key = Symbol();
    register(key, true);
    return () => register(key, false);
  }, [when, register]);
  return null;
}
export function NavigationGuard({ children }: { children: React.ReactNode }) {
  const [dirty, setDirty] = React.useState(() => new Set<symbol>());
  const register = React.useCallback((key: symbol, active: boolean) => {
    setDirty((current) => {
      const next = new Set(current);
      if (active) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);
  const when = dirty.size > 0;
  const { t } = useTranslation();
  const blocker = useBlocker(when);

  useEffect(() => {
    if (!when) return;
    const handler = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [when]);

  return (
    <GuardContext.Provider value={register}>
      {children}
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title={t('common.unsavedTitle')}
        message={t('common.unsaved')}
        confirmLabel={t('ux.leave')}
        cancelLabel={t('ux.keepEditing')}
        onConfirm={() => {
          if (blocker.state === 'blocked') blocker.proceed();
        }}
        onCancel={() => {
          if (blocker.state === 'blocked') blocker.reset();
        }}
      />
    </GuardContext.Provider>
  );
}
