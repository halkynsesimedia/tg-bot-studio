import React from 'react';
import { Button, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { ChatConnection } from '../context/ConnectionsContext';
export function TargetShortcuts({
  connections,
  types,
  value,
  onChange,
  disabled,
}: {
  connections: ChatConnection[];
  types?: string[];
  value: string[];
  onChange: (value: string[]) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const options = new Map(
    connections
      .filter(
        (row) =>
          (row.is_active ?? row.isActive) === 1 && (!types?.length || types.includes(row.type)),
      )
      .map((row) => [String(row.chat_id ?? row.chatId), row]),
  );
  const all = [...options.keys()];
  const allowGroups =
    !types?.length || types.some((type) => type === 'group' || type === 'supergroup');
  const allowChannels = !types?.length || types.includes('channel');
  const selections = [
    { label: t('connections.selectAll'), ids: all, visible: allowGroups && allowChannels },
    {
      label: t('connections.selectAllGroups'),
      ids: all.filter((id) => options.get(id)?.type !== 'channel'),
      visible: allowGroups,
    },
    {
      label: t('connections.selectAllChannels'),
      ids: all.filter((id) => options.get(id)?.type === 'channel'),
      visible: allowChannels,
    },
  ].filter((option) => option.visible);

  return (
    <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75, alignItems: 'center' }}>
      {selections.map(({ label, ids }) => (
        <Button
          key={label}
          size="small"
          variant="outlined"
          disabled={disabled || ids.length === 0}
          onClick={() => onChange(ids)}
        >
          {label}
        </Button>
      ))}
      {types && value.length > 0 && (
        <Button size="small" disabled={disabled} onClick={() => onChange([])}>
          {t('connections.clearTargets')}
        </Button>
      )}
      <Typography variant="caption" color="text.secondary" role="status">
        {t('connections.selectedTargets', { total: value.length })}
      </Typography>
    </Stack>
  );
}
