import type { Connection, HassEntities } from "home-assistant-js-websocket";
import type { ActiveAlert } from "../../../shared/alerts.js";
import type { MaPlayerState } from "../../../shared/media.js";
import type { PublicDisplayConfig } from "../../../shared/types.js";
import type { ConnectionStatus } from "../lib/ha.js";

/** Everything a theme's dashboard gets from the display shell. */
export interface ThemeProps {
  id: string;
  config: PublicDisplayConfig;
  conn: Connection | null;
  entities: HassEntities;
  status: ConnectionStatus;
  epoch: number;
  alerts: ActiveAlert[];
  /** Live state of the display's Music Assistant players, keyed by "ma:<player id>". */
  maPlayers: Record<string, MaPlayerState>;
  /** Light or dark right now, from the display's light/dark setting (auto follows the sun). */
  dark: boolean;
}
