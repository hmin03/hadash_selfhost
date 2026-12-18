export type BeetleShape = "hercules" | "atlas" | "stag" | "goliath" | "titan" | "rhino" | "forked";

export interface BeetleFact {
  name: string;
  latin: string;
  size: string;
  home: string;
  fact: string;
  shape: BeetleShape;
  /** Shell colours: base and highlight. */
  shell: [string, string];
  /** Pronotum/head colour. */
  thorax: string;
  /** Horn length multiplier for long-horned species. */
  horn?: number;
}

/** Big beetles, one per day. Facts are written for kids and rounded. */
export const BEETLES: BeetleFact[] = [
  {
    name: "Hercules beetle",
    latin: "Dynastes hercules",
    size: "Up to 17 cm long, horn included",
    home: "Rainforests of Central and South America",
    fact: "Its shell can change from olive-yellow to black when the air gets humid.",
    shape: "hercules",
    shell: ["#b5a24e", "#d9c978"],
    thorax: "#1d1a16",
    horn: 1.3,
  },
  {
    name: "Goliath beetle",
    latin: "Goliathus goliatus",
    size: "Up to 11 cm long",
    home: "Forests of Central and West Africa",
    fact: "Its grubs can weigh up to 100 grams, about as much as a bar of soap.",
    shape: "goliath",
    shell: ["#5a3a24", "#7a5634"],
    thorax: "#e9e2cf",
  },
  {
    name: "Atlas beetle",
    latin: "Chalcosoma atlas",
    size: "Up to 13 cm long",
    home: "Southeast Asia",
    fact: "Males have three big horns and use them to wrestle rivals off branches.",
    shape: "atlas",
    shell: ["#27352a", "#4c6b52"],
    thorax: "#1f2a22",
  },
  {
    name: "Titan beetle",
    latin: "Titanus giganteus",
    size: "Up to about 16.7 cm long",
    home: "The Amazon rainforest",
    fact: "Its jaws are strong enough to snap a pencil, and scientists have never found its grub.",
    shape: "titan",
    shell: ["#4b2c1a", "#6d432a"],
    thorax: "#3a2214",
  },
  {
    name: "Elephant beetle",
    latin: "Megasoma elephas",
    size: "Up to 12 cm long",
    home: "Southern Mexico to South America",
    fact: "Its body is covered in tiny golden hairs that make it look fuzzy.",
    shape: "rhino",
    shell: ["#6b4a2b", "#9a7448"],
    thorax: "#4e341e",
    horn: 1.4,
  },
  {
    name: "Eastern Hercules beetle",
    latin: "Dynastes tityus",
    size: "Up to 6 cm long",
    home: "The eastern and southern United States",
    fact: "It's one of the heaviest beetles in North America, and it's harmless to people.",
    shape: "hercules",
    shell: ["#b8a46a", "#d8c890"],
    thorax: "#8f7d50",
    horn: 0.8,
  },
  {
    name: "European stag beetle",
    latin: "Lucanus cervus",
    size: "Up to 7.5 cm long",
    home: "Old woodlands across Europe",
    fact: "Its grubs live inside rotting wood for several years before they become adults.",
    shape: "stag",
    shell: ["#4a2618", "#6e3a24"],
    thorax: "#2a1610",
    horn: 1,
  },
  {
    name: "Giraffe stag beetle",
    latin: "Prosopocoilus giraffa",
    size: "Up to about 12 cm long",
    home: "South and Southeast Asia",
    fact: "Its jaws can be almost as long as the rest of its body.",
    shape: "stag",
    shell: ["#1e1a17", "#3a332d"],
    thorax: "#1a1613",
    horn: 1.6,
  },
  {
    name: "Rainbow stag beetle",
    latin: "Phalacrognathus muelleri",
    size: "Up to 7 cm long",
    home: "Rainforests of northeast Australia",
    fact: "Its shell shimmers green, gold, purple and red, like a rainbow.",
    shape: "stag",
    shell: ["#2e7d4f", "#c9a227"],
    thorax: "#6a2c7a",
    horn: 0.9,
  },
  {
    name: "Japanese rhinoceros beetle",
    latin: "Trypoxylus dichotomus",
    size: "Up to 8 cm long",
    home: "Japan, Korea, China and Taiwan",
    fact: "Many kids in Japan keep them as pets and hold friendly beetle sumo matches.",
    shape: "forked",
    shell: ["#4a2414", "#6e3a1e"],
    thorax: "#3a1c10",
    horn: 1.1,
  },
  {
    name: "Ox beetle",
    latin: "Strategus aloeus",
    size: "Up to 6 cm long",
    home: "The southern United States to South America",
    fact: "Males have three horns, and on summer nights they often fly to porch lights.",
    shape: "atlas",
    shell: ["#5a2e1a", "#7c4428"],
    thorax: "#4a2414",
  },
  {
    name: "Actaeon beetle",
    latin: "Megasoma actaeon",
    size: "Up to 13.5 cm long",
    home: "Northern South America",
    fact: "It's one of the heaviest insects on Earth. A big grub can weigh around 200 grams.",
    shape: "rhino",
    shell: ["#1c1a18", "#3a3632"],
    thorax: "#171513",
    horn: 0.9,
  },
];

export function beetleOfTheDay(now: Date): BeetleFact {
  const start = new Date(now.getFullYear(), 0, 0);
  const day = Math.floor((now.getTime() - start.getTime()) / 86_400_000);
  return BEETLES[day % BEETLES.length]!;
}
