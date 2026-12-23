import { z } from 'zod';
import { contentSchema, keyboardSchema, contentIssue } from '../broadcast/announcement';

export const greetings = {
  welcome: {
    text: 'template',
    media: 'mediaUrl',
    message: 'welcomeMessage',
    enabled: 'welcomeEnabled',
  },
  goodbye: {
    text: 'goodbyeText',
    media: 'goodbyeMediaUrl',
    message: 'goodbyeMessage',
    enabled: 'goodbyeEnabled',
  },
} as const;
export type Greeting = keyof typeof greetings;
export const greetingKeys = Object.keys(greetings) as Greeting[];
export const greetingSchema = z
  .object({
    content: contentSchema,
    buttons: keyboardSchema,
    thread: z.number().int().positive().max(2147483647).optional(),
    live: z.number().int().min(60).max(86400).optional(),
    labels: z
      .array(
        z.object({
          name: z.string().max(1024),
          mime: z.string().max(256),
          size: z.number().nonnegative(),
        }),
      )
      .max(10)
      .optional(),
  })
  .strict();
export type GreetingMessage = z.infer<typeof greetingSchema>;
export function greetingIssue({ content, buttons, live }: GreetingMessage, text: string) {
  if (content.effect || buttons.flat().some((b) => b.web_app)) return 'privateOnly';
  if (live !== undefined && content.extra?.kind !== 'location') return 'invalid';
  // A composer supports a single explicit URL/file id following any library items.
  if (content.files.slice(0, -1).some((f) => 'value' in f)) return 'invalid';
  return contentIssue(content, text, buttons);
}
