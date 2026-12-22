import ModuleGuide from '../../components/ModuleGuide';
import React from 'react';
import { parseUsersPage } from '../../utils/usersPage';
import { Alert, Button } from '@mui/material';
import {
  Box,
  Card,
  CardContent,
  Stack,
  Table,
  TableContainer,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useResource } from '../../services/query';
import PageHeader from '../../components/ui/PageHeader';
import ModuleConfigPage from '../ModuleConfigPage';
import type { ModuleEntry } from '../../registry/modules';

/**
 * Leaderboard row derived from the audience list.
 * @interface LeaderRow
 * @property {number} telegram_id - Subscriber Telegram id.
 * @property {string} [username] - Telegram @username.
 * @property {string} [first_name] - First name.
 * @property {number} points - Point balance.
 */
interface LeaderRow {
  telegram_id: number;
  username: string | null;
  first_name: string | null;
  points: number;
}

/**
 * Referral leaderboard page: configuration card plus the top point holders.
 * @param {object} props - Component props.
 * @param {number} props.botId - Active bot id.
 * @param {ModuleEntry} props.module - Referrals catalog entry.
 * @returns {React.ReactElement} The page.
 */
export default function ReferralsPage({
  botId,
  module,
}: {
  botId: string;
  module: ModuleEntry;
}): React.ReactElement {
  const { t } = useTranslation();
  const { data, loading, error, reload } = useResource<unknown>(
    `/api/bots/${botId}/users?page=1&pageSize=20&sort=points&direction=desc`,
  );
  const leaders = parseUsersPage<LeaderRow>(data, 1, 20)
    .items.filter((user) => user.points > 0)
    .sort((a, b) => b.points - a.points)
    .slice(0, 20);
  return (
    <Box>
      <PageHeader
        title={module.name}
        subtitle={module.description}
        guide={module && <ModuleGuide entry={module} key={module.key} />}
      />

      <Stack spacing={3}>
        <ModuleConfigPage botId={botId} module={module} embedded={true} />

        <Card>
          <CardContent>
            <Typography variant="subtitle2" sx={{ mb: 1 }} component="h3">
              {t('referrals.leaderboard')}
            </Typography>
            {loading && <Typography role="status">{t('common.loading')}</Typography>}
            {error && (
              <Alert
                severity="error"
                action={<Button onClick={reload}>{t('actions.refresh')}</Button>}
              >
                {error}
              </Alert>
            )}
            <TableContainer sx={{ overflowX: 'auto' }}>
              <Table size="small" aria-label={t('referrals.tableAria')}>
                <TableHead>
                  <TableRow>
                    <TableCell>{t('referrals.rank')}</TableCell>
                    <TableCell>{t('referrals.member')}</TableCell>
                    <TableCell align="right">{t('referrals.points')}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {leaders.map((leader, index) => (
                    <TableRow key={leader.telegram_id}>
                      <TableCell>{index + 1}</TableCell>
                      <TableCell>
                        {leader.username
                          ? `@${leader.username}`
                          : (leader.first_name ?? String(leader.telegram_id))}
                      </TableCell>
                      <TableCell align="right">{leader.points}</TableCell>
                    </TableRow>
                  ))}
                  {leaders.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={3}>
                        <Typography
                          align="center"
                          sx={{
                            color: 'text.secondary',
                            py: 2,
                          }}
                        >
                          {module.docs.setup[0]}
                        </Typography>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>
      </Stack>
    </Box>
  );
}
