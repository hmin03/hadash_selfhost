/** Stream names configured in go2rtc (Frigate's bundled instance). */
export async function listGo2rtcStreams(url: string): Promise<string[]> {
  if (!url) throw new Error("go2rtc URL is required");
  const res = await fetch(`${url}/api/streams`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`go2rtc returned HTTP ${res.status}`);
  const body = (await res.json()) as Record<string, unknown> | null;
  return Object.keys(body ?? {}).sort();
}
