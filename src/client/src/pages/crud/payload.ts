import type { CrudField } from '../../registry/modules';
/** Normalize the wire payload without mutating the open editor. */
export function preparePayload(
  key: string,
  fields: CrudField[],
  form: Record<string, unknown>,
  sendNow = false,
  now = Date.now(),
) {
  if (key === 'scheduler' && !sendNow && !(Date.parse(String(form.scheduledAt)) > now)) {
    return { error: 'schedule' } as const;
  }
  const payload: Record<string, unknown> = { ...form };
  if (sendNow) {
    payload.sendNow = true;
    delete payload.scheduledAt;
  }
  delete payload.albumFileNames;
  delete payload.albumUploadIds;
  delete payload.mediaSize;
  delete payload.mediaPreviewUrl;
  for (const field of fields) {
    if (field.type === 'json' && typeof payload[field.key] === 'string') {
      const text = String(payload[field.key]).trim();
      if (text) {
        try {
          payload[field.key] = JSON.parse(text);
        } catch {
          return { error: 'json', field: field.label || field.key } as const;
        }
      } else {
        payload[field.key] = undefined;
      }
    }
    if (field.type === 'chatSelect' && typeof payload[field.key] === 'string') {
      const text = String(payload[field.key]).trim();
      payload[field.key] = /^-?\d+$/.test(text) ? Number(text) : text || undefined;
    }
    if (field.type === 'switch') {
      payload[field.key] = Boolean(payload[field.key]);
    }
    if (field.type === 'chatMultiSelect') {
      const list = Array.isArray(payload[field.key]) ? payload[field.key] : [];
      payload[field.key] = (list as unknown[]).map((entry) => String(entry).trim()).filter(Boolean);
    }
  }
  return { payload } as const;
}
