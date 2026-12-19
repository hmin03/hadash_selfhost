import { mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LogFiles } from "../server/src/log-files.js";
import { normalizeLogFileSettings } from "../server/src/logs.js";
import { DEFAULT_LOG_FILE_SETTINGS, type LogFileSettings } from "../shared/logs.js";

const MB = 1024 * 1024;
const settings = (s: Partial<LogFileSettings> = {}): LogFileSettings => ({ ...DEFAULT_LOG_FILE_SETTINGS, ...s });
const tmp = () => mkdtempSync(path.join(tmpdir(), "hadash-logs-"));
const at = (iso: string) => new Date(iso).getTime();
const names = (dir: string) => readdirSync(dir).sort();

describe("log files", () => {
  it("writes a file per day and continues it after a restart", () => {
    const dir = tmp();
    let now = at("2026-12-19T10:00:00");
    const files = new LogFiles(dir, settings(), () => now);
    files.write("one\n");
    files.close();
    const again = new LogFiles(dir, settings(), () => now);
    again.write("two\n");
    now = at("2026-12-20T00:00:01");
    again.write("three\n");
    again.close();
    expect(names(dir)).toEqual(["hadash-2026-12-19.log", "hadash-2026-12-20.log"]);
    expect(readFileSync(path.join(dir, "hadash-2026-12-19.log"), "utf8")).toBe("one\ntwo\n");
    expect(readFileSync(path.join(dir, "hadash-2026-12-20.log"), "utf8")).toBe("three\n");
  });

  it("starts a new part when a file reaches its size limit", () => {
    const dir = tmp();
    const files = new LogFiles(dir, settings({ maxFileMB: 1 }), () => at("2026-12-19T10:00:00"));
    const line = "x".repeat(600 * 1024) + "\n";
    files.write(line);
    files.write(line);
    files.write(line);
    expect(names(dir)).toEqual(["hadash-2026-12-19.1.log", "hadash-2026-12-19.2.log", "hadash-2026-12-19.log"]);
    expect(files.list()[0]).toMatchObject({ name: "hadash-2026-12-19.2.log", current: true });
    files.close();
  });

  it("deletes files past the retention period and over the total size", () => {
    const dir = tmp();
    const now = at("2026-12-19T10:00:00");
    const old = (name: string, daysAgo: number, bytes = 10) => {
      const p = path.join(dir, name);
      writeFileSync(p, "x".repeat(bytes));
      const t = (now - daysAgo * 24 * 3600 * 1000) / 1000;
      utimesSync(p, t, t);
    };
    old("hadash-2026-12-01.log", 18);
    old("hadash-2026-12-15.log", 4, 3 * MB);
    old("hadash-2026-12-17.log", 2, 3 * MB);
    old("notes.txt", 30);
    const files = new LogFiles(dir, settings({ retentionDays: 14, maxTotalMB: 5 }), () => now);
    expect(names(dir)).toEqual(["hadash-2026-12-17.log", "notes.txt"]);

    files.configure(settings({ retentionDays: 1, maxTotalMB: 5 }));
    expect(names(dir)).toEqual(["notes.txt"]);
    files.close();
  });

  it("writes nothing when turned off", () => {
    const dir = tmp();
    const files = new LogFiles(dir, settings({ enabled: false }));
    files.write("hidden\n");
    expect(names(dir)).toEqual([]);
    files.configure(settings());
    files.write("shown\n");
    expect(files.list()).toHaveLength(1);
    files.close();
  });

  it("only serves log file names", () => {
    const files = new LogFiles(tmp(), settings({ enabled: false }));
    expect(files.pathOf("hadash-2026-12-19.log")).toBeTruthy();
    expect(files.pathOf("../config.json")).toBeNull();
    expect(files.pathOf("hadash-2026-12-19.log/../../x")).toBeNull();
  });

  it("clamps settings", () => {
    expect(normalizeLogFileSettings({ retentionDays: 0, maxFileMB: 9999, maxTotalMB: "abc", enabled: false })).toEqual({
      enabled: false,
      retentionDays: 1,
      maxFileMB: 500,
      maxTotalMB: DEFAULT_LOG_FILE_SETTINGS.maxTotalMB,
    });
  });
});
