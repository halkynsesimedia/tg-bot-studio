import { recordRuntimeNotice } from '../notifications/runtime';
import { PrismaService } from '../database/prisma.service';
import { Injectable } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const repository = 'sametcn99/tg-bot-studio';
const githubApi = `https://api.github.com/repos/${repository}/releases/latest`;
const releasePage = `https://github.com/${repository}/releases/tag/`;
const stableVersion = /^v?((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/;
const cacheDuration = 15 * 60_000;
const refreshCooldown = 60_000;

// Both src/server/updates and dist/server/updates are three levels below the manifest.
const manifest = JSON.parse(readFileSync(resolve(__dirname, '../../../package.json'), 'utf8')) as {
  version: string;
};

export interface UpdateStatus {
  currentVersion: string;
  latestVersion: string | null;
  releaseUrl: string | null;
  status: 'current' | 'available' | 'unavailable';
  checkedAt: string;
}

function isNewerVersion(latest: string, current: string): boolean {
  const installed = current.split('.').map(BigInt);
  const candidates = latest.split('.').map(BigInt);
  for (const [index, part] of candidates.entries()) {
    if (part !== installed[index]) return part > installed[index];
  }
  return false;
}

@Injectable()
export class UpdatesService {
  constructor(private readonly db?: PrismaService) {}
  private cached?: UpdateStatus;
  private inFlight?: Promise<UpdateStatus>;

  check(refresh = false): Promise<UpdateStatus> {
    if (this.inFlight) return this.inFlight;

    const maxAge =
      refresh || this.cached?.status === 'unavailable' ? refreshCooldown : cacheDuration;
    if (this.cached && Date.now() - Date.parse(this.cached.checkedAt) < maxAge) {
      return Promise.resolve(this.cached);
    }

    this.inFlight = this.checkLatest()
      .then((result) => {
        if (this.db && result.status === 'available' && result.latestVersion)
          void recordRuntimeNotice(this.db, 'updateAvailable', null, result.latestVersion);
        this.cached = result;
        return result;
      })
      .finally(() => {
        this.inFlight = undefined;
      });
    return this.inFlight;
  }

  private async checkLatest(): Promise<UpdateStatus> {
    try {
      const response = await fetch(githubApi, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'tg-bot-studio' },
        signal: AbortSignal.timeout(5000),
      });
      if (response.ok) {
        const release = (await response.json()) as {
          tag_name?: unknown;
          draft?: boolean;
          prerelease?: boolean;
        } | null;
        const tag = release?.tag_name;
        const latest = typeof tag === 'string' ? tag.match(stableVersion)?.[1] : undefined;
        const current = manifest.version.match(stableVersion)?.[1];
        if (latest && current && !release?.prerelease && !release?.draft) {
          return {
            currentVersion: manifest.version,
            latestVersion: latest,
            releaseUrl: releasePage + encodeURIComponent(String(tag)),
            status: isNewerVersion(latest, current) ? 'available' : 'current',
            checkedAt: new Date().toISOString(),
          };
        }
      }
    } catch {
      // The dashboard and bot runtime can keep working while GitHub is unreachable.
    }

    return {
      currentVersion: manifest.version,
      latestVersion: null,
      releaseUrl: null,
      status: 'unavailable',
      checkedAt: new Date().toISOString(),
    };
  }
}
