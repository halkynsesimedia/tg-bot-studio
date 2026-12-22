import type { Message } from 'grammy/types';

/** Telegram sometimes gives only the author, without identifying the source group. */
export function forbiddenForward(msg: Message, config: Record<string, unknown>): boolean {
  const origin = msg.forward_origin;
  if (
    !origin ||
    msg.is_automatic_forward ||
    !(
      msg.document ||
      msg.audio ||
      msg.video ||
      msg.photo ||
      msg.voice ||
      msg.video_note ||
      msg.animation
    )
  )
    return false;
  if (origin.type === 'chat') {
    const source = origin.sender_chat;
    return (
      config.deleteForwardedFiles === true &&
      (source.type === 'group' || source.type === 'supergroup') &&
      source.id !== msg.chat.id
    );
  }
  return (
    (origin.type === 'user' || origin.type === 'hidden_user') &&
    config.deleteUnknownForwardedFiles === true
  );
}

export function validDomain(value: string) {
  const domain = value.trim();
  return (
    domain.length <= 253 &&
    domain.includes('.') &&
    domain.split('.').every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
  );
}

export function forbiddenLink(msg: Message, allow: unknown): boolean {
  const text = msg.text ?? msg.caption ?? '';
  const domains = Array.isArray(allow)
    ? allow
        .filter((v): v is string => typeof v === 'string' && validDomain(v))
        .map((v) => v.trim().toLowerCase())
    : [];
  const urls = new Set<string>();
  for (const entity of msg.entities ?? msg.caption_entities ?? []) {
    if (entity.type === 'text_link') urls.add(entity.url);
    if (entity.type === 'url') urls.add(text.slice(entity.offset, entity.offset + entity.length));
  }
  for (const match of text.matchAll(
    /(?:https?:\/\/|\b(?:www\.|t\.me\/|telegram\.me\/))[^\s<>"']*/gi,
  ))
    urls.add(match[0]);
  for (const value of urls) {
    try {
      const parsed = new URL(value.includes('://') ? value : 'https://' + value);
      const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
      if (
        !['https:', 'http:'].includes(parsed.protocol) ||
        !domains.some((d) => host === d || host.endsWith('.' + d))
      )
        return true;
    } catch {
      return true;
    }
  }
  return false;
}
