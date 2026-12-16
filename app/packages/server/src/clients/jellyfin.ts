import { fetchJson } from './http.js';

export class JellyfinClient {
  private readonly baseUrl: string;

  constructor(
    baseUrl: string,
    private readonly apiKey: string,
    private readonly webUrl: string
  ) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  get isConfigured(): boolean {
    return Boolean(this.baseUrl && this.apiKey);
  }

  get watchUrl(): string {
    return this.webUrl || 'auto';
  }

  private headers(): Record<string, string> {
    return {
      Accept: 'application/json',
      ...(this.apiKey ? { 'X-Emby-Token': this.apiKey } : {}),
    };
  }

  async healthCheck(): Promise<{ ok: boolean; version?: string; error?: string }> {
    if (!this.baseUrl) {
      return { ok: false, error: 'JELLYFIN_URL not configured' };
    }
    try {
      const info = await fetchJson<{ Version?: string; ServerName?: string }>(
        `${this.baseUrl}/System/Info/Public`,
        { headers: { Accept: 'application/json' }, timeoutMs: 4000 }
      );
      return {
        ok: true,
        version: info.Version,
        error: this.apiKey
          ? undefined
          : 'Optional: set JELLYFIN_API_KEY in .env for instant refresh on delete',
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to reach Jellyfin',
      };
    }
  }

  async refreshLibrary(): Promise<boolean> {
    if (!this.isConfigured) return false;
    try {
      const res = await fetch(`${this.baseUrl}/Library/Refresh`, {
        method: 'POST',
        headers: this.headers(),
      });
      return res.ok;
    } catch {
      return false;
    }
  }
}
