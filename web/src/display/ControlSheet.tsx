import type { Connection, HassEntities } from "home-assistant-js-websocket";
import { useCallback, useState } from "preact/hooks";
import { ClimatePanel } from "./ClimatePanel.js";
import { GaragePanel } from "./GaragePanel.js";
import type { Tile } from "./controls.js";

/** Which room control's sheet is open, if any. */
export function useControlSheet(): { open: string | null; show: (entityId: string) => void; close: () => void } {
  const [open, setOpen] = useState<string | null>(null);
  const close = useCallback(() => setOpen(null), []);
  return { open, show: setOpen, close };
}

/** The sheet for a tile: thermostat controls for climate, garage door controls for a garage cover. */
export function ControlSheet(props: { entityId: string; tiles: Tile[]; entities: HassEntities; conn: Connection | null; onClose: () => void }) {
  const tile = props.tiles.find((t) => t.entityId === props.entityId);
  if (!tile) return null;
  const common = { entityId: tile.entityId, name: tile.name, entities: props.entities, conn: props.conn, onClose: props.onClose };
  if (tile.kind === "climate") return <ClimatePanel {...common} />;
  if (tile.garage) return <GaragePanel {...common} />;
  return null;
}
