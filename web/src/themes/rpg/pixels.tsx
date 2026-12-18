import type { WeatherIcon } from "../../../../shared/weather.js";

/**
 * Original pixel art for the RPG theme, drawn as SVG rects so it stays crisp
 * at any size. Each sprite is rows of palette letters; "." is transparent.
 */

const PALETTE: Record<string, string> = {
  Y: "#ffd83a",
  O: "#ff9a1f",
  W: "#ffffff",
  G: "#8c93a3",
  D: "#4a5060",
  B: "#4fb2ff",
  R: "#ff2a2a",
  P: "#d38cff",
  K: "#000000",
  C: "#3fe0d0",
};

export function Pixel(props: { rows: string[]; size?: number | string; class?: string; title?: string; colors?: Record<string, string> }) {
  const h = props.rows.length;
  const w = Math.max(...props.rows.map((r) => r.length));
  const rects = [];
  for (let y = 0; y < h; y++) {
    const row = props.rows[y]!;
    for (let x = 0; x < row.length; x++) {
      const ch = row[x]!;
      if (ch === ".") continue;
      const fill = props.colors?.[ch] ?? PALETTE[ch] ?? "#fff";
      rects.push(<rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} fill={fill} />);
    }
  }
  return (
    <svg
      class={props.class}
      viewBox={`0 0 ${w} ${h}`}
      width={props.size}
      height={props.size}
      shape-rendering="crispEdges"
      role={props.title ? "img" : "presentation"}
      aria-label={props.title}
    >
      {rects}
    </svg>
  );
}

export const HEART = [
  ".RR.RR.",
  "RRRRRRR",
  "RRRRRRR",
  ".RRRRR.",
  "..RRR..",
  "...R...",
];

const SUN = [
  ".....YY.....",
  ".Y...YY...Y.",
  "..Y......Y..",
  "....YYYY....",
  "...YYYYYY...",
  "YY.YYYYYY.YY",
  "YY.YYYYYY.YY",
  "...YYYYYY...",
  "....YYYY....",
  "..Y......Y..",
  ".Y...YY...Y.",
  ".....YY.....",
];

const MOON = [
  "....YYYY....",
  "..YYYY......",
  ".YYYY.......",
  ".YYY........",
  "YYYY........",
  "YYYY........",
  "YYYY........",
  "YYYYY.......",
  ".YYYYY....Y.",
  ".YYYYYYYYYY.",
  "..YYYYYYYY..",
  "....YYYY....",
];

const CLOUD_TOP = [
  "............",
  "....WWW.....",
  "...WWWWW....",
  ".WWWWWWWWW..",
  "WWWWWWWWWWWW",
  "WWWWWWWWWWWW",
  ".GGGGGGGGGG.",
];

const sprites: Record<WeatherIcon, string[]> = {
  sun: SUN,
  moon: MOON,
  cloud: [...CLOUD_TOP, "............", "............", "............", "............", "............"],
  partly: [
    "..Y.........",
    "Y.YY.Y......",
    ".YYYY.......",
    "YYYYYY......",
    ".YYYWWW.....",
    "Y.YWWWWW....",
    "..WWWWWWWW..",
    ".WWWWWWWWWW.",
    "WWWWWWWWWWWW",
    ".GGGGGGGGGG.",
    "............",
    "............",
  ],
  rain: [...CLOUD_TOP.map((r) => r.replace(/G/g, "D").replace(/W/g, "G")), "..B...B...B.", ".B...B...B..", "...B...B...B", "..B...B...B.", "............"],
  storm: [...CLOUD_TOP.map((r) => r.replace(/W/g, "D")), ".....YY.....", "....YY......", "...YYYYY....", ".....YY.....", "....Y......."],
  snow: [...CLOUD_TOP, "..W....W....", ".WWW..WWW...", "..W....W..W.", ".........WWW", "..........W."],
  fog: ["............", "............", "GGGGGGGGG...", "............", "..GGGGGGGGGG", "............", "GGGGGGGGGG..", "............", "...GGGGGGGGG", "............", "GGGGGGG.....", "............"],
  wind: ["............", ".......WW...", "........W...", "WWWWWWWWW...", "............", "..........W.", "WWWWWWWWWWW.", "............", "WWWWWWW.....", ".......W....", "......WW....", "............"],
};

