import { useState, useRef, useEffect, useMemo } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Stack,
  Typography,
  IconButton,
  MenuItem,
  TextField,
  Pagination,
  LinearProgress,
  Tooltip,
  ButtonBase,
} from '@mui/material';
import CloudUpload from '@mui/icons-material/CloudUploadOutlined';
import LinkIcon from '@mui/icons-material/Link';
import Grid from '@mui/icons-material/GridView';
import List from '@mui/icons-material/ViewListOutlined';
import Star from '@mui/icons-material/StarOutlineRounded';
import Refresh from '@mui/icons-material/Refresh';
import Folder from '@mui/icons-material/FolderOutlined';
import { useTranslation } from 'react-i18next';
import { useResource, command, read } from '../../services/query';
import { transferFiles, type UploadProgress } from '../../services/upload';
import { formatFileSize } from '../../utils/mediaAttachment';
import { localizedErrorMessage } from '../../utils/errors';
import UploadStatus from '../UploadStatus';
import ConfirmDialog from '../ui/ConfirmDialog';
import { AssetCard } from './AssetCard';
import { AssetDialog } from './AssetDialogs';
import {
  libraryUrl,
  type Asset,
  type Changes,
  type PickerOptions,
  selectFiles,
  localId,
  filterFiles,
  groups,
} from './model';
import { useStudioForm, useFormField, z } from '../../hooks/useStudioForm';

