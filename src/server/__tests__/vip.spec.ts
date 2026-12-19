import { beforeAll, afterAll, describe, expect, it, mock } from 'bun:test';
import { studioDb } from './helpers/studio-db';
import { MonetizationService } from '../modules/monetization/monetization.service';
import { MonetizationModel } from '../modules/monetization/monetization.model';

describe('VIP invitations and Telegram membership', () => {
  let state: Awaited<ReturnType<typeof studioDb>>, service: MonetizationService;
  const invite_link = 'https://t.me/+test-subscription';
  let member: { status: string; until_date?: number } = { status: 'left' };
  const api = {
    createChatSubscriptionInviteLink: mock(async () => ({ invite_link })),
    sendMessage: mock(async (id: number, _text: string) => {
      if (id === 2) throw Error('no messaging permission');
    }),
    getChatMember: mock(async () => member),
    unbanChatMember: mock(async () => true),
    revokeChatInviteLink: mock(async () => ({ invite_link })),
  };
  const data = { telegramId: 1, channelChatId: -100100, starPrice: 10000, periodDays: 30 };
  beforeAll(async () => {
    state = await studioDb();
    await state.bot();
    service = new MonetizationService(
      new MonetizationModel(state.db),
      state.db,
      { getBot: () => ({ api }) } as never,
      {} as never,
    );
  });
  afterAll(async () => {
    service?.onApplicationShutdown();
    await state?.close();
  });
  it('rejects unsupported billing terms before contacting the provider', async () => {
    for (const invalid of [
      { periodDays: 29 },
      { starPrice: 0 },
      { starPrice: 10001 },
      { starPrice: 1.5 },
    ])
      await expect(service.grantVip('test', { ...data, ...invalid })).rejects.toThrow();
    expect(api.createChatSubscriptionInviteLink).not.toHaveBeenCalled();
  });
  it('uses the real URL and does not count an invitation as an active membership', async () => {
    const result = await service.grantVip('test', data);
    expect(api.createChatSubscriptionInviteLink).toHaveBeenCalledWith(-100100, 2592000, 10000, {
      name: 'VIP 30d',
    });
    expect(result.inviteLink).toBe(invite_link);
    expect(api.sendMessage.mock.calls[0][1]).toContain(invite_link);
    expect(await service.checkVip('test', result.id)).toMatchObject({
      state: 'waiting',
      invite_status: 'sent',
      is_active: 0,
    });
    expect(JSON.stringify(await service.listVip('test'))).not.toContain(invite_link);
  });
  it('exposes an unconfirmed DM without activating a subscription', async () => {
    const result = await service.grantVip('test', { ...data, telegramId: 2 });
    expect(result).toMatchObject({
      inviteLink: invite_link,
      delivered: false,
      inviteStatus: 'failed',
      expiresAt: null,
    });
    expect(await service.checkVip('test', result.id)).toMatchObject({
      invite_status: 'failed',
      is_active: 0,
    });
    await service.revokeVip('test', result.id);
    expect(api.unbanChatMember).not.toHaveBeenCalled();
  });
  it('honours renewal even if the previously stored expiration has passed', async () => {
    const { id } = await service.grantVip('test', { ...data, telegramId: 3, starPrice: 1 });
    const until = Math.floor(Date.now() / 1000) + 2592000;
    await state.db.vipSubscription.update({
      where: { id },
      data: { expiresAt: new Date(0).toISOString(), state: 'active', nextCheckAt: null },
    });
    member = { status: 'member', until_date: until };
    await service.reconcileDue();
    expect(await service.checkVip('test', id)).toMatchObject({
      state: 'active',
      expires_at: new Date(until * 1000).toISOString(),
      is_active: 1,
    });
    expect(api.unbanChatMember).not.toHaveBeenCalled();
  });
  it('distinguishes expired and unverified members without automatic bans', async () => {
    const { id } = await service.grantVip('test', { ...data, telegramId: 4 });
    member = { status: 'member', until_date: Math.floor(Date.now() / 1000) - 60 };
    expect(await service.checkVip('test', id)).toMatchObject({ state: 'expired', is_active: 0 });
    member = { status: 'member' };
    expect(await service.checkVip('test', id)).toMatchObject({ state: 'unverified', is_active: 0 });
    expect(api.unbanChatMember).not.toHaveBeenCalled();
    await expect(service.revokeVip('another', id)).rejects.toThrow();
  });
});
