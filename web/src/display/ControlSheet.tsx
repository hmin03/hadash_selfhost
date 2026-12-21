import type { Connection, HassEntities } from "home-assistant-js-websocket";
import type { MaPlayerState } from "../../../shared/media.js";
import { useCallback, useState } from "preact/hooks";
import { ClimatePanel } from "./ClimatePanel.js";
import { GaragePanel } from "./GaragePanel.js";
import { LightPanel } from "./LightPanel.js";
import { MediaPanel } from "./MediaPanel.js";
import type { Tile } from "./controls.js";

/** Which room control's sheet is open, if any. */
export function useControlSheet(): { open: string | null; show: (entityId: string) => void; close: () => void } {
  const [open, setOpen] = useState<string | null>(null);
  const close = useCallback(() => setOpen(null), []);
  return { open, show: setOpen, close };
}

/** The sheet for a tile: light controls (opened by a long press), thermostat controls for climate, door controls for a cover (laid out for a ratgdo garage door), a player for media. */
export function ControlSheet(props: {
  displayId: string;
  entityId: string;
  tiles: Tile[];
  entities: HassEntities;
  maPlayers?: Record<string, MaPlayerState>;
  conn: Connection | null;
  onClose: () => void;
}) {
  const tile = props.tiles.find((t) => t.entityId === props.entityId);
  if (!tile) return null;
  const common = { entityId: tile.entityId, name: tile.name, entities: props.entities, conn: props.conn, onClose: props.onClose };
  if (tile.kind === "light") return <LightPanel {...common} />;
  if (tile.kind === "climate") return <ClimatePanel {...common} />;
  if (tile.kind === "cover") return <GaragePanel {...common} />;
  if (tile.kind === "media") return <MediaPanel {...common} displayId={props.displayId} maPlayers={props.maPlayers ?? {}} />;
  return null;
}
