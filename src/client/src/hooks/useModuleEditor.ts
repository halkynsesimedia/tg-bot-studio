import { useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormField, useStudioForm, z } from './useStudioForm';
import { useBotModules, useChangeModule, type ModuleChange } from '../services/modules';
import { useUnsavedGuard } from './useUnsavedGuard';
import { useSnackbar } from '../context/SnackbarContext';
import { localizedErrorMessage } from '../utils/errors';

type Settings = Record<string, unknown>;
const schema = z.object({ draft: z.record(z.string(), z.unknown()).nullable() });

/** Only the edits belong to the form. A background reload never replaces them. */
export function useModuleEditor(botId: string, key: string) {
  const { t } = useTranslation();
  const { showSuccess, showError } = useSnackbar();
  const modules = useBotModules(botId);
  const current = modules.data?.find((row) => row.key === key);
  const mutation = useChangeModule(botId, key);
  const form = useStudioForm(() => ({ draft: null as Settings | null }), schema);
  const [draft, setDraft] = useFormField(form, 'draft');
  const [pendingUploads, setPendingUploads] = useState(0);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const revision = useRef(0);
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(current?.config ?? {});
  useUnsavedGuard(dirty);
  function setConfig(field: string, value: unknown) {
    revision.current++;
    setDraft((previous) => ({ ...(previous ?? current?.config), [field]: value }));
    setStatus(null);
  }
  async function commit(change: ModuleChange) {
    if (lock.current) return;
    lock.current = true;
    setError(null);
    setStatus(null);
    const version = revision.current;
    try {
      await mutation.mutateAsync(change);
      if (change.config && version === revision.current) setDraft(null);
      const msg = change.config
        ? t('modules.configSaved')
        : t(change.isEnabled ? 'status.enabled' : 'status.disabled');
      showSuccess(msg);
      setStatus(msg);
    } catch (cause) {
      const reason = localizedErrorMessage(cause);
      setError(reason);
      showError(reason);
    } finally {
      lock.current = false;
    }
  }
  return {
    state: current ? { ...current, config: draft ?? current.config } : null,
    error: error ?? modules.error ?? (modules.data && !current ? t('ux.pageMissing') : null),
    status,
    dirty,
    pending: mutation.isPending,
    pendingUploads,
    setPendingUploads,
    reload: modules.reload,
    setConfig,
    handleToggle: (isEnabled: boolean) => commit({ isEnabled }),
    save: () =>
      form.handleSubmit(({ draft }) => {
        if (current && draft && !pendingUploads)
          return commit({ isEnabled: current.isEnabled, config: draft });
      })(),
    discard() {
      revision.current++;
      setDraft(null);
      setStatus(null);
      setError(null);
    },
  };
}
