export interface VikunjaProject {
  id: number;
  title: string;
  parent_project_id: number;
  is_archived: boolean;
}

async function vikunjaGet<T>(url: string, token: string, path: string): Promise<T> {
  if (!url || !token) throw new Error("Vikunja URL and token are required");
  const res = await fetch(`${url}/api/v1${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 401 || res.status === 403) throw new Error("Vikunja rejected the API token");
  if (!res.ok) throw new Error(`Vikunja returned HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function listVikunjaProjects(url: string, token: string): Promise<VikunjaProject[]> {
  const projects: VikunjaProject[] = [];
  for (let page = 1; page <= 20; page++) {
    const batch = await vikunjaGet<VikunjaProject[]>(url, token, `/projects?per_page=50&page=${page}`);
    if (!Array.isArray(batch) || batch.length === 0) break;
    projects.push(...batch);
    if (batch.length < 50) break;
  }
  return projects
    .filter((p) => p.id > 0 && !p.is_archived)
    .map(({ id, title, parent_project_id, is_archived }) => ({ id, title, parent_project_id, is_archived }));
}

export interface VikunjaTask {
  id: number;
  title: string;
  done: boolean;
  done_at: string | null;
  due_date: string | null;
  priority: number;
  project_id: number;
  position: number;
  description?: string;
  labels?: { title: string; hex_color?: string }[] | null;
}

/** What a dashboard gets: the task, its notes as plain text and its label names. No assignees, comments or attachments. */
export interface DisplayTask {
  id: number;
  title: string;
  done: boolean;
  due: string | null;
  priority: number;
  /** Plain text, "" when there are none. */
  description: string;
  labels: string[];
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/**
 * Vikunja keeps task descriptions as editor HTML. Turn it into plain text with
 * line breaks and bullets, so a dashboard can show it without rendering HTML.
 */
export function descriptionText(html: string | null | undefined): string {
  if (!html) return "";
  const text = html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>\s*(<p[^>]*>)?/gi, "\n• ")
    .replace(/<input[^>]*checked[^>]*>/gi, "☑ ")
    .replace(/<input[^>]*>/gi, "☐ ")
    .replace(/<\/(p|div|h[1-6]|li|ul|ol|blockquote|pre|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const code = e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    });
  return text
    .split("\n")
    .map((l) => l.replace(/[ \t\u00a0]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\n\n(?=• )/g, "\n")
    .trim();
}

function toDisplayTask(t: VikunjaTask): DisplayTask {
  return {
    id: t.id,
    title: t.title,
    done: t.done,
    due: cleanDate(t.due_date),
    priority: t.priority ?? 0,
    description: descriptionText(t.description),
    labels: (t.labels ?? []).map((l) => l.title).filter(Boolean),
  };
}

interface VikunjaView {
  id: number;
  view_kind: string;
  position: number;
}

const cleanDate = (d: string | null | undefined) => (d && !d.startsWith("0001-01-01") ? d : null);

async function vikunjaSend<T>(url: string, token: string, method: string, path: string, body?: unknown): Promise<T> {
  if (!url || !token) throw new Error("Vikunja URL and token are required");
  const res = await fetch(`${url}/api/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 401 || res.status === 403) throw new Error("Vikunja rejected the API token");
  if (res.status === 404) throw Object.assign(new Error("Not found in Vikunja"), { status: 404 });
  if (!res.ok) throw new Error(`Vikunja returned HTTP ${res.status}`);
  return (await res.json()) as T;
}

/** The project's list view, which the task listing endpoint needs. */
async function listViewId(url: string, token: string, projectId: number): Promise<number> {
  const views = await vikunjaSend<VikunjaView[]>(url, token, "GET", `/projects/${projectId}/views`);
  const sorted = [...views].sort((a, b) => a.position - b.position);
  const view = sorted.find((v) => v.view_kind === "list") ?? sorted[0];
  if (!view) throw new Error("Project has no views");
  return view.id;
}

/**
 * Open tasks plus tasks finished today, so a dashboard can show progress.
 * "Today" uses the server's time zone (TZ in docker-compose.yml).
 */
export async function listProjectTasks(
  url: string,
  token: string,
  projectId: number,
): Promise<DisplayTask[]> {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const viewId = await listViewId(url, token, projectId);
  const fetchFiltered = async (filter: string) => {
    const q = new URLSearchParams({
      filter,
      filter_timezone: timeZone,
      per_page: "100",
      sort_by: "position",
      order_by: "asc",
    });
    const tasks = await vikunjaSend<VikunjaTask[] | null>(url, token, "GET", `/projects/${projectId}/views/${viewId}/tasks?${q}`);
    return Array.isArray(tasks) ? tasks : [];
  };
  const [open, done] = await Promise.all([
    fetchFiltered("done = false"),
    fetchFiltered("done = true && done_at >= now/d"),
  ]);
  const seen = new Set<number>();
  const out: DisplayTask[] = [];
  for (const t of [...open, ...done]) {
    if (seen.has(t.id) || t.project_id !== projectId) continue;
    seen.add(t.id);
    out.push(toDisplayTask(t));
  }
  return out;
}

/** Tasks from several projects, in the order the projects are given. */
export async function listProjectsTasks(url: string, token: string, projectIds: number[]): Promise<DisplayTask[]> {
  const lists = await Promise.all(projectIds.map((id) => listProjectTasks(url, token, id)));
  const seen = new Set<number>();
  return lists.flat().filter((t) => !seen.has(t.id) && seen.add(t.id));
}

/** Mark a task done or not done, but only if it belongs to one of the given projects. */
export async function setTaskDone(
  url: string,
  token: string,
  projectIds: number[],
  taskId: number,
  done: boolean,
): Promise<DisplayTask> {
  const task = await vikunjaSend<VikunjaTask & Record<string, unknown>>(url, token, "GET", `/tasks/${taskId}`);
  if (!projectIds.includes(task.project_id)) throw Object.assign(new Error("Task is not in this display's projects"), { status: 403 });
  // Vikunja's update replaces the whole task, so send it back with only `done` changed.
  const updated = await vikunjaSend<VikunjaTask>(url, token, "POST", `/tasks/${taskId}`, { ...task, done });
  return toDisplayTask(updated);
}

