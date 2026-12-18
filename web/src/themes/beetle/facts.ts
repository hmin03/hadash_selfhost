export type BeetleShape = "hercules" | "atlas" | "stag" | "goliath" | "titan" | "rhino" | "forked";

export interface BeetleFact {
  name: string;
  latin: string;
  size: string;
  home: string;
  /** Kid-friendly facts. The one on the card changes each time the list comes round again. */
  facts: string[];
  /** What the adults eat. */
  diet: string;
  /** Where the grubs live and for how long. */
  grub: string;
  /** How long adults live. */
  adultLife: string;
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
    facts: [
      "Its shell can change from olive-yellow to black when the air gets humid.",
      "Only the males have horns. They use them like pincers to lift and toss rivals.",
      "It's one of the longest beetles in the world, horn included.",
      "Its grub can grow longer than a grown-up's finger before it becomes a beetle.",
    ],
    diet: "Adults eat fallen, rotting fruit.",
    grub: "Grubs live in rotting logs for up to about 2 years.",
    adultLife: "A few months.",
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
    facts: [
      "Its grubs can weigh up to 100 grams, about as much as a bar of soap.",
      "It's a flower chafer, so it flies with its wing covers almost closed and slides its wings out the sides.",
      "Males have a small Y-shaped horn on their head. Females don't.",
      "Adults are among the heaviest insects in the world.",
    ],
    diet: "Adults drink tree sap and eat soft fruit.",
    grub: "Grubs live in the soil and feed on rotting plants.",
    adultLife: "A few months.",
    shape: "goliath",
    shell: ["#5a3a24", "#7a5634"],
    thorax: "#e9e2cf",
  },
  {
    name: "Atlas beetle",
    latin: "Chalcosoma atlas",
    size: "Up to 13 cm long",
    home: "Southeast Asia",
    facts: [
      "Males have three big horns and use them to wrestle rivals off branches.",
      "Its name Chalcosoma means \"bronze body\" because of its metal-like shine.",
      "Only the males have the three long horns.",
      "Its grubs can be grumpy and will bite each other if they're kept together.",
    ],
    diet: "Adults drink tree sap and eat soft fruit.",
    grub: "Grubs eat rotting wood and leaves for about a year.",
    adultLife: "A few months.",
    shape: "atlas",
    shell: ["#27352a", "#4c6b52"],
    thorax: "#1f2a22",
  },
  {
    name: "Titan beetle",
    latin: "Titanus giganteus",
    size: "Up to about 16.7 cm long",
    home: "The Amazon rainforest",
    facts: [
      "Its jaws are strong enough to snap a pencil, and scientists have never found its grub.",
      "Adults probably don't eat at all. They live just long enough to find a mate.",
      "When it's scared, it can make a loud hissing sound.",
      "Males fly at night and are sometimes drawn to bright lights.",
    ],
    diet: "Adults probably don't eat.",
    grub: "Nobody has found one yet! Scientists think they tunnel inside dead wood for years.",
    adultLife: "A few weeks.",
    shape: "titan",
    shell: ["#4b2c1a", "#6d432a"],
    thorax: "#3a2214",
  },
  {
    name: "Elephant beetle",
    latin: "Megasoma elephas",
    size: "Up to 12 cm long",
    home: "Southern Mexico to South America",
    facts: [
      "Its body is covered in tiny golden hairs that make it look fuzzy.",
      "Its long horn is shaped a bit like an elephant's trunk, which is how it got its name.",
      "Males use their horns to wrestle each other.",
      "It's one of the biggest beetles in the Americas.",
    ],
    diet: "Adults drink tree sap and eat soft fruit.",
    grub: "Grubs live in rotting logs for a few years.",
    adultLife: "A few months.",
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
    facts: [
      "It's one of the heaviest beetles in North America, and it's harmless to people.",
      "Its greenish-gray shell has dark spots, and the spots are a little different on every beetle.",
      "Like its bigger cousin, its shell can turn darker when the air is damp.",
      "Only the males have horns.",
    ],
    diet: "Adults drink tree sap and eat rotting fruit.",
    grub: "Grubs live in rotting stumps and tree holes for 1 to 2 years.",
    adultLife: "A few months.",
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
    facts: [
      "Its grubs live inside rotting wood for several years before they become adults.",
      "Males use their big jaws like antlers to wrestle, which is why they're called stag beetles.",
      "It's one of the biggest beetles in Europe.",
      "Many countries protect it because the old woodlands it needs are disappearing.",
    ],
    diet: "Adults sip tree sap and sweet juices, and some barely eat.",
    grub: "Grubs eat rotting wood underground for 3 to 7 years.",
    adultLife: "A few weeks in summer.",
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
    facts: [
      "Its jaws can be almost as long as the rest of its body.",
      "It's one of the longest stag beetles in the world.",
      "Its long jaws have little teeth along the inside edge for gripping rivals.",
      "Males use their jaws to wrestle over the best feeding spots.",
    ],
    diet: "Adults drink tree sap and eat soft fruit.",
    grub: "Grubs eat rotting wood.",
    adultLife: "A few months.",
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
    facts: [
      "Its shell shimmers green, gold, purple and red, like a rainbow.",
      "The males' jaws curve upward at the tips.",
      "It's the only species in its group, so it has no close cousins.",
      "It's a popular pet beetle with collectors around the world.",
    ],
    diet: "Adults drink tree sap and eat soft fruit.",
    grub: "Grubs eat rotting wood for a year or more.",
    adultLife: "Several months.",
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
    facts: [
      "Many kids in Japan keep them as pets and hold friendly beetle sumo matches.",
      "In Japanese it's called kabutomushi, which means \"helmet bug\".",
      "Its whole life, from egg to adult, takes about one year.",
      "Adults come out in summer and are busiest at night.",
    ],
    diet: "Adults drink tree sap, especially from oak trees, and eat fruit.",
    grub: "Grubs live in leaf litter and compost for most of the year.",
    adultLife: "About 1 to 3 months in summer.",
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
    facts: [
      "Males have three horns, and on summer nights they often fly to porch lights.",
      "It's one of the biggest beetles in the United States.",
      "Females have no horns, just a small bump.",
      "Its grubs grow inside rotting stumps and logs.",
    ],
    diet: "Adults eat very little.",
    grub: "Grubs eat rotting wood in old stumps and logs.",
    adultLife: "A few weeks to months.",
    shape: "atlas",
    shell: ["#5a2e1a", "#7c4428"],
    thorax: "#4a2414",
  },
  {
    name: "Actaeon beetle",
    latin: "Megasoma actaeon",
    size: "Up to 13.5 cm long",
    home: "Northern South America",
    facts: [
      "It's one of the heaviest insects on Earth. A big grub can weigh around 200 grams.",
      "It's very wide and chunky, like a little tank.",
      "Only the males have the long horns.",
      "It's one of the heaviest beetles in the world.",
    ],
    diet: "Adults drink tree sap and eat soft fruit.",
    grub: "Grubs eat rotting wood for up to about 3 years.",
    adultLife: "A few months.",
    shape: "rhino",
    shell: ["#1c1a18", "#3a3632"],
    thorax: "#171513",
    horn: 0.9,
  },
];

