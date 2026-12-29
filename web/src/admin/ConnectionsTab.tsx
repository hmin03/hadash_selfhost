import { useState } from "preact/hooks";
import { SECRET_MASK, type Connections } from "../../../shared/types.js";
import { type TravelProvider, type WazeRegion } from "../../../shared/travel.js";
import { api } from "./api.js";

type Service = "ha" | "vikunja" | "go2rtc" | "musicassistant" | "uptimekuma";

export function SecretInput(props: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const isSet = props.value === SECRET_MASK;
  return isSet ? (
    <div class="secret-set">
      <span>Saved ••••••••</span>
      <button type="button" onClick={() => props.onChange("")}>Replace</button>
    </div>
  ) : (
    <input
      type="password"
      autocomplete="off"
      placeholder={props.placeholder}
      value={props.value}
      onInput={(e) => props.onChange((e.target as HTMLInputElement).value)}
    />
  );
}

export function TestButton(props: { service: Service; body: { url: string; token?: string; displayId?: string } }) {
  return <RunTest label="Test connection" disabled={!props.body.url} test={() => api.test(props.service, props.body)} />;
}

function RunTest(props: { label: string; disabled: boolean; test: () => Promise<{ ok: boolean; message: string }> }) {
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    setResult(null);
    try {
      setResult(await props.test());
    } catch (e) {
      setResult({ ok: false, message: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="test-row">
      <button type="button" onClick={run} disabled={busy || props.disabled}>
        {busy ? "Testing…" : props.label}
      </button>
      {result && <span class={result.ok ? "ok" : "bad"}>{result.message}</span>}
    </div>
  );
}

export function ConnectionsTab(props: {
  value: Connections;
  onChange: (c: Connections) => void;
}) {
  const c = props.value;
  const [address, setAddress] = useState("");
  const set = <K extends keyof Connections>(key: K, patch: Partial<Connections[K]>) =>
    props.onChange({ ...c, [key]: { ...c[key], ...patch } });

  return (
    <div class="cards">
      <section class="card">
        <h2>Home Assistant</h2>
        <label>
          URL
          <input type="url" placeholder="http://192.168.1.10:8123" value={c.ha.url} onInput={(e) => set("ha", { url: (e.target as HTMLInputElement).value })} />
        </label>
        <label>
          Long-lived access token
          <SecretInput value={c.ha.token} placeholder="Profile → Security → Long-lived access tokens" onChange={(token) => set("ha", { token })} />
        </label>
        <TestButton service="ha" body={{ url: c.ha.url, token: c.ha.token }} />
      </section>

      <section class="card">
        <h2>Music Assistant</h2>
        <label>
          URL
          <input type="url" placeholder="http://192.168.1.10:8095" value={c.musicAssistant.url} onInput={(e) => set("musicAssistant", { url: (e.target as HTMLInputElement).value })} />
        </label>
        <p class="muted">
          Used by media player controls to browse, search and play. Each display has its own Music Assistant token: create a long-lived token for each tablet in your Music Assistant user profile, and paste it on that display's page under <strong>Displays</strong>, where you can test it.
        </p>
      </section>

      <section class="card">
        <h2>Vikunja</h2>
        <label>
          URL
          <input type="url" placeholder="http://192.168.1.10:3456" value={c.vikunja.url} onInput={(e) => set("vikunja", { url: (e.target as HTMLInputElement).value })} />
        </label>
        <p class="muted">
          Used for the kids' task lists. Each display has its own Vikunja API token: create one per tablet under <strong>Settings → API Tokens</strong> in Vikunja, and paste it on that display's page under <strong>Displays</strong>, where you can test it.
        </p>
      </section>

      <section class="card">
        <h2>Frigate go2rtc</h2>
        <label>
          go2rtc URL
          <input type="url" placeholder="http://192.168.1.10:1984" value={c.go2rtc.url} onInput={(e) => set("go2rtc", { url: (e.target as HTMLInputElement).value })} />
        </label>
        <p class="muted">Used for the doorbell pop-up. This is go2rtc's own API port (1984 by default), not Frigate's UI port.</p>
        <TestButton service="go2rtc" body={{ url: c.go2rtc.url }} />
      </section>

      <section class="card">
        <h2>Uptime Kuma</h2>
        <label>
          URL
          <input type="url" placeholder="http://192.168.1.10:3001" value={c.uptimeKuma.url} onInput={(e) => set("uptimeKuma", { url: (e.target as HTMLInputElement).value })} />
        </label>
        <label>
          API key
          <SecretInput value={c.uptimeKuma.apiKey} placeholder="Settings → API Keys → Add API Key" onChange={(apiKey) => set("uptimeKuma", { apiKey })} />
        </label>
        <p class="muted">
          Shows an alert when a monitor goes down. Pick the monitors and displays under <strong>Alerts</strong>. From Uptime Kuma 3, also turn on <strong>Prometheus API</strong> in its settings under General.
        </p>
        <TestButton service="uptimekuma" body={{ url: c.uptimeKuma.url, token: c.uptimeKuma.apiKey }} />
      </section>

      <section class="card">
        <h2>Drive times</h2>
        <label>
          Provider
          <select value={c.travel.provider} onChange={(e) => set("travel", { provider: (e.target as HTMLSelectElement).value as TravelProvider })}>
            <option value="waze">Waze (through Home Assistant, no key)</option>
            <option value="google">Google Maps (needs an API key)</option>
          </select>
        </label>
        {c.travel.provider === "waze" ? (
          <label>
            Waze region
            <select value={c.travel.wazeRegion} onChange={(e) => set("travel", { wazeRegion: (e.target as HTMLSelectElement).value as WazeRegion })}>
              <option value="us">US</option>
              <option value="na">North America</option>
              <option value="eu">Europe</option>
              <option value="il">Israel</option>
              <option value="au">Australia</option>
            </select>
          </label>
        ) : (
          <label>
            Google Maps API key
            <SecretInput value={c.travel.googleApiKey} placeholder="Key with the Routes API enabled" onChange={(googleApiKey) => set("travel", { googleApiKey })} />
          </label>
        )}
        <p class="muted">
          The drive from your Home Assistant home location to an event. Turn it on per calendar under <strong>Displays</strong>.{" "}
          {c.travel.provider === "waze"
            ? "Add the Waze Travel Time integration in Home Assistant first."
            : "The key stays on the server."}
        </p>
        <label>
          Try an address
          <input value={address} placeholder="An address from one of your events" onInput={(e) => setAddress((e.target as HTMLInputElement).value)} />
        </label>
        <RunTest label="Test drive time" disabled={!address.trim()} test={() => api.testTravel({ travel: c.travel, address })} />
      </section>

      <section class="card">
        <h2>Immich Kiosk</h2>
        <label>
          Kiosk URL
          <input type="url" placeholder="http://192.168.1.10:3000" value={c.immichKiosk.url} onInput={(e) => set("immichKiosk", { url: (e.target as HTMLInputElement).value })} />
        </label>
        <p class="muted">Shown full-screen behind the Frame TV overlays. Include any query options you want, for example ?duration=60.</p>
      </section>

      <section class="card">
        <h2>CARTO basemaps</h2>
        <label>
          API key
          <SecretInput value={c.carto.apiKey} placeholder="carto.com/basemaps/apikey" onChange={(apiKey) => set("carto", { apiKey })} />
        </label>
        <p class="muted">
          The street map under the Frame TV rain radar. CARTO needs a free key for this (non-commercial use, up to 5M tiles a month). Get one at{" "}
          <a href="https://carto.com/basemaps/apikey" target="_blank" rel="noreferrer">carto.com/basemaps/apikey</a>. The server adds the key to tile requests, so it never reaches the TV.
        </p>
      </section>
    </div>
  );
}
