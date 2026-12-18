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
