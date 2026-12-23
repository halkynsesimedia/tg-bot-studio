import { Box, Stack, Typography, IconButton, ButtonBase, Tooltip, Chip } from '@mui/material';
import Star from '@mui/icons-material/StarRounded';
import StarBorder from '@mui/icons-material/StarOutlineRounded';
import More from '@mui/icons-material/MoreHoriz';
import Movie from '@mui/icons-material/MovieOutlined';
import Picture from '@mui/icons-material/ImageOutlined';
import Audio from '@mui/icons-material/GraphicEq';
import FolderZip from '@mui/icons-material/FolderZipOutlined';
import Doc from '@mui/icons-material/DescriptionOutlined';
import Code from '@mui/icons-material/Code';
import File from '@mui/icons-material/InsertDriveFileOutlined';
import { useTranslation } from 'react-i18next';
import { formatFileSize, describeAttachment } from '../../utils/mediaAttachment';
import { formatDateTime } from '../../utils/format';
import { attachment, category, type Asset } from './model';

const icons = {
  images: Picture,
  videos: Movie,
  audio: Audio,
  archives: FolderZip,
  code: Code,
  documents: Doc,
  other: File,
};
export function AssetCard({
  file,
  list,
  index,
  disabled,
  select,
  edit,
  star,
}: {
  file: Asset;
  list: boolean;
  index: number;
  disabled: boolean;
  select: () => void;
  edit: () => void;
  star: () => void;
}) {
  const { t, i18n } = useTranslation();
  const data = attachment(file),
    type = category(file),
    Icon = icons[type];
  const preview =
    data.src &&
    ['image/jpeg', 'image/webp', 'image/png', 'image/gif'].includes(data.mime ?? '') &&
    (data.size ?? 0) <= 10000000;
  const ext = describeAttachment(data).extension;
  const active = index >= 0;
  const source =
    file.source === 'upload' ? t('files.uploaded') : file.source === 'url' ? 'URL' : 'file_id';
  return (
    <Box
      sx={{
        minWidth: 0,
        border: 1,
        borderRadius: 2,
        borderColor: active ? 'primary.main' : 'divider',
        bgcolor: active ? 'action.selected' : 'background.paper',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: list ? 'row' : 'column',
        alignItems: list ? 'center' : 'stretch',
        '&:hover': { borderColor: 'primary.main' },
      }}
    >
      <ButtonBase
        disabled={disabled && !active}
        aria-pressed={active}
        aria-label={file.name}
        onClick={select}
        sx={{
          minWidth: 0,
          flex: 1,
          textAlign: 'left',
          alignItems: list ? 'center' : 'stretch',
          display: 'flex',
          gap: 1.25,
          flexDirection: list ? 'row' : 'column',
          p: 1.25,
          opacity: disabled && !active ? 0.53 : 1,
          '&:focus-visible': {
            outline: '2px solid',
            outlineColor: 'primary.main',
            outlineOffset: -2,
          },
        }}
      >
        <Box
          component="span"
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            position: 'relative',
            width: list ? 46 : '100%',
            height: list ? 46 : 104,
            flexShrink: 0,
            bgcolor: 'action.hover',
            borderRadius: 1.5,
            overflow: 'hidden',
          }}
        >
          {preview ? (
            <Box
              component="img"
              loading="lazy"
              src={data.src}
              alt=""
              sx={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          ) : (
            <Stack component="span" sx={{ alignItems: 'center' }}>
              <Icon
                sx={{
                  fontSize: list ? 24 : 36,
                  color:
                    type === 'archives'
                      ? 'warning.main'
                      : type === 'audio'
                        ? 'success.main'
                        : 'primary.main',
                }}
              />
              {!list && (
                <Typography component="span" variant="caption" color="text.secondary">
                  {ext.slice(0, 10).toUpperCase() || t('support.kind.' + file.kind)}
                </Typography>
              )}
            </Stack>
          )}
          {!list && active && (
            <Box
              component="span"
              sx={{
                position: 'absolute',
                top: 6,
                left: 6,
                bgcolor: 'primary.main',
                color: 'primary.contrastText',
                borderRadius: '50%',
                width: 24,
                height: 24,
                display: 'grid',
                placeItems: 'center',
              }}
            >
              {index + 1}
            </Box>
          )}
        </Box>
        <Stack component="span" sx={{ minWidth: 0, flex: 1, gap: 0.35 }}>
          <Typography component="span" variant="subtitle2" title={file.name} noWrap>
            {file.name}
          </Typography>
          <Typography component="span" variant="caption" color="text.secondary" noWrap>
            {source}
            {!!file.fileSize && ' · ' + formatFileSize(file.fileSize, i18n.resolvedLanguage)}
            {list && ' · ' + formatDateTime(file.createdAt)}
          </Typography>
          {(file.tags || file.folder) && (
            <Typography variant="caption" component="span" noWrap color="text.secondary">
              {[file.folder, file.tags].filter(Boolean).join(' · ')}
            </Typography>
          )}
        </Stack>
        {list && active && <Chip size="small" color="primary" label={index + 1} />}
      </ButtonBase>
      <Stack direction="row" sx={{ alignItems: 'center', px: 0.75, pb: list ? 0 : 0.5 }}>
        {!list && (
          <Typography
            variant="caption"
            noWrap
            color="text.secondary"
            sx={{ minWidth: 0, pl: 0.5, flex: 1 }}
          >
            {t('support.kind.' + file.kind)}
          </Typography>
        )}
        <Tooltip title={t('files.favorite')}>
          <IconButton
            size="small"
            aria-pressed={file.favorite}
            aria-label={t('files.favorite') + ' · ' + file.name}
            onClick={star}
          >
            {file.favorite ? <Star color="warning" /> : <StarBorder />}
          </IconButton>
        </Tooltip>
        <Tooltip title={t('files.edit')}>
          <IconButton size="small" aria-label={t('files.edit') + ' · ' + file.name} onClick={edit}>
            <More />
          </IconButton>
        </Tooltip>
      </Stack>
    </Box>
  );
}
