import { safeJsonObjectParse } from '../common/utils/json.util';

/** Only explicit opt-in on an enabled Support module opens the private support route. */
export function restrictedSupportChat(row?: { configJson: string | null } | null): number | null {
  if (!row) return null;
  const config = safeJsonObjectParse(row.configJson, {}, 'restricted-support');
  return config.allowRestrictedSupport === true && config.groupReplies === true
    ? staffGroupId(config.adminChatId)
    : null;
}

export function staffGroupId(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const id = Number(value);
  return /^-[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(id) ? id : null;
}

export function isSupportRoute(key: string): boolean {
  return key === 'support' || key === 'start-menu';
}
