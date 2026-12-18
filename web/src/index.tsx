import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import "./index.css";

interface DisplaySummary {
  id: string;
  name: string;
  kind: string;
}

function Landing() {
  const [displays, setDisplays] = useState<DisplaySummary[] | null>(null);
  useEffect(() => {
    fetch("/api/displays")
      .then((r) => r.json())
      .then(setDisplays)
      .catch(() => setDisplays([]));
  }, []);
  return (
    <main class="landing">
      <h1>HADash</h1>
      <p>Open a display on its device, or configure everything in the admin page.</p>
      <ul>
        {displays?.map((d) => (
          <li key={d.id}>
            <a href={`/d/${encodeURIComponent(d.id)}`}>{d.name}</a> <span class="kind">{d.kind}</span>
          </li>
        ))}
      </ul>
      <p>
        <a class="admin" href="/admin">Admin</a>
      </p>
    </main>
  );
}

render(<Landing />, document.getElementById("app")!);
