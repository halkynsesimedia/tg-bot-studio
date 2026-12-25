import { test, expect, mock } from 'bun:test';
import { BotAvatarService } from '../bots/bot-avatar.service';
test('profile requests require a matching incoming support message, reuse the thumbnail and tolerate private photos', async () => {
  const api = {
    getUserProfilePhotos: mock(async (uid: number) => ({
      photos:
        uid === 42
          ? [
              [
                { file_id: 'large', width: 800 },
                { file_id: 'small', width: 160 },
              ],
            ]
          : [],
    })),
    getFile: mock(async () => {
      throw Error('private');
    }),
  };
  const service = new BotAvatarService(
    { findById: async () => ({ token: 'offline' }) } as never,
    { getBot: () => ({ api }) } as never,
    {
      supportMessage: {
        findFirst: async ({
          where,
        }: {
          where: { botId: string; telegramId: bigint; direction: string };
        }) =>
          where.botId === 'a' && where.direction === 'in' && [42n, 43n].includes(where.telegramId)
            ? { id: 'm' }
            : null,
      },
    } as never,
  );
  expect(await service.supportAvatar('b', 42)).toBeNull();
  expect(await service.supportAvatar('a', -42)).toBeNull();
  expect(await service.supportAvatar('a', 44)).toBeNull();
  expect(api.getUserProfilePhotos).not.toHaveBeenCalled();
  await Promise.all([service.supportAvatar('a', 42), service.supportAvatar('a', 42)]);
  expect(api.getUserProfilePhotos).toHaveBeenCalledTimes(1);
  expect(api.getUserProfilePhotos.mock.calls[0][0]).toBe(42);
  expect(api.getFile).toHaveBeenCalledWith('small', expect.anything());
  expect(await service.supportAvatar('a', 43)).toBeNull();
  expect(api.getFile).toHaveBeenCalledTimes(1);
});
