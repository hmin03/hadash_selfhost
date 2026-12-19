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