/** Small seeded PRNG so every display picks the same order for a given round. */
function rng(seed: number) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** The order beetles are shown in during one round. Each round is shuffled differently. */
export function roundOrder(round: number, count = BEETLES.length): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  const next = rng(round * 2654435761 + 1);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

/** Local days since 1 Jan 2026, so the rotation doesn't restart every January. */
function dayNumber(now: Date): number {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((today.getTime() - new Date(2026, 0, 1).getTime()) / 86_400_000);
}

export interface DailyBeetle {
  beetle: BeetleFact;
  /** The fact for this round. */
  fact: string;
  /** Which pass through the list this is, from 0. */
  round: number;
}

/**
 * One beetle per day. After every beetle has had a turn, a new round starts
 * with a fresh shuffled order and the next fact for each beetle, so the card
 * keeps showing something new. A round never starts with the beetle that
 * ended the round before.
 */
export function beetleOfTheDay(now: Date): DailyBeetle {
  const n = BEETLES.length;
  const day = Math.max(0, dayNumber(now));
  const round = Math.floor(day / n);
  const order = roundOrder(round);
  if (round > 0 && order[0] === roundOrder(round - 1)[n - 1]) [order[0], order[1]] = [order[1]!, order[0]!];
  const beetle = BEETLES[order[day % n]!]!;
  return { beetle, fact: beetle.facts[round % beetle.facts.length]!, round };
}