export function WeatherSprite(props: { icon: WeatherIcon; size: number | string; class?: string }) {
  return <Pixel rows={sprites[props.icon]} size={props.size} class={props.class} title={props.icon} />;
}

/** Small icons for room-control buttons, by domain. */
const CONTROL: Record<string, string[]> = {
  light: [
    "...YYYY...",
    "..YYYYYY..",
    ".YYYYYYYY.",
    ".YYYYYYYY.",
    ".YYYYYYYY.",
    "..YYYYYY..",
    "...YYYY...",
    "...GGGG...",
    "...GGGG...",
    "....GG....",
  ],
  switch: [
    "..WWWWWW..",
    "..W....W..",
    "..W.YY.W..",
    "..W.YY.W..",
    "..W.YY.W..",
    "..W....W..",
    "..W....W..",
    "..W....W..",
    "..WWWWWW..",
    "..........",
  ],
  fan: [
    "...CC.....",
    "...CCC....",
    "....CC....",
    "CC..W..CCC",
    "CCCWWWCCC.",
    ".CCCWWWCCC",
    "CCC..W..CC",
    "....CC....",
    "....CCC...",
    ".....CC...",
  ],
  climate: [
    "....RR....",
    "...W..W...",
    "...W..W...",
    "...WRRW...",
    "...WRRW...",
    "...WRRW...",
    "..WRRRRW..",
    "..WRRRRW..",
    "...WRRW...",
    "....WW....",
  ],
  cover: [
    "WWWWWWWWWW",
    "WGGGGGGGGW",
    "WGGGGGGGGW",
    "WGGGGGGGGW",
    "WBBBBBBBBW",
    "WBBBBBBBBW",
    "WBBBBBBBBW",
    "WBBBBBBBBW",
    "WWWWWWWWWW",
    "..........",
  ],
  scene: [
    "....YY....",
    "....YY....",
    "...YYYY...",
    "YYYYYYYYYY",
    ".YYYYYYYY.",
    "..YYYYYY..",
    "..YYYYYY..",
    ".YYY..YYY.",
    ".YY....YY.",
    "..........",
  ],
  lock: [
    "...WWWW...",
    "..W....W..",
    "..W....W..",
    ".YYYYYYYY.",
    ".YYYYYYYY.",
    ".YYYKKYYY.",
    ".YYYKKYYY.",
    ".YYYYYYYY.",
    ".YYYYYYYY.",
    "..........",
  ],
  media: [
    ".....PPPP.",
    ".....P..P.",
    ".....P..P.",
    ".....P..P.",
    ".....P..P.",
    "..PPPP.PP.",
    ".PPPPPPPP.",
    ".PPPP.PP..",
    "..PP......",
    "..........",
  ],
  vacuum: [
    "...GGGG...",
    ".GGWWWWGG.",
    "GWWWWWWWWG",
    "GWWCWWCWWG",
    "GWWWWWWWWG",
    "GWWWWWWWWG",
    ".GGWWWWGG.",
    "...GGGG...",
    "..........",
    "..........",
  ],
  sensor: [
    "..WWWWWW..",
    ".W......W.",
    "W...C....W",
    "W....C...W",
    "W.....C..W",
    "W..WWW...W",
    ".W......W.",
    "..WWWWWW..",
    "..........",
    "..........",
  ],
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

export function ControlSprite(props: { domain: string; dim?: boolean; size: number | string }) {
  const rows = CONTROL[DOMAIN_ICON[props.domain] ?? "sensor"]!;
  const colors = props.dim ? { Y: "#6b6248", C: "#2d6b65", P: "#5d4a6b", R: "#6b2a2a", B: "#2a4c6b" } : undefined;
  return <Pixel rows={rows} size={props.size} colors={colors} />;
}
