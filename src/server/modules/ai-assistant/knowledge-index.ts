export function normalizedTags(raw?: string | null) {
  return [
    ...new Set(
      (raw ?? '')
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean),
    ),
  ].sort();
}

export function keepBest<T extends { score: number }>(items: T[], item: T, limit: number) {
  // Insert after equal scores to preserve SQL order in ties.
  if (items.length === limit && items[limit - 1].score >= item.score) return;
  const position = items.findIndex((existing) => existing.score < item.score);
  if (position < 0) items.push(item);
  else items.splice(position, 0, item);
  if (items.length > limit) items.pop();
}

interface Vector {
  id: string;
  values: Float64Array;
  norm: number;
}
interface IndexEntry {
  rows: Vector[];
  bytes: number;
  botId: string;
  version: string;
}

function norm(values: ArrayLike<number>) {
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i] * values[i];
  return Math.sqrt(sum);
}
function parse(row: { id: string; vectorJson: string | null }): Vector | null {
  if (!row.vectorJson) return null;
  try {
    const data: unknown = JSON.parse(row.vectorJson);
    if (!Array.isArray(data) || !data.length || !data.every(Number.isFinite)) return null;
    const values = Float64Array.from(data);
    const size = norm(values);
    return size > 0 ? { id: row.id, values, norm: size } : null;
  } catch {
    return null;
  }
}

/**
 * Bot/revision/tag-scoped LRU. A large corpus can exceed the budget. In that
 * case score one page at a time without retaining it or allocating a full sort.
 */
export class VectorCache {
  private entries = new Map<string, IndexEntry>();
  private retained = 0;
  constructor(readonly budget = 48 * 1024 * 1024) {}
  get bytes() {
    return this.retained;
  }
  get count() {
    return this.entries.size;
  }
  private forget(key: string) {
    this.retained -= this.entries.get(key)?.bytes ?? 0;
    this.entries.delete(key);
  }
  invalidate(botId: string) {
    for (const [key, entry] of this.entries) if (entry.botId === botId) this.forget(key);
  }

  async *read(
    botId: string,
    version: string,
    tags: string[],
    load: () => AsyncIterable<{ id: string; vectorJson: string | null }[]>,
  ) {
    const key = JSON.stringify([botId, version, tags]);
    const cached = this.entries.get(key);
    if (cached) {
      this.entries.delete(key);
      this.entries.set(key, cached);
      if (cached.rows.length) yield cached.rows;
      return;
    }
    for (const [k, entry] of this.entries)
      if (entry.botId === botId && entry.version !== version) this.forget(k);
    let bytes = 512 + key.length * 2;
    let rows: Vector[] | undefined = [];
    for await (const batch of load()) {
      const vectors: Vector[] = [];
      for (const row of batch) {
        const vector = parse(row);
        if (!vector) continue;
        vectors.push(vector);
        bytes += vector.values.byteLength + vector.id.length * 2 + 256;
        if (bytes > this.budget) rows = undefined;
        else rows?.push(vector);
      }
      if (vectors.length) yield vectors;
    }
    if (rows && bytes <= this.budget) {
      this.forget(key);
      while (this.retained + bytes > this.budget || this.entries.size >= 64)
        this.forget(this.entries.keys().next().value!);
      this.entries.set(key, { rows, bytes, version, botId });
      this.retained += bytes;
    }
  }
}

export function bestVectors(query: number[]) {
  const best: { id: string; score: number }[] = [];
  const size = norm(query);
  return {
    best,
    add(page: Vector[]) {
      for (const row of page) {
        if (!size || query.length !== row.values.length) continue;
        let dot = 0;
        for (let i = 0; i < query.length; i++) dot += row.values[i] * query[i];
        const score = dot / (size * row.norm);
        if (score >= 0.22) keepBest(best, { id: row.id, score }, 4);
      }
    },
  };
}
