import WebSocket from "ws";

/** Convert an HA base URL (http/https) to its WebSocket API URL. */
export function haWebSocketUrl(baseUrl: string): string {
  const u = new URL(baseUrl);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  u.pathname = `${u.pathname.replace(/\/+$/, "")}/api/websocket`;
  u.search = "";
  u.hash = "";
  return u.toString();
}

export class HaError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

/**
 * Open a short-lived authenticated connection, run the commands in order and
 * close it. Used by the admin page for catalog lookups and connection tests.
 */
export async function haCommands<T extends unknown[]>(
  baseUrl: string,
  token: string,
  commands: Record<string, unknown>[],
  timeoutMs = 10_000,
): Promise<{ haVersion: string; results: T }> {
  if (!baseUrl || !token) throw new HaError("Home Assistant URL and token are required", "not_configured");
  const ws = new WebSocket(haWebSocketUrl(baseUrl));

  return new Promise((resolve, reject) => {
    let haVersion = "";
    let nextId = 1;
    const results: unknown[] = [];
    const timer = setTimeout(() => fail(new HaError("Timed out talking to Home Assistant", "timeout")), timeoutMs);

    function fail(err: Error) {
      clearTimeout(timer);
      ws.removeAllListeners();
      ws.on("error", () => {});
      ws.terminate();
      reject(err);
    }

    function sendNext() {
      const cmd = commands[results.length];
      if (!cmd) {
        clearTimeout(timer);
        ws.close();
        resolve({ haVersion, results: results as T });
        return;
      }
      ws.send(JSON.stringify({ ...cmd, id: nextId++ }));
    }

    ws.on("error", (err) =>
      fail(new HaError(`Could not reach Home Assistant: ${err.message}`, "unreachable")),
    );
    ws.on("close", () => fail(new HaError("Home Assistant closed the connection", "closed")));
    ws.on("message", (data) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      switch (msg.type) {
        case "auth_required":
          ws.send(JSON.stringify({ type: "auth", access_token: token }));
          break;
        case "auth_invalid":
          fail(new HaError("Home Assistant rejected the access token", "auth_invalid"));
          break;
        case "auth_ok":
          haVersion = String(msg.ha_version ?? "");
          sendNext();
          break;
        case "result":
          if (msg.success) {
            results.push(msg.result);
            sendNext();
          } else {
            const e = msg.error as { code?: string; message?: string } | undefined;
            fail(new HaError(e?.message ?? "Command failed", e?.code ?? "command_failed"));
          }
          break;
      }
    });
  });
}

export interface CatalogEntity {
  entity_id: string;
  name: string;
  domain: string;
  area_id: string | null;
  attributes: string[];
}

export interface CatalogArea {
  area_id: string;
  name: string;
}

export interface HaCatalog {
  haVersion: string;
  areas: CatalogArea[];
  entities: CatalogEntity[];
  location: { latitude: number; longitude: number } | null;
}

interface RegistryEntity {
  entity_id: string;
  area_id: string | null;
  device_id: string | null;
  disabled_by: string | null;
  hidden_by: string | null;
  name: string | null;
  original_name: string | null;
}

interface RegistryDevice {
  id: string;
  area_id: string | null;
}

interface HaState {
  entity_id: string;
  attributes: Record<string, unknown> & { friendly_name?: string };
}

/** Areas and entities (with their resolved area) for the admin entity picker. */
export async function fetchCatalog(baseUrl: string, token: string): Promise<HaCatalog> {
  const { haVersion, results } = await haCommands<
    [CatalogArea[], RegistryDevice[], RegistryEntity[], HaState[], { latitude: number; longitude: number }]
  >(baseUrl, token, [
    { type: "config/area_registry/list" },
    { type: "config/device_registry/list" },
    { type: "config/entity_registry/list" },
    { type: "get_states" },
    { type: "get_config" },
  ]);
  const [areas, devices, registry, states, config] = results;

  const deviceArea = new Map(devices.map((d) => [d.id, d.area_id]));
  const regById = new Map(registry.map((e) => [e.entity_id, e]));

  const entities: CatalogEntity[] = [];
  for (const s of states) {
    const reg = regById.get(s.entity_id);
    if (reg?.disabled_by || reg?.hidden_by) continue;
    const area = reg?.area_id ?? (reg?.device_id ? (deviceArea.get(reg.device_id) ?? null) : null);
    entities.push({
      entity_id: s.entity_id,
      name: s.attributes.friendly_name ?? reg?.name ?? reg?.original_name ?? s.entity_id,
      domain: s.entity_id.split(".")[0] ?? "",
      area_id: area,
      attributes: Object.keys(s.attributes ?? {}).sort(),
    });
  }
  entities.sort((a, b) => a.name.localeCompare(b.name));

  return {
    haVersion,
    areas: areas
      .map((a) => ({ area_id: a.area_id, name: a.name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    entities,
    location:
      typeof config?.latitude === "number" && typeof config?.longitude === "number"
        ? { latitude: config.latitude, longitude: config.longitude }
        : null,
  };
}
