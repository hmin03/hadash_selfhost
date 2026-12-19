import { useEffect, useState } from "preact/hooks";
import { LOG_FILE_LIMITS, type LogFileInfo, type LogFileSettings } from "../../../shared/logs.js";
import { api } from "./api.js";

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

type NumKey = keyof typeof LOG_FILE_LIMITS;

/** Log file rotation and retention, saved on its own like the log level. */
export function LogFilesCard(props: { onError: (err: unknown) => void }) {
  const [saved, setSaved] = useState<LogFileSettings | null>(null);
  const [draft, setDraft] = useState<LogFileSettings | null>(null);
  const [list, setList] = useState<LogFileInfo[]>([]);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");

  const refresh = () =>
    api
      .logFiles()
      .then((r) => {
        setList(r.list);
        setSaved(r.files);
        setDraft((d) => d ?? r.files);
      })
      .catch(props.onError);

  useEffect(() => {
    refresh();
    const t = setInterval(() => api.logFiles().then((r) => setList(r.list)).catch(() => {}), 30_000);
    return () => clearInterval(t);
  }, []);

  if (!draft || !saved) return null;
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  const save = async () => {
    setSaving(true);
    setNotice("");
    try {
      const r = await api.saveLogFiles(draft);
      setSaved(r.files);
      setDraft(r.files);
      setList(r.list);
      setNotice("Saved.");
    } catch (err) {
      props.onError(err);
    } finally {
      setSaving(false);
    }
  };

  const num = (key: NumKey, label: string, unit: string, help: string) => (
    <label class="field">
      <span class="field-label">{label}</span>
      <span class="inline">
        <input
          type="number"
          class="narrow"
          min={LOG_FILE_LIMITS[key].min}
          max={LOG_FILE_LIMITS[key].max}
          step={1}
          disabled={!draft.enabled}
          value={draft[key]}
          onInput={(e) => {
            const v = (e.target as HTMLInputElement).valueAsNumber;
            if (Number.isFinite(v)) setDraft({ ...draft, [key]: v });
          }}
        />
        <span class="muted">{unit}</span>
      </span>
      <span class="muted">{help}</span>
    </label>
  );

  const total = list.reduce((n, f) => n + f.bytes, 0);

  return (
    <section class="card logs-files">
      <div class="editor-head">
        <h3>Log files</h3>
        <span class="muted">Saved in the data folder under logs/</span>
      </div>
      <label class="check">
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(e) => setDraft({ ...draft, enabled: (e.target as HTMLInputElement).checked })}
        />
        Save logs to files
      </label>
      <div class="grid3">
        {num("retentionDays", "Keep files for", "days", "Older files are deleted.")}
        {num("maxFileMB", "Start a new file at", "MB", "A new file also starts each day.")}
        {num("maxTotalMB", "Keep at most", "MB in all", "The oldest files go first.")}
      </div>
      <div class="inline">
        <button type="button" class="btn-primary" disabled={!dirty || saving} onClick={save}>
          {saving ? "Saving…" : "Save log file settings"}
        </button>
        {dirty && (
          <button type="button" disabled={saving} onClick={() => setDraft(saved)}>
            Discard
          </button>
        )}
        {notice && !dirty && <span class="ok">{notice}</span>}
      </div>

      <div class="logs-file-head">
        <span class="field-label">
          {list.length} {list.length === 1 ? "file" : "files"}, {size(total)}
        </span>
        <button type="button" onClick={refresh}>Refresh</button>
      </div>
      {list.length > 0 ? (
        <ul class="logs-file-list">
          {list.map((f) => (
            <li key={f.name}>
              <a href={`/api/admin/logs/files/${encodeURIComponent(f.name)}`} download={f.name}>
                {f.name}
              </a>
              {f.current && <span class="chip logs-current">writing</span>}
              <span class="spacer" />
              <span class="muted">{new Date(f.modified).toLocaleString()}</span>
              <span class="muted logs-file-size">{size(f.bytes)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p class="muted">No log files yet.</p>
      )}
    </section>
  );
}
