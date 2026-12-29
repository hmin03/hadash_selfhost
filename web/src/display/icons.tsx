import type { WeatherIcon } from "../../../shared/weather.js";

/** Simple stroked line icons (original), sized by font-size. */

const CLOUD = "M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 11.6 3.25 3.25 0 0 0 7 18z";
const CLOUD_HIGH = "M7 14h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 7.6 3.25 3.25 0 0 0 7 14z";

const WEATHER: Record<WeatherIcon, string[]> = {
  sun: ["M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z", "M12 2v2", "M12 20v2", "M2 12h2", "M20 12h2", "M4.9 4.9l1.4 1.4", "M17.7 17.7l1.4 1.4", "M4.9 19.1l1.4-1.4", "M17.7 6.3l1.4-1.4"],
  moon: ["M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"],
  partly: ["M8 3v1.5", "M3 8h1.5", "M4.5 4.5l1 1", "M11.5 4.5l-1 1", "M5.6 10.4A3.5 3.5 0 1 1 11 6.2", CLOUD],
  cloud: [CLOUD],
  rain: [CLOUD_HIGH, "M8 17l-1 3", "M12 17l-1 3", "M16 17l-1 3"],
  storm: [CLOUD_HIGH, "M12.5 15l-2 3.5h3l-2 3.5"],
  snow: [CLOUD_HIGH, "M8 18h.01", "M12 18h.01", "M16 18h.01", "M10 21h.01", "M14 21h.01"],
  fog: ["M4 9h16", "M3 13h18", "M5 17h14"],
  wind: ["M3 9h11a3 3 0 1 0-3-3", "M3 13h15a3 3 0 1 1-3 3", "M3 17h7"],
};

const CONTROL: Record<string, string[]> = {
  light: ["M9 18h6", "M10 21h4", "M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3z"],
  switch: ["M12 3v8", "M6.3 6.3a8 8 0 1 0 11.4 0"],
  fan: ["M12 12m-1.5 0a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0", "M12 10.5C12 6 13 3 16 3s3 4.5-4 7.5", "M13.3 12.8c3.9 2.2 6 4.7 4.5 7.3s-5.5.9-6.4-6.7", "M10.7 12.8c-3.9 2.2-7.1 2.8-8.6.2s1.9-5.4 8.6-1.6"],
  climate: ["M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z", "M12 9v8"],
  cover: ["M4 4h16", "M5 4v12", "M19 4v12", "M5 8h14", "M5 12h14", "M5 16h14", "M12 16v4"],
  scene: ["M12 3l2.6 5.6 6.1.7-4.5 4.1 1.2 6L12 16.4l-5.4 3 1.2-6-4.5-4.1 6.1-.7z"],
  lock: ["M6 11h12v9H6z", "M8.5 11V8a3.5 3.5 0 0 1 7 0v3"],
  media: ["M9 18V5l11-2v13", "M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M17 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"],
  vacuum: ["M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z", "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"],
  sensor: ["M4 16a8 8 0 1 1 16 0", "M12 16l4-4"],
};

const DOMAIN_ICON: Record<string, string> = {
  light: "light",
  switch: "switch",
  input_boolean: "switch",
  automation: "switch",
  fan: "fan",
  climate: "climate",
  cover: "cover",
  scene: "scene",
  script: "scene",
  button: "scene",
  input_button: "scene",
  lock: "lock",
  media_player: "media",
  vacuum: "vacuum",
};

function Stroke(props: { paths: string[]; class?: string; label?: string }) {
  return (
    <svg
      class={`hd-icon ${props.class ?? ""}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      role={props.label ? "img" : "presentation"}
      aria-label={props.label}
    >
      {props.paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

export function WeatherGlyph(props: { icon: WeatherIcon; class?: string }) {
  return <Stroke paths={WEATHER[props.icon]} class={`${props.class ?? ""} hd-wx-${props.icon}`} label={props.icon} />;
}

export function ControlGlyph(props: { domain: string; class?: string }) {
  return <Stroke paths={CONTROL[DOMAIN_ICON[props.domain] ?? "sensor"]!} class={props.class} />;
}

export function CarIcon() {
  return (
    <svg class="ev-car" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M3 17v-4l2.2-6h13.6L21 13v4z" />
      <path d="M3.5 12.5h17" />
      <path d="M5 17v2M19 17v2M7 15h.01M17 15h.01" />
    </svg>
  );
}
