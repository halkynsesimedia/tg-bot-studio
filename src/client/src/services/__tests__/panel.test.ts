import { afterEach, expect, test, spyOn } from 'bun:test';
import { apiFetch } from '../api';
import {
  resourceKey,
  studioClient,
  command,
  read,
  endSession,
  invalidatePath,
  changedResources,
} from '../query';
import { MODULES } from '../../registry/modules';
import { preparePayload } from '../../pages/crud/payload';
import { mergeProgress } from '../../hooks/useBroadcastHistory';
import type { BroadcastRow } from '../../../../server/modules/broadcast/broadcast.entity';
const base = '/api/bots/red';
afterEach(() => {
  endSession();
});
test('query order is canonical and list invalidation stays scoped to one bot', async () => {
  const path = base + '/connections?b=2&a=1';
  const a = resourceKey(path),
    b = resourceKey('/api/bots/blue/connections');
  expect(a).toEqual(resourceKey(base + '/connections?a=1&b=2'));
  studioClient.setQueryData(a, []);
  studioClient.setQueryData(b, []);
  await invalidatePath(base + '/connections');
  expect(studioClient.getQueryState(a)?.isInvalidated).toBe(true);
  expect(studioClient.getQueryState(b)?.isInvalidated).toBe(false);
  endSession();
  expect(studioClient.getQueryData(a)).toBeUndefined();
  expect(resourceKey(path)).not.toEqual(a);
  expect(changedResources(base + '/support/copilot/draft')).toEqual([]);
  expect(changedResources(base + '/connections/123/modules/welcome')).toContain(base + '/modules');
});
test('wire values survive the envelope and invalid responses remain failures', async () => {
  const request = spyOn(globalThis, 'fetch');
  try {
    for (const data of [null, false, 0, '']) {
      request.mockResolvedValueOnce(Response.json({ success: true, data }));
      expect(await apiFetch('/api/test')).toBe(data);
    }
    request.mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(await apiFetch('/api/test')).toBeNull();
    request.mockResolvedValueOnce(new Response('<html>'));
    await expect(apiFetch('/api/test')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    request.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await expect(apiFetch('/api/auth/me')).rejects.toMatchObject({ status: 401 });
    request.mockResolvedValueOnce(Response.json({ message: 'Access denied' }, { status: 403 }));
    await expect(apiFetch('/api/test')).rejects.toMatchObject({ status: 403 });
  } finally {
    request.mockRestore();
  }
});
test('concurrent reads share one fetch and writes never auto-retry', async () => {
  const request = spyOn(globalThis, 'fetch');
  try {
    request.mockResolvedValueOnce(Response.json({ success: true, data: [1] }));
    expect(await Promise.all([read(base), read(base)])).toEqual([[1], [1]]);
    expect(request).toHaveBeenCalledTimes(1);
    request.mockRejectedValueOnce(new TypeError('offline'));
    await expect(command(base, { method: 'POST' })).rejects.toThrow('offline');
    expect(request).toHaveBeenCalledTimes(2);
    expect(studioClient.getMutationCache().getAll()).toHaveLength(0);
  } finally {
    request.mockRestore();
  }
});
test('each registry entry has one route and only CRUD pages own resources', () => {
  expect(new Set(MODULES.map((m) => m.key)).size).toBe(MODULES.length);
  for (const m of MODULES) {
    expect(Boolean(m.crud)).toBe(m.pageType === 'crud');
    if (m.crud)
      expect(new Set(m.crud.formFields.map((f) => f.key)).size).toBe(m.crud.formFields.length);
  }
});
test('scheduler validates time, drops local media metadata and leaves the editor untouched', () => {
  const form = {
    scheduledAt: '2001-01-01',
    targetChatId: [' -1 ', ''],
    mediaPreviewUrl: 'blob:test',
    buttons: '[]',
  };
  const fields = MODULES.find((x) => x.key === 'scheduler')!.crud!.formFields;
  expect(preparePayload('scheduler', fields, form, false, Date.UTC(2026, 1))).toEqual({
    error: 'schedule',
  });
  const result = preparePayload('scheduler', fields, form, true);
  expect(result.payload).toMatchObject({ sendNow: true, targetChatId: ['-1'] });
  expect(result.payload).not.toHaveProperty('mediaPreviewUrl');
  expect(result.payload).not.toHaveProperty('scheduledAt');
  expect(form.mediaPreviewUrl).toBe('blob:test');
  expect(preparePayload('test', [{ key: 'x', type: 'json', label: 'JSON' }], { x: '{' })).toEqual({
    error: 'json',
    field: 'JSON',
  });
});
test('late broadcast events cannot undo progress or revive a terminal row', () => {
  const page = (status: string, success_count: number) => ({
    items: [
      { id: 'one', status, success_count, failed_count: 0, unconfirmedCount: 0 } as BroadcastRow,
    ],
    nextCursor: null,
  });
  expect(mergeProgress(page('done', 4), page('running', 4))).toEqual(page('done', 4));
  expect(mergeProgress(page('running', 3), page('running', 1))).toEqual(page('running', 3));
  expect(mergeProgress(page('interrupted', 3), page('queued', 3))).toEqual(page('queued', 3));
});
