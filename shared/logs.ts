/** Log levels, quietest last. Same names and order as pino's. */
export const LOG_LEVELS = ["trace", "debug", "info", "warn", "error", "fatal"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface LogEntry {
  /** Increases by one per line, so a viewer can ask for what it missed. */
  seq: number;
  /** Milliseconds since the epoch. */
  time: number;
  level: LogLevel;
  msg: string;
  /** Other fields pino logged with the line, such as req, res or err. */
  data?: Record<string, unknown>;
}

export function levelRank(level: LogLevel): number {
  return LOG_LEVELS.indexOf(level);
}

/** How the server keeps log files in the data folder's logs/ directory. */
export interface LogFileSettings {
  /** Write log lines to files as well as the console. */
  enabled: boolean;
  /** Delete files last written more than this many days ago. */
  retentionDays: number;
  /** Start a new file once the current one reaches this size. */
  maxFileMB: number;
  /** Delete the oldest files once all of them together pass this size. */
  maxTotalMB: number;
}

export const DEFAULT_LOG_FILE_SETTINGS: LogFileSettings = {
  enabled: true,
  retentionDays: 14,
  maxFileMB: 10,
  maxTotalMB: 200,
};

/** Limits for each setting, shared by the admin form and the server's checks. */
export const LOG_FILE_LIMITS = {
  retentionDays: { min: 1, max: 365 },
  maxFileMB: { min: 1, max: 500 },
  maxTotalMB: { min: 5, max: 10_000 },
} as const;

export interface LogFileInfo {
  name: string;
  bytes: number;
  /** Milliseconds since the epoch. */
  modified: number;
  /** The file being written now. */
  current: boolean;
}