const initial = { query: '', kind: '', folder: '', source: '', sort: 'newest', starred: false };
const schema = z.object({
  filters: z.object({
    query: z.string(),
    kind: z.string(),
    folder: z.string(),
    source: z.string(),
    sort: z.string(),
    starred: z.boolean(),
  }),
});
const pageSize = 24;
type DialogState = { mode: 'new' | 'edit' | 'tags' | 'move'; assets: Asset[] };
export default function Library(props: PickerOptions) {
  const { botId, onPick, hint, localOnly } = props;
  const max = onPick ? (props.max ?? 1) : 500;
  const path = libraryUrl(botId);
  const { t, i18n } = useTranslation();
  const { data, loading, refreshing, error, reload } = useResource<Asset[]>(path);
  const filterForm = useStudioForm(() => ({ filters: initial }), schema);
  const [filters, setFilters] = useFormField(filterForm, 'filters');
  const [list, setList] = useState(false),
    [page, setPage] = useState(1),
    [dialog, setDialog] = useState<DialogState>(),
    [deleting, setDeleting] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [failure, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null),
    request = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<UploadProgress | null>(null),
    [over, setOver] = useState(false);
  useEffect(() => () => request.current?.abort(), []);
  const update = (v: Partial<typeof initial>) => {
    setFilters((old) => ({ ...old, ...v }));
    setPage(1);
  };
  const rows = useMemo(() => data ?? [], [data]);
  const all = useMemo(() => new Map(rows.map((f) => [f.id, f])), [rows]);
  const selection = ids.flatMap((id) => all.get(id) ?? []);
  const allowed = (files: Asset[]) => selectFiles(files, { ...props, max });
  const select = (file: Asset) => {
    if (ids.includes(file.id)) setIds(ids.filter((id) => id !== file.id));
    else if (max === 1) setIds([file.id]);
    else if (selection.length < max) setIds([...selection.map((a) => a.id), file.id]);
  };
  const folders = useMemo(
    () =>
      [...new Set(rows.flatMap((f) => (f.folder ? [f.folder] : [])))].sort((a, b) =>
        a.localeCompare(b),
      ),
    [rows],
  );
  const filtered = useMemo(() => filterFiles(rows, filters), [rows, filters]);
  const pages = Math.ceil(filtered.length / pageSize),
    current = Math.max(1, Math.min(pages, page));
  const visible = filtered.slice((current - 1) * pageSize, current * pageSize);
  const bytes = rows
    .filter((f) => f.source === 'upload')
    .reduce((n, f) => n + (f.fileSize ?? 0), 0);
  const pickable = (f: Asset) => allowed(max === 1 ? [f] : [...selection, f]);
  const selectionOk = allowed(selection);
  const selectPage = () => {
    const next = [...selection];
    for (const f of visible) if (!ids.includes(f.id) && allowed([...next, f])) next.push(f);
    setIds(next.map((f) => f.id));
  };
  const focusNew = (added: Asset[]) => {
    update(initial);
    const next = max === 1 && added.some((f) => allowed([f])) ? [] : [...selection];
    for (const f of added) if (allowed([...next, f])) next.push(f);
    if (onPick) setIds(next.map((f) => f.id));
    setNotice(
      t('files.added', { count: added.length }) +
        (onPick && added.some((f) => !next.includes(f)) ? ' ' + t('files.notSelected') : ''),
    );
  };
  async function upload(files: File[]) {
    if (!files.length || request.current) return;
    setNotice('');
    setError('');
    if (files.some((f) => !f.size)) return setError(t('mediaLibrary.emptyUpload'));
    const op = new AbortController();
    request.current = op;
    try {
      const uploads = await transferFiles(files, op.signal, setProgress, 'attachment', botId);
      const records = await read<Asset[]>(path, { signal: op.signal });
      const index = new Map(records.map((f) => [localId(f), f]));
      const added = uploads.flatMap((u) => index.get(u.id) ?? []);
      if (added.length !== uploads.length) throw Error(t('mediaLibrary.readError'));
      focusNew(added);
      if (uploads.some((f) => f.size > f.telegramLimit)) setNotice(t('mediaLibrary.telegramLimit'));
    } catch (e) {
      if (!op.signal.aborted) setError(localizedErrorMessage(e));
    } finally {
      request.current = null;
      setProgress(null);
    }
  }
  // A newly opened dialog owns focus before any of its controls have been clicked.
  // Handle only file pastes intended for this library, never a different dialog.
  useEffect(() => {
    function paste(event: ClipboardEvent) {
      const files = event.clipboardData?.files;
      const area = input.current?.closest('[role="dialog"],main');
      if (!area || !files?.length || event.defaultPrevented || dialog || deleting) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target !== document.body && target.closest('[role="dialog"],main') !== area) return;
      if (area.closest('[aria-hidden="true"],[inert]')) return;
      event.preventDefault();
      event.stopPropagation();
      void upload([...files]);
    }
    document.addEventListener('paste', paste, true);
    return () => document.removeEventListener('paste', paste, true);
  });
  async function modify(assets: Asset[], patch: Changes | null) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await command(path, {
        method: 'PATCH',
        body: JSON.stringify({ ids: assets.map((f) => f.id), patch }),
      });
      if (!patch) {
        setIds([]);
        setDeleting(false);
      }
    } catch (e) {
      setError(localizedErrorMessage(e));
      setDeleting(false);
      reload();
    } finally {
      setBusy(false);
    }
  }
  const option = (k: 'sort' | 'source' | 'folder' | 'kind', choices: string[]) => (
    <TextField
      fullWidth
      select
      size="small"
      label={t('files.' + k)}
      value={filters[k]}
      onChange={(e) => update({ [k]: e.target.value })}
      slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
    >
      {k !== 'sort' && <MenuItem value="">{t('files.all')}</MenuItem>}
      {choices.map((value) => (
        <MenuItem key={value} value={value}>
          {k === 'folder' ? value : t('files.' + (value === 'upload' ? 'uploaded' : value))}
        </MenuItem>
      ))}
    </TextField>
  );
  const footer = (
    <Stack
      spacing={1}
      sx={{
        py: 1.25,
        px: onPick ? 2 : 1,
        bgcolor: 'background.paper',
        borderTop: 1,
        borderColor: 'divider',
        position: 'sticky',
        bottom: 0,
        zIndex: 1,
      }}
    >
      {onPick && !!selection.length && (
        <Stack direction="row" spacing={1} sx={{ overflowX: 'auto', pb: 0.5 }}>
          {selection.map((f, i) => (
            <Chip
              key={f.id}
              sx={{ maxWidth: 220, flexShrink: 0 }}
              label={i + 1 + ' · ' + f.name}
              title={i ? t('files.earlier') : f.name}
              onClick={
                i
                  ? () => {
                      const next = selection.map((a) => a.id);
                      next.splice(i, 1);
                      next.splice(i - 1, 0, f.id);
                      setIds(next);
                    }
                  : undefined
              }
              onDelete={() => select(f)}
            />
          ))}
        </Stack>
      )}
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Typography variant="body2" sx={{ flexGrow: 1 }}>
          {t('files.selected', { count: selection.length })} {onPick && '/ ' + max}
        </Typography>
        {!!selection.length && (
          <Button size="small" onClick={() => setIds([])}>
            {t('files.clear')}
          </Button>
        )}
        {onPick ? (
          <Button
            variant="contained"
            disabled={!selectionOk || !!progress || busy}
            onClick={() => onPick(selection)}
          >
            {t('files.attach')}
          </Button>
        ) : (
          <>
            <Button
              size="small"
              startIcon={<Folder />}
              onClick={() => setDialog({ mode: 'move', assets: selection })}
            >
              {t('files.move')}
            </Button>
            <Button size="small" onClick={() => setDialog({ mode: 'tags', assets: selection })}>
              {t('files.tags')}
            </Button>
            <Button
              size="small"
              onClick={() =>
                void modify(selection, { favorite: !selection.every((f) => f.favorite) })
              }
              disabled={busy}
            >
              {t(selection.every((f) => f.favorite) ? 'files.unstar' : 'files.favorite')}
            </Button>
            <Button
              size="small"
              color="error"
              onClick={() => setDeleting(true)}
              disabled={busy || !!progress}
            >
              {t('actions.delete')}
            </Button>
          </>
        )}
      </Stack>
    </Stack>
  );
  return (
    <Box sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
      <Stack
        spacing={2}
        sx={{
          p: onPick ? { xs: 1.75, sm: 2.5 } : 0,
          overflowY: onPick ? 'auto' : undefined,
          minHeight: 0,
          flex: 1,
        }}
        onDragOver={(e) => {
          e.stopPropagation();
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.stopPropagation();
          e.preventDefault();
          setOver(false);
          void upload([...e.dataTransfer.files]);
        }}
      >
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          sx={{ alignItems: { sm: 'center' }, gap: 1, flexWrap: 'wrap' }}
        >
          <ButtonBase
            disabled={!!progress}
            onClick={() => input.current?.click()}
            sx={{
              display: 'flex',
              alignItems: 'center',
              flex: 1,
              textAlign: 'left',
              justifyContent: 'flex-start',
              p: 1.75,
              gap: 1.25,
              border: '1.5px dashed',
              borderColor: over ? 'primary.main' : 'divider',
              bgcolor: over ? 'action.selected' : 'action.hover',
              borderRadius: 2,
              '&:hover,&:focus-visible': { borderColor: 'primary.main' },
            }}
          >
            <CloudUpload color="primary" fontSize="large" />
            <Stack component="span">
              <Typography component="span" variant="subtitle2">
                {t('files.upload')}
              </Typography>
              <Typography component="span" variant="caption" color="text.secondary">
                {t('files.drop')}
              </Typography>
            </Stack>
          </ButtonBase>
          <input
            hidden
            type="file"
            ref={input}
            multiple
            disabled={!!progress}
            onChange={(e) => {
              void upload(Array.from(e.target.files ?? []));
              e.target.value = '';
            }}
          />
          {!localOnly && (
            <Button
              variant="outlined"
              startIcon={<LinkIcon />}
              onClick={() => setDialog({ mode: 'new', assets: [] })}
            >
              {t('files.new')}
            </Button>
          )}
        </Stack>
        {progress && <UploadStatus progress={progress} onCancel={() => request.current?.abort()} />}
        {(failure || error) && (
          <Alert severity="error" onClose={failure ? () => setError('') : undefined}>
            {failure || error}
          </Alert>
        )}
        {notice && (
          <Alert severity="info" onClose={() => setNotice('')}>
            {notice}
          </Alert>
        )}
        {hint && (
          <Typography variant="body2" color="text.secondary">
            {hint}
          </Typography>
        )}
        <Stack direction="row" sx={{ gap: 1, alignItems: 'center' }}>
          <TextField
            type="search"
            slotProps={{ inputLabel: { shrink: true } }}
            size="small"
            fullWidth
            label={t('files.search')}
            value={filters.query}
            onChange={(e) => update({ query: e.target.value })}
          />
          <Tooltip title={t('files.favorites')}>
            <IconButton
              color={filters.starred ? 'warning' : 'default'}
              aria-pressed={filters.starred}
              aria-label={t('files.favorites')}
              onClick={() => update({ starred: !filters.starred })}
            >
              <Star />
            </IconButton>
          </Tooltip>
          <IconButton
            aria-label={t(list ? 'files.grid' : 'files.list')}
            onClick={() => setList(!list)}
          >
            {list ? <Grid /> : <List />}
          </IconButton>
          <IconButton aria-label={t('actions.refresh')} onClick={reload} disabled={refreshing}>
            <Refresh />
          </IconButton>
        </Stack>
        <Box
          sx={{
            display: 'grid',
            gap: 1.25,
            gridTemplateColumns: { xs: 'repeat(2,minmax(0,1fr))', sm: 'repeat(4,minmax(0,1fr))' },
          }}
        >
          {option('kind', groups)}
          {option('source', ['upload', 'url', 'file_id'])}
          {option('folder', folders)}
          {option('sort', ['newest', 'oldest', 'size', 'name'])}
        </Box>
        <Stack direction="row" sx={{ alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
          <Typography variant="body2" color="text.secondary" sx={{ flexGrow: 1 }}>
            {filtered.length} / {rows.length} · {formatFileSize(bytes, i18n.resolvedLanguage)}
          </Typography>
          {Object.entries(initial).some(([k, v]) => filters[k as keyof typeof initial] !== v) && (
            <Button size="small" onClick={() => update(initial)}>
              {t('files.reset')}
            </Button>
          )}
          {max > 1 && visible.length > 0 && (
            <Button size="small" onClick={selectPage}>
              {t('files.selectPage')}
            </Button>
          )}
        </Stack>
        {(loading || refreshing) && <LinearProgress />}
        {!loading && !filtered.length && !error && (
          <Typography sx={{ p: 3, textAlign: 'center' }} color="text.secondary">
            {t(rows.length ? 'files.noMatch' : 'mediaLibrary.empty')}
          </Typography>
        )}
        <Box
          sx={{
            display: 'grid',
            gap: 1.25,
            gridTemplateColumns: list
              ? 'minmax(0,1fr)'
              : { xs: 'repeat(2,minmax(0,1fr))', sm: 'repeat(auto-fill,minmax(186px,1fr))' },
          }}
        >
          {visible.map((f) => (
            <AssetCard
              key={f.id}
              file={f}
              list={list}
              index={ids.indexOf(f.id)}
              disabled={!pickable(f)}
              select={() => select(f)}
              star={() => void modify([f], { favorite: !f.favorite })}
              edit={() => setDialog({ mode: 'edit', assets: [f] })}
            />
          ))}
        </Box>
        {pages > 1 && (
          <Pagination
            size="small"
            count={pages}
            page={current}
            onChange={(_, p) => setPage(p)}
            sx={{ alignSelf: 'center' }}
          />
        )}
      </Stack>
      {(onPick || !!selection.length) && footer}
      {dialog && (
        <AssetDialog
          {...dialog}
          botId={botId}
          folders={folders}
          close={() => setDialog(undefined)}
          done={(added) => {
            setDialog(undefined);
            if (added) focusNew([added]);
            else if (dialog.mode !== 'edit') {
              setIds([]);
              update({ folder: '' });
            }
            reload();
          }}
        />
      )}
      <ConfirmDialog
        open={deleting}
        pending={busy}
        title={t('mediaLibrary.deleteTitle')}
        message={t('files.remove', { count: selection.length })}
        onConfirm={() => void modify(selection, null)}
        onCancel={() => setDeleting(false)}
      />
    </Box>
  );
}
