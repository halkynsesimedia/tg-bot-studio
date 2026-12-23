import {
  greetingSchema,
  greetingIssue,
  greetings,
  greetingKeys,
  type Greeting,
} from '../../../../../server/modules/welcome/message';
import { detectMediaKind } from '../../../../../server/common/utils/media-kinds';
import { blank, prepare, type Variant } from '../broadcast/draft';
import type { UploadedFile } from '../../../services/upload';

type Config = Record<string, unknown>;
export type GreetingDraft = Variant & { thread: string; live: string };
export function draftField(kind: Greeting) {
  return '_' + kind + 'Draft';
}
export function greetingDraft(
  config: Config,
  kind: Greeting,
  upload?: UploadedFile,
): GreetingDraft {
  const spec = greetings[kind];
  const pending = config[draftField(kind)] as GreetingDraft | undefined;
  if (pending) return pending;
  const v: GreetingDraft = {
    ...blank(),
    thread: '',
    live: '',
    messageText: String(config[spec.text] ?? ''),
  };
  const saved = greetingSchema.safeParse(config[spec.message]);
  if (!saved.success) {
    // Before separate editors, both messages used the same keyboard.
    v.buttons = String(config.buttonsJson ?? '');
    const value = String(config[spec.media] ?? '');
    if (upload) {
      v.files = [
        {
          id: upload.id,
          name: upload.fileName,
          size: upload.size,
          mime: upload.mime || '',
          kind: detectMediaKind(upload.fileName, upload.mime || '', upload.size),
          saved: true,
        },
      ];
    } else if (value && !value.startsWith('data:') && !value.startsWith('upload:')) {
      v.mediaUrl = value;
      const detected = detectMediaKind(value.split(/[?#]/)[0], '', 0);
      v.mediaKind = detected === 'document' && !value.includes('.') ? 'photo' : detected;
    }
    return v;
  }
  const { content: c, buttons, labels, thread, live } = saved.data;
  v.thread = thread ? String(thread) : '';
  v.live = live ? String(live) : '';
  v.format = c.format;
  v.silent = !!c.silent;
  v.protect = !!c.protect;
  v.above = !!c.above;
  v.spoiler = !!c.spoiler;
  v.preview = c.preview ?? 'auto';
  v.keyboard = c.keyboard ?? 'inline';
  v.keys = c.keys?.map((row) => row.join('|')).join('\n') ?? '';
  v.buttons = buttons.length ? JSON.stringify(buttons) : '';
  v.paid = !!c.stars;
  v.stars = c.stars ? String(c.stars) : '';
  c.files.forEach((f, index) => {
    if ('value' in f) {
      v.mediaUrl = f.value;
      v.mediaKind = f.kind;
      return;
    }
    const id = 'assetId' in f ? f.assetId : f.uploadId;
    const meta = labels?.[index];
    v.files.push({
      id,
      library: 'assetId' in f,
      saved: true,
      kind: f.kind,
      name: meta?.name ?? id,
      size: meta?.size ?? 0,
      mime: meta?.mime ?? '',
    });
  });
  const x = c.extra;
  if (x?.kind === 'poll') {
    v.mode = x.correct ? 'quiz' : 'poll';
    v.fields = {
      question: x.question,
      options: x.options.join('\n'),
      correct: x.correct?.map((n) => n + 1).join(', ') ?? '',
      explanation: x.explanation ?? '',
    };
    v.multiple = !!x.multiple;
    v.anonymous = x.anonymous !== false;
    v.shuffle = !!x.shuffle;
    v.hideResults = !!x.hideResults;
    v.duration = x.duration ? String(x.duration) : '';
  } else if (x) {
    const { kind: mode, ...fields } = x;
    v.mode = mode;
    v.fields = Object.fromEntries(Object.entries(fields).map(([k, val]) => [k, String(val)]));
  }
  return v;
}

// Keep the text available when switching back, but never attach it to a sticker, poll or forward.
export function visibleGreeting(v: GreetingDraft) {
  const media = v.files[0]?.kind || (v.mediaUrl ? v.mediaKind : '');
  const allowText =
    ['copy', 'widget', 'sharedWidget'].includes(v.mode) ||
    (v.mode === 'text' && !['sticker', 'video_note'].includes(media));
  return allowText ? v : { ...v, messageText: '' };
}

export function saveGreetings(config: Config) {
  const payload = { ...config };
  for (const kind of greetingKeys) {
    const spec = greetings[kind];
    const pending = config[draftField(kind)] as GreetingDraft | undefined;
    delete payload[draftField(kind)];
    if (!pending) continue;
    const v = visibleGreeting(pending);
    const prepared = prepare(v);
    if (!prepared.data) return { kind, error: prepared.error } as const;
    const { content, buttons, messageText } = prepared.data;
    const message = greetingSchema.safeParse({
      content,
      buttons,
      labels: v.files.map(({ name, size, mime }) => ({ name, size, mime })),
      thread: v.thread ? Number(v.thread) : undefined,
      live: v.mode === 'location' && v.live ? Number(v.live) : undefined,
    });
    if (!message.success) return { kind, error: 'invalid' } as const;
    const error = greetingIssue(message.data, messageText);
    if (error) return { kind, error } as const;
    payload[spec.message] = message.data;
    payload[spec.text] = messageText;
    payload[spec.media] = '';
  }
  if (payload.welcomeMessage && payload.goodbyeMessage) payload.buttonsJson = '';
  return { payload } as const;
}
