import { render } from "preact";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { AppConfig } from "../../../shared/types.js";
import { AlertsTab } from "./AlertsTab.js";
import { api, ApiError, type AdminStatus, type Catalog, type VikunjaProject } from "./api.js";
import { ConnectionsTab } from "./ConnectionsTab.js";
import { DisplaysTab } from "./DisplaysTab.js";
import { LoggingTab } from "./LoggingTab.js";
import "./admin.css";

function PasswordForm(props: { setup: boolean; onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [error, setError] = useState("");
  const submit = async (e: Event) => {
    e.preventDefault();
    setError("");
    if (props.setup && password !== confirmPw) return setError("Passwords don't match");
    try {
      await (props.setup ? api.setup(password) : api.login(password));
      props.onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <form class="login card" onSubmit={submit}>
      <h1>HADash admin</h1>
      {props.setup && <p>Choose an admin password. Kids' tablets can reach this page, so make it one they don't know.</p>}
      <input type="password" autofocus placeholder="Password" value={password} onInput={(e) => setPassword((e.target as HTMLInputElement).value)} />
      {props.setup && (
        <input type="password" placeholder="Confirm password" value={confirmPw} onInput={(e) => setConfirmPw((e.target as HTMLInputElement).value)} />
      )}
      {error && <p class="bad">{error}</p>}
      <button type="submit" class="btn-primary">{props.setup ? "Set password" : "Log in"}</button>
    </form>
  );
}

type Tab = "connections" | "displays" | "alerts" | "logging";

function Admin(props: { onLoggedOut: () => void }) {
  const [saved, setSaved] = useState<AppConfig | null>(null);
  const [draft, setDraft] = useState<AppConfig | null>(null);
  const [tab, setTab] = useState<Tab>("displays");
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [catalogError, setCatalogError] = useState("");
  const [projects, setProjects] = useState<VikunjaProject[] | null>(null);
  const [streams, setStreams] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");

  const onLoggedOut = useRef(props.onLoggedOut);
  onLoggedOut.current = props.onLoggedOut;
  const handle = useCallback((err: unknown) => {
    if (err instanceof ApiError && err.status === 401) onLoggedOut.current();
    else setNotice((err as Error).message);
  }, []);

  const loadLookups = useCallback((cfg: AppConfig) => {
    if (cfg.connections.ha.url && cfg.connections.ha.token) {
      api.catalog().then((c) => { setCatalog(c); setCatalogError(""); }).catch((e: Error) => setCatalogError(e.message));
    } else {
      setCatalog(null);
      setCatalogError("Home Assistant isn't set up yet. Add it under Connections.");
    }
    if (cfg.connections.vikunja.url && cfg.connections.vikunja.token) {
      api.vikunjaProjects().then(setProjects).catch(() => setProjects(null));
    } else setProjects(null);
    if (cfg.connections.go2rtc.url) {
      api.go2rtcStreams().then(setStreams).catch(() => setStreams(null));
    } else setStreams(null);
  }, []);

  useEffect(() => {
    api
      .getConfig()
      .then((cfg) => {
        setSaved(cfg);
        setDraft(cfg);
        loadLookups(cfg);
        if (!cfg.connections.ha.url) setTab("connections");
      })
      .catch(handle);
  }, [handle, loadLookups]);

  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!draft) return <p class="loading">Loading…</p>;

  const save = async () => {
    setSaving(true);
    setNotice("");
    try {
      const next = await api.saveConfig(draft);
      const connectionsChanged = JSON.stringify(next.connections) !== JSON.stringify(saved?.connections);
      setSaved(next);
      setDraft(next);
      setNotice("Saved. Displays pick up changes within a minute.");
      if (connectionsChanged) loadLookups(next);
    } catch (err) {
      handle(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div class="admin">
      <header class="topbar">
        <strong>HADash admin</strong>
        <nav class="tabs">
          {(["connections", "displays", "alerts", "logging"] as Tab[]).map((t) => (
            <button type="button" key={t} class={tab === t ? "active" : ""} onClick={() => setTab(t)}>
              {t[0]!.toUpperCase() + t.slice(1)}
            </button>
          ))}
        </nav>
        <span class="spacer" />
        {catalog && <span class="muted">HA {catalog.haVersion}</span>}
        <button type="button" onClick={() => api.logout().finally(props.onLoggedOut)}>Log out</button>
      </header>

      {catalogError && tab !== "connections" && tab !== "logging" && <div class="banner">{catalogError}</div>}

      <main class="content">
        {tab === "connections" && (
          <ConnectionsTab value={draft.connections} onChange={(connections) => setDraft({ ...draft, connections })} />
        )}
        {tab === "displays" && (
          <DisplaysTab
            displays={draft.displays}
            catalog={catalog}
            projects={projects}
            streams={streams}
            musicAssistantUrl={draft.connections.musicAssistant.url}
            onChange={(displays) =>
              setDraft({
                ...draft,
                displays,
                // Keep alert targets in step with deleted displays.
                alertRules: draft.alertRules.map((r) => ({
                  ...r,
                  displays: r.displays.filter((id) => displays.some((d) => d.id === id)),
                })),
              })
            }
          />
        )}
        {tab === "alerts" && (
          <AlertsTab rules={draft.alertRules} displays={draft.displays} catalog={catalog} onChange={(alertRules) => setDraft({ ...draft, alertRules })} />
        )}
        {tab === "logging" && <LoggingTab onError={handle} />}
      </main>

      {/* The Logging tab saves as it goes, so the save bar shows there only for unsaved config. */}
      {(tab !== "logging" || dirty) && <footer class={`savebar ${dirty ? "savebar--dirty" : ""}`}>
        <span>{notice || (dirty ? "You have unsaved changes." : "All changes saved.")}</span>
        <span class="spacer" />
        <button type="button" disabled={!dirty || saving} onClick={() => setDraft(saved)}>Discard</button>
        <button type="button" class="btn-primary" disabled={!dirty || saving} onClick={save}>
          {saving ? "Saving…" : "Save"}
        </button>
      </footer>}
    </div>
  );
}

function App() {
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const refresh = () => api.status().then(setStatus).catch(() => setStatus(null));
  useEffect(() => {
    refresh();
  }, []);
  if (!status) return <p class="loading">Loading…</p>;
  if (!status.loggedIn) return <PasswordForm setup={status.needsSetup} onDone={refresh} />;
  return <Admin onLoggedOut={refresh} />;
}


render(<App />, document.getElementById("app")!);
