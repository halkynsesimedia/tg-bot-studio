import { detectMediaKind } from '../../../../../server/common/utils/media-kinds';
import { z } from 'zod';
import { mediaKinds as fileKinds } from '../../../../../server/common/utils/media-kinds';
export { fileKinds };
export type Kind = (typeof fileKinds)[number];
export const fileSchema = z.object({
  id: z.string().min(1).max(256),
  library: z.boolean().optional(),
  saved: z.boolean().optional(),
  name: z.string(),
  size: z.number(),
  mime: z.string(),
  kind: z.enum(fileKinds),
});
export type ComposerFile = z.infer<typeof fileSchema>;
export function detectKind(file: File): Kind {
  return detectMediaKind(file.name, file.type, file.size);
}
