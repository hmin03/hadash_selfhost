import type { MaPlayerChoice } from "../../../shared/media.js";
import type { LogEntry, LogFileInfo, LogFileSettings, LogLevel } from "../../../shared/logs.js";
import type { AppConfig, TravelConnection } from "../../../shared/types.js";
import type { UptimeMonitor } from "../../../shared/uptime.js";

export interface CatalogEntity {
  entity_id: string;
  name: string;
  domain: string;
  area_id: string | null;
  attributes: string[];
}

export interface Catalog {
  haVersion: string;
  areas: { area_id: string; name: string }[];
  entities: CatalogEntity[];
  location: { latitude: number; longitude: number } | null;
}

export interface VikunjaProject {
  id: number;
  title: string;
  parent_project_id: number;
}

export interface AdminStatus {
  needsSetup: boolean;
  passwordFromEnv: boolean;
  loggedIn: boolean;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  if (!res.ok) throw new ApiError(data.error ?? data.message ?? `HTTP ${res.status}`, res.status);
  return data as T;
}

export const api = {
  status: () => request<AdminStatus>("GET", "/api/admin/status"),
  setup: (password: string) => request("POST", "/api/admin/setup", { password }),
  login: (password: string) => request("POST", "/api/admin/login", { password }),
  logout: () => request("POST", "/api/admin/logout", {}),
  getConfig: () => request<AppConfig>("GET", "/api/admin/config"),
  saveConfig: (c: AppConfig) => request<AppConfig>("PUT", "/api/admin/config", c),
  test: (service: "ha" | "vikunja" | "go2rtc" | "musicassistant" | "uptimekuma", body: { url: string; token?: string; displayId?: string }) =>
    request<{ ok: boolean; message: string }>("POST", `/api/admin/test/${service}`, body),
  testTravel: (body: { travel: TravelConnection; address: string }) =>
    request<{ ok: boolean; message: string }>("POST", "/api/admin/test/travel", body),
  catalog: () => request<Catalog>("GET", "/api/admin/ha/catalog"),
  maPlayers: (body: { url: string; token: string; displayId: string }) =>
    request<MaPlayerChoice[]>("POST", "/api/admin/musicassistant/players", body),
  vikunjaProjects: (body: { url: string; token: string; displayId: string }) =>
    request<VikunjaProject[]>("POST", "/api/admin/vikunja/projects", body),
  uptimeMonitors: (body: { url: string; token: string }) =>
    request<UptimeMonitor[]>("POST", "/api/admin/uptimekuma/monitors", body),
  go2rtcStreams: () => request<string[]>("GET", "/api/admin/go2rtc/streams"),
  logs: () => request<{ level: LogLevel; files: LogFileSettings; entries: LogEntry[] }>("GET", "/api/admin/logs"),
  logFiles: () => request<{ files: LogFileSettings; list: LogFileInfo[] }>("GET", "/api/admin/logs/files"),
  saveLogFiles: (files: LogFileSettings) =>
    request<{ files: LogFileSettings; list: LogFileInfo[] }>("PUT", "/api/admin/logs/files", files),
  setLogLevel: (level: LogLevel) => request<{ level: LogLevel }>("PUT", "/api/admin/logs/level", { level }),
  clearLogs: () => request("DELETE", "/api/admin/logs"),
};
