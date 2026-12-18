import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

interface Task {
  id: number;
  title: string;
  done: boolean;
  done_at: string | null;
  due_date: string;
  priority: number;
  project_id: number;
  position: number;
  description: string;
}

/** Minimal Vikunja API: views, filtered task listing, task get/update. */
export async function startFakeVikunja(token: string, tasks: Task[]) {
  const requests: { method: string; url: string; body?: unknown }[] = [];
  const readBody = (req: IncomingMessage) =>
    new Promise<string>((r) => {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => r(b));
    });

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const body = await readBody(req);
    requests.push({ method: req.method ?? "", url: url.pathname + url.search, body: body ? JSON.parse(body) : undefined });
    const json = (status: number, data: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(data));
    };
    if (req.headers.authorization !== `Bearer ${token}`) return json(401, { message: "bad token" });

    let m: RegExpMatchArray | null;
    if (url.pathname === "/api/v1/projects") {
      return json(200, [
        { id: 7, title: "kidS chores", parent_project_id: 0, is_archived: false },
        { id: 8, title: "Grown-up stuff", parent_project_id: 0, is_archived: false },
      ]);
    }
    if ((m = url.pathname.match(/^\/api\/v1\/projects\/(\d+)\/views$/))) {
      return json(200, [
        { id: Number(m[1]) * 10 + 2, view_kind: "kanban", position: 2 },
        { id: Number(m[1]) * 10 + 1, view_kind: "list", position: 1 },
      ]);
    }
    if ((m = url.pathname.match(/^\/api\/v1\/projects\/(\d+)\/views\/(\d+)\/tasks$/))) {
      const pid = Number(m[1]);
      if (Number(m[2]) !== pid * 10 + 1) return json(400, { message: "wrong view" });
      const filter = url.searchParams.get("filter") ?? "";
      const wantDone = filter.startsWith("done = true");
      return json(200, tasks.filter((t) => t.project_id === pid && t.done === wantDone));
    }
    if ((m = url.pathname.match(/^\/api\/v1\/tasks\/(\d+)$/))) {
      const task = tasks.find((t) => t.id === Number(m![1]));
      if (!task) return json(404, { message: "not found" });
      if (req.method === "POST") {
        const update = JSON.parse(body) as Task;
        Object.assign(task, update, { done_at: update.done ? new Date().toISOString() : null });
      }
      return json(200, task);
    }
    json(404, { message: "no route" });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    tasks,
    requests,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

export function task(id: number, title: string, project_id: number, done = false): Task {
  return {
    id,
    title,
    done,
    done_at: done ? new Date().toISOString() : null,
    due_date: "0001-01-01T00:00:00Z",
    priority: 0,
    project_id,
    position: id,
    description: "private notes",
  };
}
