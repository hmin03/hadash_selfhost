import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  SECRET_MASK,
  type AppConfig,
  type PublicDisplayConfig,
} from "../../../shared/types.js";
import { normalizeConfig } from "./normalize.js";

/** Loads and saves config.json in the data directory. */
export class ConfigStore {
  private config: AppConfig;
  private readonly file: string;
  private listeners = new Set<(c: AppConfig) => void>();

  private constructor(dataDir: string, config: AppConfig) {
    this.file = path.join(dataDir, "config.json");
    this.config = config;
  }

  static async open(dataDir: string): Promise<ConfigStore> {
    await mkdir(dataDir, { recursive: true });
    const file = path.join(dataDir, "config.json");
    let raw: unknown = undefined;
    try {
      raw = JSON.parse(await readFile(file, "utf8"));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    const store = new ConfigStore(dataDir, normalizeConfig(raw));
    if (raw === undefined) await store.persist();
    return store;
  }

  get(): AppConfig {
    return this.config;
  }

  onChange(fn: (c: AppConfig) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Replace the config with an admin edit. Masked secrets keep their stored value. */
  async update(input: unknown): Promise<AppConfig> {
    const next = normalizeConfig(input);
    const prev = this.config.connections;
    if (next.connections.ha.token === SECRET_MASK) next.connections.ha.token = prev.ha.token;
    if (next.connections.carto.apiKey === SECRET_MASK) next.connections.carto.apiKey = prev.carto.apiKey;
    if (next.connections.uptimeKuma.apiKey === SECRET_MASK) next.connections.uptimeKuma.apiKey = prev.uptimeKuma.apiKey;
    if (next.connections.travel.googleApiKey === SECRET_MASK) next.connections.travel.googleApiKey = prev.travel.googleApiKey;
    for (const d of next.displays) {
      const was = this.config.displays.find((p) => p.id === d.id);
      if (d.musicAssistantToken === SECRET_MASK) d.musicAssistantToken = was?.musicAssistantToken ?? "";
      if (d.vikunjaToken === SECRET_MASK) d.vikunjaToken = was?.vikunjaToken ?? "";
    }
    this.config = next;
    await this.persist();
    for (const fn of this.listeners) fn(next);
    return next;
  }

  /** Config for the admin page, with tokens replaced by SECRET_MASK. */
  masked(): AppConfig {
    return maskSecrets(this.config);
  }

  publicDisplay(id: string): PublicDisplayConfig | null {
    const display = this.config.displays.find((d) => d.id === id);
    if (!display) return null;
    const c = this.config.connections;
    const { musicAssistantToken, vikunjaToken, ...shown } = display;
    return {
      // Tokens stay on the server; the display only learns whether one is set.
      display: { ...shown, musicAssistantToken: "", vikunjaToken: "" },
      alertRules: this.config.alertRules.filter((r) => r.enabled && r.displays.includes(id)),
      immichKioskUrl: c.immichKiosk.url,
      hasVikunja: Boolean(c.vikunja.url && vikunjaToken),
      hasGo2rtc: Boolean(c.go2rtc.url),
      hasCartoKey: Boolean(c.carto.apiKey),
      hasMusicAssistant: Boolean(c.musicAssistant.url && musicAssistantToken),
    };
  }

  private async persist(): Promise<void> {
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, JSON.stringify(this.config, null, 2), { mode: 0o600 });
    await rename(tmp, this.file);
  }
}

export function maskSecrets(config: AppConfig): AppConfig {
  const copy: AppConfig = structuredClone(config);
  if (copy.connections.ha.token) copy.connections.ha.token = SECRET_MASK;
  if (copy.connections.carto.apiKey) copy.connections.carto.apiKey = SECRET_MASK;
  if (copy.connections.uptimeKuma.apiKey) copy.connections.uptimeKuma.apiKey = SECRET_MASK;
  if (copy.connections.travel.googleApiKey) copy.connections.travel.googleApiKey = SECRET_MASK;
  for (const d of copy.displays) {
    if (d.musicAssistantToken) d.musicAssistantToken = SECRET_MASK;
    if (d.vikunjaToken) d.vikunjaToken = SECRET_MASK;
  }
  return copy;
}
