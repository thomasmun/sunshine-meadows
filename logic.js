/**
 * SUNSHINE MEADOWS — the rules of a small, gentle village.
 *
 * Six pure functions, no imports, no timers, no Date/Math.random. Every random
 * choice comes from the seeded generator carried in `state.seed`, so the same
 * village replays identically and the room can persist it without drift.
 *
 * The world pauses when nobody is in it: the village clock only moves when the
 * client sends a `tick` action. Plants never die. There is no losing state.
 */

export const meta = {
  game: "Sunshine Meadows",
  minPlayers: 1,
  maxPlayers: 1,
};

// ── world constants ────────────────────────────────────────────────────────
const BOUND = 33;
const REACH = 3.6;
const TICK_MIN = 2; // village minutes per clock tick
const DAY = 1440;
const START_MIN = 8 * 60;
const GROW_MIN = 210; // unwatered minutes from seed to bloom
const WATER_MIN = 200; // a watering lasts this long
const PLOT_COUNT = 6;
const HOME_HALF = 4.0;
const GARDEN = { x0: -20, x1: -8, z0: -16, z1: -6 };
const MOMENT_GAP = 110; // minimum village minutes between Little Moments

// ── catalog ───────────────────────────────────────────────────────────────
function item(id, name, kind, price, shape, c1, c2, extra) {
  return Object.assign({ id, name, kind, price, shape, c1, c2 }, extra || {});
}

const ITEMS = {
  // flowers
  daisy: item("daisy", "Blossom Daisy", "flower", 12, "flower", "#fff8e7", "#f7d875"),
  sun_tulip: item("sun_tulip", "Sun Tulip", "flower", 14, "flower", "#f7d875", "#e8913a"),
  bluebell: item("bluebell", "Bluebell", "flower", 18, "flower", "#a9c6ed", "#7f9fdd"),
  sunflower: item("sunflower", "Sunflower", "flower", 22, "flower", "#f5c542", "#8a5a2b"),
  // shells
  scallop: item("scallop", "Pink Scallop", "shell", 10, "shell", "#f3b5b8", "#fff0e8"),
  spiral_shell: item("spiral_shell", "Spiral Shell", "shell", 16, "shell", "#ead7b8", "#c9a882"),
  pearl_shell: item("pearl_shell", "Pearl Shell", "shell", 30, "shell", "#e7f1f5", "#bcd6e0"),
  // mushrooms
  toadstool: item("toadstool", "Little Toadstool", "mushroom", 12, "shroom", "#f4e3d3", "#e06b6b"),
  button_mushroom: item("button_mushroom", "Button Mushroom", "mushroom", 8, "shroom", "#e8d9c3", "#b79b7a"),
  glow_morel: item("glow_morel", "Glow Morel", "mushroom", 34, "shroom", "#dff2c8", "#8fbf6a"),
  // fossils
  ammonite: item("ammonite", "Ammonite", "fossil", 26, "fossil", "#d9cbb6", "#a08d76"),
  leaf_fossil: item("leaf_fossil", "Leaf Fossil", "fossil", 20, "fossil", "#cfc3ac", "#9b8d72"),
  tiny_bone: item("tiny_bone", "Tiny Bone", "fossil", 15, "fossil", "#efe6d6", "#c3b49b"),
  // insects
  ladybird: item("ladybird", "Ladybird", "insect", 14, "bug", "#e05a5a", "#1d1d24"),
  blue_butterfly: item("blue_butterfly", "Blue Butterfly", "insect", 24, "bug", "#8ec5f0", "#5f8fd0"),
  firefly_jar: item("firefly_jar", "Firefly in a Jar", "insect", 28, "bug", "#f7e7a0", "#b9c78a"),
  // fish
  pond_minnow: item("pond_minnow", "Pond Minnow", "fish", 8, "fish", "#bcd6e0", "#8fa9b8"),
  golden_carp: item("golden_carp", "Golden Carp", "fish", 32, "fish", "#f2c46b", "#d99a3c"),
  moonfish: item("moonfish", "Moonfish", "fish", 45, "fish", "#e6eaf5", "#aeb8d6"),
  // treasures
  old_key: item("old_key", "Old Brass Key", "treasure", 30, "treasure", "#d3ac5a", "#8a6a2f"),
  river_glass: item("river_glass", "River Glass", "treasure", 25, "treasure", "#b8e2d4", "#7fb9a6"),
  acorn_charm: item("acorn_charm", "Acorn Charm", "treasure", 18, "treasure", "#c99b6a", "#7d5a34"),
  // crops
  carrot: item("carrot", "Garden Carrot", "crop", 16, "crop", "#ef9a4a", "#7fae5c"),
  strawberry: item("strawberry", "Strawberry", "crop", 20, "crop", "#e8686b", "#7fae5c"),
  tomato: item("tomato", "Sun Tomato", "crop", 18, "crop", "#e2645a", "#7fae5c"),
  pumpkin: item("pumpkin", "Little Pumpkin", "crop", 40, "crop", "#ee9440", "#7fae5c"),
  sun_wheat: item("sun_wheat", "Sun Wheat", "crop", 22, "crop", "#edd27a", "#bda055"),
  corn: item("corn", "Sweet Corn", "crop", 26, "crop", "#f5d06a", "#7fae5c"),
  blueberry: item("blueberry", "Blueberries", "crop", 24, "crop", "#8f8fd6", "#7fae5c"),
  rose: item("rose", "Garden Rose", "flower", 20, "flower", "#e58fa8", "#a9d9a1"),
  // seeds
  carrot_seed: item("carrot_seed", "Carrot Seeds", "seed", 0, "seed", "#ef9a4a", "#e2b280", { buy: 12, grows: "carrot" }),
  strawberry_seed: item("strawberry_seed", "Strawberry Seeds", "seed", 0, "seed", "#e8686b", "#e2b280", { buy: 18, grows: "strawberry" }),
  tomato_seed: item("tomato_seed", "Tomato Seeds", "seed", 0, "seed", "#e2645a", "#e2b280", { buy: 14, grows: "tomato" }),
  pumpkin_seed: item("pumpkin_seed", "Pumpkin Seeds", "seed", 0, "seed", "#ee9440", "#e2b280", { buy: 30, grows: "pumpkin" }),
  wheat_seed: item("wheat_seed", "Wheat Seeds", "seed", 0, "seed", "#edd27a", "#e2b280", { buy: 16, grows: "sun_wheat" }),
  daisy_seed: item("daisy_seed", "Daisy Seeds", "seed", 0, "seed", "#fff8e7", "#e2b280", { buy: 10, grows: "daisy" }),
  corn_seed: item("corn_seed", "Corn Seeds", "seed", 0, "seed", "#f5d06a", "#e2b280", { buy: 22, grows: "corn" }),
  blueberry_seed: item("blueberry_seed", "Blueberry Seeds", "seed", 0, "seed", "#8f8fd6", "#e2b280", { buy: 20, grows: "blueberry" }),
  rose_seed: item("rose_seed", "Rose Seeds", "seed", 0, "seed", "#e58fa8", "#e2b280", { buy: 18, grows: "rose" }),
  // furniture
  wooden_chair: item("wooden_chair", "Wooden Chair", "furniture", 0, "chair", "#c99b6a", "#8a6a48", { buy: 40 }),
  round_rug: item("round_rug", "Round Rug", "furniture", 0, "rug", "#f3b5b8", "#ead7b8", { buy: 55 }),
  cozy_sofa: item("cozy_sofa", "Cozy Sofa", "furniture", 0, "sofa", "#a9c6ed", "#e7eef5", { buy: 120 }),
  potted_fern: item("potted_fern", "Potted Fern", "furniture", 0, "plant", "#7fae5c", "#c98a5a", { buy: 45 }),
  floor_lamp: item("floor_lamp", "Floor Lamp", "furniture", 0, "lamp", "#f7d875", "#b9a58c", { buy: 60 }),
  bookshelf: item("bookshelf", "Little Bookshelf", "furniture", 0, "shelf", "#b98a5e", "#ead7b8", { buy: 95 }),
  tea_table: item("tea_table", "Tea Table", "furniture", 0, "table", "#d0a878", "#8a6a48", { buy: 50 }),
  wall_art: item("wall_art", "Painted Canvas", "furniture", 0, "art", "#f3b5b8", "#a9d8ed", { buy: 35 }),
  stone_lantern: item("stone_lantern", "Stone Lantern", "furniture", 0, "lantern", "#d8d2c4", "#f7d875", { buy: 70 }),
  flower_planter: item("flower_planter", "Flower Planter", "furniture", 0, "planter", "#c98a5a", "#f3b5b8", { buy: 50 }),
  // clothing
  straw_hat: item("straw_hat", "Straw Hat", "clothing", 0, "hat", "#f2d79a", "#c9a86a", { buy: 25 }),
  sun_hat: item("sun_hat", "Sun Hat", "clothing", 0, "hat", "#f7d875", "#e8913a", { buy: 35 }),
  beanie: item("beanie", "Soft Beanie", "clothing", 0, "hat", "#a9c6ed", "#7f9fdd", { buy: 20 }),
  glasses: item("glasses", "Round Glasses", "clothing", 0, "glasses", "#6b5b4a", "#e7eef5", { buy: 30 }),
  scarf: item("scarf", "Knitted Scarf", "clothing", 0, "scarf", "#f3b5b8", "#e8909d", { buy: 40 }),
  apron: item("apron", "Garden Apron", "clothing", 0, "apron", "#a9d9a1", "#e7eef5", { buy: 30 }),
};

const WALLS = [
  { id: "cream", name: "Warm Cream", c: "#ead7b8", buy: 0 },
  { id: "blossom", name: "Blossom Pink", c: "#f3d3d5", buy: 40 },
  { id: "sky", name: "Sky Blue", c: "#cfe6f2", buy: 45 },
  { id: "sage", name: "Meadow Sage", c: "#d7e8cf", buy: 45 },
];
const FLOORS = [
  { id: "oak", name: "Honey Oak", c: "#d9b98c", buy: 0 },
  { id: "tile", name: "Cream Tile", c: "#eee3d3", buy: 40 },
  { id: "stone", name: "Pebble Stone", c: "#cfd2d4", buy: 45 },
  { id: "woven", name: "Woven Mat", c: "#d7c39b", buy: 50 },
];

const ZONES = [
  { id: "meadow", name: "Meadow Square", x: 0, z: 0, r: 7, blurb: "The fountain, the board, everybody's corner." },
  { id: "home", name: "Your Little Home", x: -14, z: -6, r: 6, blurb: "Your cottage and the garden behind it." },
  { id: "woods", name: "Whispering Woods", x: 16, z: -16, r: 9, blurb: "Cool shade, mushrooms, something hidden." },
  { id: "fields", name: "Sunny Fields", x: 17, z: 8, r: 8, blurb: "Tilled rows and a warm wind." },
  { id: "pond", name: "Pebble Pond", x: 0, z: 24, r: 8, blurb: "Shells, ducks, a very patient kind of water." },
];

const VILLAGERS = [
  {
    id: "benny", name: "Benny", species: "bear", trait: "gentle and sleepy",
    home: { x: -8, z: 10 }, fur: "#c99b6a", accent: "#f3d9b8", fave: "pond_minnow",
    lines: [
      "Mm… hello. The pond is extra sleepy today. I like that.",
      "I caught a minnow this morning, then let it go. It seemed rude to keep it.",
      "If you ever want to fish, sit still a while first. The water notices.",
      "My porch chair has a perfect dip in it. I made it myself. With naps.",
      "I dreamed about honey last night. Woke up hungry. Typical.",
    ],
    evening: "Evening light makes everything feel like a nap that hasn't started yet.",
    night: "The stars are out. I'll just… close my eyes a moment.",
    close: "When you're around, the meadow hums a little louder. In a good way.",
    requests: [
      { item: "pond_minnow", reward: 40, text: "Could you bring me a minnow? I want to study it. Gently." },
      { item: "button_mushroom", reward: 35, text: "A button mushroom would make my soup honest. Would you?" },
    ],
  },
  {
    id: "mimi", name: "Mimi", species: "rabbit", trait: "energetic and cheerful",
    home: { x: 9, z: -9 }, fur: "#f4e7d8", accent: "#f3b5b8", fave: "strawberry",
    lines: [
      "Oh! Hi hi! Did you see the tulips? They're showing off again.",
      "I planted three seeds before breakfast. Then two more. And maybe four.",
      "Water first thing in the morning. It's like telling the flowers good morning.",
      "My ears are basically solar panels. Sunshine goes straight to my feet.",
      "One day I'll grow a pumpkin big enough to sit in. You'll see.",
    ],
    evening: "Golden hour is my favourite hour. Everything looks like a snack.",
    night: "The garden is asleep. I should be too. In a minute.",
    close: "You're my favourite gardening buddy. Don't tell the tulips.",
    requests: [
      { item: "strawberry", reward: 45, text: "A strawberry! For a cake I'm definitely going to bake." },
      { item: "carrot", reward: 38, text: "One carrot. I have a plan and it involves a very small hat." },
    ],
  },
  {
    id: "oliver", name: "Oliver", species: "fox", trait: "curious and thoughtful",
    home: { x: 15, z: 3 }, fur: "#e08a4a", accent: "#f4e7d8", fave: "river_glass",
    lines: [
      "I found a river glass at the pond. Older than the village, I think.",
      "Objects remember things. A shell remembers the tide, even far from it.",
      "There's a hollow log in the woods nobody uses. I keep my finds there.",
      "Ask me about fossils. Actually don't. I'll talk for an hour.",
      "The wind came from the east today. It always brings something.",
    ],
    evening: "Sunset is just the sky putting its collection away.",
    night: "Night is for the quiet finds. Fireflies, mostly.",
    close: "I keep a shelf for the things you gave me. It's the best shelf.",
    requests: [
      { item: "river_glass", reward: 55, text: "Bring me river glass? I'm cataloguing the pond's history." },
      { item: "ammonite", reward: 60, text: "An ammonite would settle an argument I'm having with myself." },
    ],
  },
  {
    id: "poppy", name: "Poppy", species: "cat", trait: "creative and shy",
    home: { x: -13, z: 2 }, fur: "#b9b3c9", accent: "#f3b5b8", fave: "bluebell",
    lines: [
      "I painted the fountain. It didn't look like the fountain. I like it better.",
      "Do you think colour has a smell? Pink smells like peaches to me.",
      "I'm not very good at talking. I'm better at letters.",
      "The sky right now is exactly four blues. I counted.",
      "I left a painting on my porch. If you saw it, pretend you didn't.",
    ],
    evening: "This is the colour I can never mix right. This exact evening.",
    night: "I paint fireflies from memory. The memory is better.",
    close: "I made something for you. It's nothing. It's everything. Don't look at me.",
    requests: [
      { item: "bluebell", reward: 50, text: "A bluebell — there's a blue I can't mix. I need to see it again." },
      { item: "daisy", reward: 40, text: "A daisy for the corner of a painting nobody will see." },
    ],
  },
  {
    id: "daisy", name: "Daisy", species: "deer", trait: "kind and adventurous",
    home: { x: 5, z: 15 }, fur: "#d9b48c", accent: "#fff6e6", fave: "sunflower",
    lines: [
      "I walked to the hill above the woods this morning. You can see the whole village.",
      "Follow the path past the hollow log. It bends somewhere nice.",
      "The pond at dusk has ducks sometimes. They walk in a little line.",
      "I'm not lost. I'm just early for somewhere else.",
      "If you find a picnic blanket in the woods, it might be mine. Or a moment.",
    ],
    evening: "Sunset from the fields — best seat in the village. Come find me.",
    night: "I like the village at night. It's honest.",
    close: "Next adventure: I'll wait for you at the big oak. No rush.",
    requests: [
      { item: "sunflower", reward: 55, text: "A sunflower for the top of the hill. It needs something tall." },
      { item: "acorn_charm", reward: 45, text: "An acorn charm. For luck, on the long way round." },
    ],
  },
];

const MOMENTS = [
  { id: "doorstep", phases: ["morning", "dawn"], text: "A single {flower} was tucked against your door this morning, still cool with dew. No note." },
  { id: "letter", phases: ["morning", "afternoon", "evening"], text: "A handwritten letter arrived: “{line}”" },
  { id: "ducks", phases: ["morning", "afternoon"], text: "A family of ducks waddled into the pond, one behind the other, absolutely certain of themselves." },
  { id: "sunset", phases: ["evening"], text: "{villager} found you at dusk: “Come watch the light go. It's better with company.”" },
  { id: "butterfly", phases: ["afternoon", "morning"], text: "A blue butterfly landed on your shoulder, decided you were fine, and stayed a while." },
  { id: "fireflies", phases: ["night"], text: "The fireflies came out over the pond, blinking like they were keeping a secret." },
  { id: "picnic", phases: ["afternoon", "morning"], text: "Behind the hollow log you found a picnic blanket somebody left for whoever needed it." },
  { id: "stone", phases: ["dawn", "morning", "afternoon"], text: "You found a warm stone on the path, exactly the shape of your thumb." },
  { id: "birthday", phases: ["morning", "afternoon"], text: "{villager} remembered: “It's your day, isn't it? I saved you something sweet.”" },
];

const LINES = [
  "the little things are the whole thing. — P.",
  "I left the porch light on for you. — M.",
  "whatever you're carrying, set it down here for a bit. — B.",
  "somewhere in this village there is always a warm spot. — D.",
  "you are allowed to do nothing today. — O.",
];

const PHASE = (min) => {
  const h = Math.floor(min / 60);
  if (h >= 5 && h < 8) return "dawn";
  if (h >= 8 && h < 12) return "morning";
  if (h >= 12 && h < 17) return "afternoon";
  if (h >= 17 && h < 20) return "evening";
  return "night";
};

const PHASE_LABEL = { dawn: "Dawn", morning: "Morning", afternoon: "Afternoon", evening: "Golden evening", night: "Night" };

const abs = (state) => (state.clock.day - 1) * DAY + state.clock.min;

const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ROUNDED = (v) => Math.round(v * 10) / 10;

// ── seeded randomness (mulberry32) ────────────────────────────────────────
function roll(state) {
  let t = (state.seed + 0x6d2b79f5) >>> 0;
  let r = Math.imul(t ^ (t >>> 15), 1 | t);
  r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
  const value = ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  state.seed = (state.seed + 0x9e3779b9) >>> 0;
  return value;
}

// ── deterministic world generation ────────────────────────────────────────
function blocked(x, z) {
  if (Math.hypot(x, z) < 9) return true; // plaza + board + stall
  if (dist(x, z, -14, -6) < 7.5) return true; // player home + yard
  for (const v of VILLAGERS) if (dist(x, z, v.home.x, v.home.z) < 4.2) return true;
  if (Math.hypot(x - 0, z - 24) < 10) return true; // pond
  if (Math.abs(x - 17) < 6 && Math.abs(z - 8) < 5) return true; // fields
  return false;
}

function makeTrees(state) {
  const trees = [];
  const push = (x, z, kind, s) => {
    if (Math.abs(x) > BOUND - 2 || Math.abs(z) > BOUND - 2) return;
    if (blocked(x, z)) return;
    trees.push({ x: ROUNDED(x), z: ROUNDED(z), k: kind, s: ROUNDED(s), r: ROUNDED(s * 0.55) });
  };
  // woods cluster
  for (let i = 0; i < 26; i++) {
    const a = roll(state) * Math.PI * 2;
    const d = 2 + Math.sqrt(roll(state)) * 8;
    push(16 + Math.cos(a) * d, -16 + Math.sin(a) * d, roll(state) < 0.25 ? "pine" : "oak", 1.1 + roll(state) * 0.9);
  }
  // village borders
  for (let i = 0; i < 26; i++) {
    const a = roll(state) * Math.PI * 2;
    const d = 20 + roll(state) * 11;
    push(Math.cos(a) * d, Math.sin(a) * d, roll(state) < 0.3 ? "pine" : "oak", 0.9 + roll(state) * 1.1);
  }
  // a few friends near homes
  const extras = [
    [-4, -14, "oak", 1.6], [-10, 12, "oak", 1.3], [12, 12, "pine", 1.4], [-2, 16, "oak", 1.2],
    [22, -4, "oak", 1.5], [-20, -2, "pine", 1.2], [8, -16, "oak", 1.1],
  ];
  for (const [x, z, k, s] of extras) push(x, z, k, s);
  return trees;
}

function makeBushes(state) {
  const bushes = [];
  for (let i = 0; i < 22; i++) {
    const a = roll(state) * Math.PI * 2;
    const d = 10 + roll(state) * 18;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (blocked(x, z) || Math.abs(x) > BOUND - 2 || Math.abs(z) > BOUND - 2) continue;
    bushes.push({ x: ROUNDED(x), z: ROUNDED(z), s: ROUNDED(0.5 + roll(state) * 0.5), flower: roll(state) < 0.45 });
  }
  return bushes;
}

const NODE_KINDS = {
  meadow: ["daisy", "sun_tulip", "bluebell", "ladybird"],
  woods: ["toadstool", "button_mushroom", "glow_morel", "ammonite", "leaf_fossil", "tiny_bone", "blue_butterfly"],
  fields: ["sunflower", "sun_wheat", "acorn_charm", "ladybird"],
  home: ["daisy", "toadstool", "scallop", "leaf_fossil"],
  pond: ["scallop", "spiral_shell", "pearl_shell", "river_glass", "old_key"],
  anywhere: ["old_key", "acorn_charm", "tiny_bone", "glow_morel"],
};

// A collectible must sit where a villager can actually walk to it: not in the
// fountain, not inside a cottage, not in the water, not on a bench.
const NODE_AVOID = [
  [0, 0, 3.8], [-4.8, 3.2, 2.3], [4.2, 1.4, 1.6],
  [-4.6, -2.6, 1.0], [4.6, -2.6, 1.0], [-4.8, 3.4, 1.0], [4.8, 3.4, 1.0],
  [-14, -6, 4.8], [-10.4, -8, 1.0], [-19.6, -1.2, 0.9], [-11.4, -10.6, 0.9],
];
function nodeFree(x, z, state) {
  if (Math.abs(x) > BOUND - 1 || Math.abs(z) > BOUND - 1) return false;
  for (const [ax, az, ar] of NODE_AVOID) if (dist(x, z, ax, az) < ar) return false;
  for (const v of VILLAGERS) if (dist(x, z, v.home.x, v.home.z) < 4.4) return false;
  if (Math.hypot(x, z - 24) < 7.4) return false; // in the pond
  for (const p of PLOT_SPOTS) if (dist(x, z, p.x, p.z) < 1.5) return false;
  const trees = (state && state.trees) || [];
  for (const t of trees) if (dist(x, z, t.x, t.z) < 0.95) return false;
  return true;
}

const PLOT_SPOTS = (() => {
  const out = [];
  for (let i = 0; i < 6; i++) out.push({ x: ROUNDED(-16.4 + (i % 3) * 2.4), z: ROUNDED(-12.6 + Math.floor(i / 3) * 2.4) });
  return out;
})();

function nodeSpot(zone, state) {
  for (let tries = 0; tries < 40; tries++) {
    let x, z;
    if (zone.id === "meadow") {
      const a = roll(state) * Math.PI * 2;
      const d = 4.2 + roll(state) * 4.6;
      x = Math.cos(a) * d;
      z = Math.sin(a) * d;
    } else if (zone.id === "home") {
      x = -19.4 + roll(state) * 9.2;
      z = -15 + roll(state) * 5.6;
    } else if (zone.id === "pond") {
      const a = roll(state) * Math.PI * 2;
      const d = 8.4 + roll(state) * 3.2;
      x = Math.cos(a) * d;
      z = 24 + Math.sin(a) * d * 0.85;
    } else {
      const a = roll(state) * Math.PI * 2;
      const d = 3 + Math.sqrt(roll(state)) * (zone.r - 2);
      x = zone.x + Math.cos(a) * d;
      z = zone.z + Math.sin(a) * d;
    }
    if (nodeFree(x, z, state)) return { x: ROUNDED(x), z: ROUNDED(z) };
  }
  // last resort: a ring walk around the zone
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const x = zone.x + Math.cos(a) * (zone.r * 0.7);
    const z = zone.z + Math.sin(a) * (zone.r * 0.7);
    if (nodeFree(x, z, state)) return { x: ROUNDED(x), z: ROUNDED(z) };
  }
  return { x: ROUNDED(zone.x), z: ROUNDED(zone.z + zone.r * 0.8) };
}

function makeNodes(state) {
  const nodes = [];
  const plan = [
    ["meadow", 5], ["home", 4], ["woods", 9], ["fields", 6], ["pond", 6],
  ];
  let n = 0;
  for (const [zoneId, count] of plan) {
    const zone = ZONES.find((z) => z.id === zoneId);
    const pool = NODE_KINDS[zoneId];
    for (let i = 0; i < count; i++) {
      const kind = pool[Math.floor(roll(state) * pool.length)];
      const spot = nodeSpot(zone, state);
      nodes.push({ id: "n" + n++, item: kind, x: spot.x, z: spot.z, taken: false, back: 0 });
    }
  }
  // a couple of "anywhere" finds on the paths
  for (let i = 0; i < 2; i++) {
    const pool = NODE_KINDS.anywhere;
    const spot = nodeSpot(ZONES[0], state);
    nodes.push({ id: "n" + n++, item: pool[Math.floor(roll(state) * pool.length)], x: spot.x, z: spot.z, taken: false, back: 0 });
  }
  return nodes;
}

function makePlots() {
  const plots = [];
  for (let i = 0; i < PLOT_COUNT; i++) {
    const col = i % 3;
    const row = Math.floor(i / 3);
    plots.push({
      id: "plot" + i,
      x: ROUNDED(-16.4 + col * 2.4),
      z: ROUNDED(-12.6 + row * 2.4),
      seed: null,
      growth: 0,
      wateredUntil: 0,
      ready: false,
    });
  }
  return plots;
}

function makeVillagers(state) {
  const out = {};
  for (const v of VILLAGERS) {
    out[v.id] = {
      friendship: 0,
      lastTalk: -9999,
      lastGift: -9999,
      met: false,
      line: v.lines[Math.floor(roll(state) * v.lines.length)],
      request: pickRequest(v, state),
      requestDone: 0,
    };
  }
  return out;
}

function pickRequest(v, state) {
  const r = v.requests[Math.floor(roll(state) * v.requests.length)];
  return { item: r.item, reward: r.reward, text: r.text };
}

export function setup(players) {
  const state = {
    seed: 20260419,
    ready: false,
    player: {
      name: "Wander",
      look: { gender: "nonbinary", skin: "s2", hair: "bob", hairColor: "brown", outfit: "apron", hat: "none", shoes: "boots" },
      coins: 30,
      pos: { x: 0, z: 8 },
      wall: "cream",
      floor: "oak",
    },
    clock: { day: 1, min: START_MIN },
    nest: false,
    plots: makePlots(),
    nodes: [],
    trees: [],
    bushes: [],
    mail: [],
    moments: [],
    villagers: {},
    inventory: { carrot_seed: 2, daisy_seed: 1, wooden_chair: 1, round_rug: 1 },
    placed: [],
    collection: {},
    stats: { collected: 0, harvested: 0, gifts: 0, days: 1, fish: 0 },
    nextMoment: abs({ clock: { day: 1, min: START_MIN } }) + 25,
    lastFish: -999,
    hint: "walk",
    log: [],
    seen: 0,
    save: null,
  };
  state.trees = makeTrees(state);
  state.bushes = makeBushes(state);
  state.nodes = makeNodes(state);
  state.villagers = makeVillagers(state);
  return state;
}

// ── helpers shared by validate/apply ──────────────────────────────────────
const num = (v) => typeof v === "number" && Number.isFinite(v);

function near(state, action, tx, tz, reach) {
  const px = action.px;
  const pz = action.pz;
  if (!num(px) || !num(pz)) return false;
  return dist(px, pz, tx, tz) <= (reach ?? REACH) + 0.8;
}

function has(state, itemId, qty) {
  return (state.inventory[itemId] || 0) >= (qty || 1);
}

function give(state, itemId, qty) {
  const n = qty || 1;
  state.inventory[itemId] = (state.inventory[itemId] || 0) + n;
  const def = ITEMS[itemId];
  if (def && def.kind !== "seed" && def.kind !== "furniture" && def.kind !== "clothing") {
    state.collection[itemId] = true;
  }
}

function take(state, itemId, qty) {
  const n = qty || 1;
  const left = (state.inventory[itemId] || 0) - n;
  if (left > 0) state.inventory[itemId] = left;
  else delete state.inventory[itemId];
}

function touchPos(state, action) {
  const px = action.px;
  const pz = action.pz;
  if (!num(px) || !num(pz)) return true;
  if (Math.abs(px) > BOUND || Math.abs(pz) > BOUND) return false;
  const cur = state.player.pos;
  if (dist(px, pz, cur.x, cur.z) > 30) return false; // teleport guard
  state.player.pos = { x: ROUNDED(px), z: ROUNDED(pz) };
  return true;
}

function findVillager(state, id) {
  return state.villagers[id] ? VILLAGERS.find((v) => v.id === id) : null;
}

function levelOf(points) {
  return Math.min(5, Math.floor(points / 20));
}

// ── validate ──────────────────────────────────────────────────────────────
export function validateAction(state, playerId, action) {
  if (!state || typeof state !== "object") return { ok: false, error: "no village yet" };
  if (!action || typeof action !== "object") return { ok: false, error: "no action" };
  const type = action.type;

  if (type === "begin") {
    if (state.ready) return { ok: false, error: "already living here" };
    return { ok: true };
  }
  if (!state.ready) return { ok: false, error: "meet your villager first" };

  if (type === "tick") {
    if (action.min != null && !num(action.min)) return { ok: false, error: "bad tick" };
    return { ok: true };
  }
  if (type === "look") {
    const l = action.look;
    if (!l || typeof l !== "object") return { ok: false, error: "no look" };
    const allowed = {
      gender: ["woman", "man", "nonbinary"],
      skin: ["s1", "s2", "s3", "s4", "s5", "s6"],
      hair: ["bob", "buns", "short", "long", "curls"],
      hairColor: ["brown", "black", "blonde", "ginger", "silver", "pink"],
      outfit: ["apron", "dungarees", "dress", "jumper", "shirt", "overalls"],
      hat: ["none", "straw_hat", "sun_hat", "beanie"],
      shoes: ["boots", "sneakers", "clogs"],
    };
    for (const key of Object.keys(allowed)) {
      if (l[key] !== undefined && !allowed[key].includes(l[key])) return { ok: false, error: "unknown " + key };
    }
    return { ok: true };
  }
  if (type === "warp") {
    const zone = ZONES.find((z) => z.id === action.zone);
    if (!zone) return { ok: false, error: "no such place" };
    return { ok: true };
  }
  if (type === "plant") {
    const plot = state.plots.find((p) => p.id === action.plot);
    if (!plot) return { ok: false, error: "no such plot" };
    if (plot.seed) return { ok: false, error: "something is already growing here" };
    if (!ITEMS[action.item] || ITEMS[action.item].kind !== "seed") return { ok: false, error: "that is not a seed" };
    if (!has(state, action.item)) return { ok: false, error: "no seeds of that kind" };
    if (!near(state, action, plot.x, plot.z)) return { ok: false, error: "too far from the garden" };
    return { ok: true };
  }
  if (type === "water") {
    const plot = state.plots.find((p) => p.id === action.plot);
    if (!plot) return { ok: false, error: "no such plot" };
    if (!plot.seed) return { ok: false, error: "nothing planted there yet" };
    if (!near(state, action, plot.x, plot.z)) return { ok: false, error: "too far from the garden" };
    return { ok: true };
  }
  if (type === "harvest") {
    const plot = state.plots.find((p) => p.id === action.plot);
    if (!plot) return { ok: false, error: "no such plot" };
    if (!plot.seed) return { ok: false, error: "nothing planted there" };
    if (plot.growth < 100) return { ok: false, error: "not ready yet" };
    if (!near(state, action, plot.x, plot.z)) return { ok: false, error: "too far from the garden" };
    return { ok: true };
  }
  if (type === "collect") {
    const node = state.nodes.find((n) => n.id === action.node);
    if (!node) return { ok: false, error: "nothing there" };
    if (node.taken) return { ok: false, error: "already gathered" };
    if (!near(state, action, node.x, node.z)) return { ok: false, error: "too far away" };
    return { ok: true };
  }
  if (type === "talk") {
    const v = findVillager(state, action.villager);
    if (!v) return { ok: false, error: "nobody there" };
    if (!near(state, action, v.home.x, v.home.z, REACH + 2.6)) return { ok: false, error: "too far away" };
    return { ok: true };
  }
  if (type === "gift") {
    const v = findVillager(state, action.villager);
    if (!v) return { ok: false, error: "nobody there" };
    const def = ITEMS[action.item];
    if (!def) return { ok: false, error: "no such item" };
    if (!has(state, action.item)) return { ok: false, error: "that is not in your bag" };
    if (!near(state, action, v.home.x, v.home.z, REACH + 2.6)) return { ok: false, error: "too far away" };
    return { ok: true };
  }
  if (type === "deliver") {
    const v = findVillager(state, action.villager);
    if (!v) return { ok: false, error: "nobody there" };
    const req = state.villagers[v.id].request;
    if (!req) return { ok: false, error: "they are not asking for anything" };
    if (req.item !== action.item) return { ok: false, error: "that is not what they asked for" };
    if (!has(state, action.item)) return { ok: false, error: "that is not in your bag" };
    if (!near(state, action, v.home.x, v.home.z, REACH + 2.6)) return { ok: false, error: "too far away" };
    return { ok: true };
  }
  if (type === "fish") {
    if (!near(state, action, 0, 24, 11)) return { ok: false, error: "stand by the pond" };
    if (abs(state) - state.lastFish < 25) return { ok: false, error: "the water needs a moment" };
    return { ok: true };
  }
  if (type === "wish") {
    if (!near(state, action, 0, 0, 4.5)) return { ok: false, error: "step up to the fountain" };
    return { ok: true };
  }
  if (type === "readMail") {
    const mail = state.mail.find((m) => m.id === action.id);
    if (!mail) return { ok: false, error: "no such letter" };
    if (!near(state, action, -10.4, -8, 4.5)) return { ok: false, error: "the mailbox is at home" };
    return { ok: true };
  }
  if (type === "seen") {
    if (!state.moments.some((m) => m.id === action.id)) return { ok: false, error: "no such moment" };
    return { ok: true };
  }
  if (type === "save") {
    if (!state.ready) return { ok: false, error: "nothing to save yet" };
    return { ok: true };
  }
  if (type === "load") {
    if (!state.save || !state.save.state) return { ok: false, error: "no saved progress yet" };
    return { ok: true };
  }
  if (type === "buy") {
    const entry = shopEntry(action.item);
    if (!entry) return { ok: false, error: "not for sale" };
    if (state.player.coins < entry.cost) return { ok: false, error: "not enough Sun Coins" };
    if (!near(state, action, -4.5, 3.5, 5)) return { ok: false, error: "the stall is in the square" };
    return { ok: true };
  }
  if (type === "sell") {
    const def = ITEMS[action.item];
    if (!def || def.price <= 0) return { ok: false, error: "nobody wants that" };
    if (!has(state, action.item, action.qty || 1)) return { ok: false, error: "not in your bag" };
    return { ok: true };
  }
  if (type === "place") {
    const def = ITEMS[action.item];
    if (!def) return { ok: false, error: "no such piece" };
    if (def.kind !== "furniture") return { ok: false, error: "that cannot be placed" };
    if (!has(state, action.item)) return { ok: false, error: "you do not own that" };
    if (!num(action.x) || !num(action.z)) return { ok: false, error: "where?" };
    if (action.area === "garden") {
      if (action.x < GARDEN.x0 || action.x > GARDEN.x1 || action.z < GARDEN.z0 || action.z > GARDEN.z1) {
        return { ok: false, error: "that is outside the garden" };
      }
    } else if (Math.abs(action.x) > 3.4 || Math.abs(action.z) > 3.4) {
      return { ok: false, error: "that is outside the room" };
    }
    if (state.placed.length >= 40) return { ok: false, error: "the room is full of lovely things" };
    return { ok: true };
  }
  if (type === "remove") {
    if (!state.placed.some((p) => p.uid === action.uid)) return { ok: false, error: "nothing there" };
    return { ok: true };
  }
  if (type === "theme") {
    if (action.wall && !WALLS.some((w) => w.id === action.wall)) return { ok: false, error: "no such wallpaper" };
    if (action.floor && !FLOORS.some((f) => f.id === action.floor)) return { ok: false, error: "no such flooring" };
    return { ok: true };
  }
  return { ok: false, error: "nothing happens" };
}

function shopEntry(id) {
  const def = ITEMS[id];
  if (def && def.buy) return { item: id, cost: def.buy, kind: def.kind };
  const wall = WALLS.find((w) => "wall_" + w.id === id);
  if (wall) return { item: id, cost: wall.buy, kind: "wall" };
  const floor = FLOORS.find((f) => "floor_" + f.id === id);
  if (floor) return { item: id, cost: floor.buy, kind: "floor" };
  return null;
}

// ── apply ─────────────────────────────────────────────────────────────────
function pushLog(state, text) {
  state.log.unshift({ at: abs(state), text });
  if (state.log.length > 12) state.log.length = 12;
}

function momentText(state, template, rng) {
  const v = VILLAGERS[Math.floor(rng * VILLAGERS.length)];
  const flower = ["daisy", "sun_tulip", "bluebell", "sunflower"][Math.floor(rng * 4)];
  return template.text
    .replace("{flower}", ITEMS[flower].name.toLowerCase())
    .replace("{line}", LINES[Math.floor(rng * LINES.length)])
    .replace("{villager}", v.name);
}

function maybeMoment(state) {
  const now = abs(state);
  if (now < state.nextMoment) return;
  state.nextMoment = now + MOMENT_GAP;
  const phase = PHASE(state.clock.min);
  const options = MOMENTS.filter((m) => m.phases.includes(phase));
  if (!options.length) return;
  const r1 = roll(state);
  if (r1 < 0.35) return; // not every window speaks
  const tpl = options[Math.floor(roll(state) * options.length)];
  const text = momentText(state, tpl, roll(state));
  const id = "m" + (state.moments.length + 1) + "-" + state.clock.day;
  const moment = { id, kind: tpl.id, text, at: now, seen: false };
  state.moments.unshift(moment);
  if (state.moments.length > 24) state.moments.length = 24;
  if (tpl.id === "doorstep") {
    const flowers = ["daisy", "sun_tulip", "bluebell", "sunflower"];
    const f = flowers[Math.floor(roll(state) * flowers.length)];
    state.mail.unshift({ id: "l" + state.mail.length + "-" + now, from: "Someone shy", text: "I thought this belonged near your door.", item: f, read: false, at: now });
  } else if (tpl.id === "letter") {
    state.mail.unshift({ id: "l" + state.mail.length + "-" + now, from: "A friend", text: text, item: null, read: false, at: now });
  } else if (tpl.id === "birthday") {
    state.mail.unshift({ id: "l" + state.mail.length + "-" + now, from: "Daisy", text: "Saved you something sweet. Don't share it.", item: "strawberry", read: false, at: now });
  }
}

function advance(state, minutes) {
  const m = clamp(minutes, 1, 60);
  let left = m;
  while (left > 0) {
    const step = Math.min(left, DAY - state.clock.min);
    state.clock.min += step;
    left -= step;
    if (state.clock.min >= DAY) {
      state.clock.min = 0;
      state.clock.day += 1;
      state.stats.days = state.clock.day;
      pushLog(state, "Day " + state.clock.day + " begins in Sunshine Meadows.");
      state.save = saveStamp(state);
    }
  }

  const now = abs(state);
  for (const plot of state.plots) {
    if (!plot.seed) continue;
    const wet = plot.wateredUntil > now;
    const speed = wet ? 2.1 : 1;
    plot.growth = Math.min(100, plot.growth + (m * speed * 100) / GROW_MIN);
    if (plot.growth >= 100 && !plot.ready) {
      plot.ready = true;
      pushLog(state, ITEMS[plot.seed].name.replace(" Seeds", "") + " is ready in the garden.");
    }
  }

  for (const node of state.nodes) {
    if (node.taken && node.back > 0 && now >= node.back) {
      node.taken = false;
      node.back = 0;
      const zone = ZONES.reduce((best, z) => (dist(node.x, node.z, z.x, z.z) < dist(node.x, node.z, best.x, best.z) ? z : best), ZONES[0]);
      const pool = NODE_KINDS[zone.id] || NODE_KINDS.anywhere;
      node.item = pool[Math.floor(roll(state) * pool.length)];
    }
  }

  maybeMoment(state);

  for (const v of VILLAGERS) {
    const vs = state.villagers[v.id];
    if (!vs) continue;
    if (vs.line && now - vs.lastTalk > 45) vs.line = PHASE(state.clock.min) === "night" ? v.night : PHASE(state.clock.min) === "evening" ? v.evening : v.lines[Math.floor(roll(state) * v.lines.length)];
  }
  return state;
}

/** A save is the whole village minus the save itself. */
function snapshot(state) {
  const copy = JSON.parse(JSON.stringify(state));
  delete copy.save;
  return copy;
}
function saveStamp(state) {
  return { at: abs(state), day: state.clock.day, min: state.clock.min, state: snapshot(state) };
}

function fishCatch(state) {
  const table = [
    { item: "pond_minnow", w: 40 },
    { item: "scallop", w: 18 },
    { item: "spiral_shell", w: 16 },
    { item: "golden_carp", w: 14 },
    { item: "river_glass", w: 8 },
    { item: "moonfish", w: 4 },
  ];
  const total = table.reduce((s, t) => s + t.w, 0);
  let r = roll(state) * total;
  for (const t of table) {
    r -= t.w;
    if (r <= 0) return t.item;
  }
  return "pond_minnow";
}

export function applyAction(state, playerId, action) {
  // Loading is a straight replacement of the world with its saved snapshot.
  if (action.type === "load" && state.save && state.save.state) {
    const restored = JSON.parse(JSON.stringify(state.save.state));
    restored.save = state.save;
    restored.seed = state.seed;
    restored.log = (state.log || []).slice(0, 12);
    return restored;
  }
  const s = JSON.parse(JSON.stringify(state));
  const now = abs(s);
  const phase = PHASE(s.clock.min);

  if (action.type === "tick") {
    return advance(s, action.min || TICK_MIN);
  }

  if (!touchPos(s, action) && action.type !== "warp") {
    return s; // refused movement; walk stays where it was
  }

  switch (action.type) {
    case "begin": {
      s.ready = true;
      const name = String(action.name || "").replace(/[^\p{L}\p{N} '\-]/gu, "").trim().slice(0, 16) || "Wander";
      s.player.name = name;
      if (action.look && typeof action.look === "object") {
        for (const k of ["gender", "skin", "hair", "hairColor", "outfit", "hat", "shoes"]) {
          if (typeof action.look[k] === "string") s.player.look[k] = action.look[k];
        }
      }
      pushLog(s, "You arrived in Sunshine Meadows. The gate creaked a welcome.");
      s.nextMoment = now + 20;
      s.save = saveStamp(s);
      break;
    }
    case "look": {
      for (const k of ["gender", "skin", "hair", "hairColor", "outfit", "hat", "shoes"]) {
        if (typeof action.look[k] === "string") s.player.look[k] = action.look[k];
      }
      if (typeof action.name === "string") {
        s.player.name = action.name.replace(/[^\p{L}\p{N} '\-]/gu, "").trim().slice(0, 16) || s.player.name;
      }
      break;
    }
    case "warp": {
      const zone = ZONES.find((z) => z.id === action.zone);
      const inner = { meadow: { x: 0, z: 6 }, home: { x: -14, z: -1 }, woods: { x: 14, z: -12 }, fields: { x: 17, z: 11 }, pond: { x: 0, z: 19 } };
      const spot = inner[zone.id];
      s.player.pos = { x: spot.x, z: spot.z };
      break;
    }
    case "plant": {
      const plot = s.plots.find((p) => p.id === action.plot);
      take(s, action.item);
      plot.seed = action.item;
      plot.growth = 0;
      plot.ready = false;
      plot.wateredUntil = 0;
      pushLog(s, "Planted " + ITEMS[action.item].name.toLowerCase() + ".");
      break;
    }
    case "water": {
      const plot = s.plots.find((p) => p.id === action.plot);
      plot.wateredUntil = now + WATER_MIN;
      if (plot.growth < 100) plot.growth = Math.min(100, plot.growth + 4);
      break;
    }
    case "harvest": {
      const plot = s.plots.find((p) => p.id === action.plot);
      const crop = ITEMS[plot.seed].grows;
      const bonus = roll(s) < 0.25 ? 1 : 0;
      give(s, crop, 1 + bonus);
      s.stats.harvested += 1 + bonus;
      pushLog(s, "Harvested " + ITEMS[crop].name.toLowerCase() + (bonus ? " — a second one was hiding." : "."));
      plot.growth = 0;
      plot.ready = false;
      plot.wateredUntil = 0;
      plot.seed = null;
      break;
    }
    case "collect": {
      const node = s.nodes.find((n) => n.id === action.node);
      give(s, node.item, 1);
      node.taken = true;
      node.back = now + 300 + Math.round(roll(s) * 360);
      s.stats.collected += 1;
      pushLog(s, "Found " + ITEMS[node.item].name.toLowerCase() + ".");
      break;
    }
    case "talk": {
      const v = VILLAGERS.find((x) => x.id === action.villager);
      const vs = s.villagers[v.id];
      const first = !vs.met;
      vs.met = true;
      vs.line = phase === "night" ? v.night : phase === "evening" ? v.evening : v.lines[Math.floor(roll(s) * v.lines.length)];
      if (now - vs.lastTalk >= 20) {
        vs.friendship += first ? 5 : 2;
        vs.lastTalk = now;
      }
      if (render_level(vs) >= 3 && roll(s) < 0.6) vs.line = v.close;
      break;
    }
    case "gift": {
      const v = VILLAGERS.find((x) => x.id === action.villager);
      const vs = s.villagers[v.id];
      take(s, action.item);
      const favourite = action.item === v.fave;
      vs.friendship += favourite ? 9 : 4;
      vs.lastGift = now;
      s.stats.gifts += 1;
      if (favourite) {
        vs.line = "This is my favourite thing in the whole village. You noticed.";
        if (roll(s) < 0.4) give(s, ["daisy", "scallop", "bluebell"][Math.floor(roll(s) * 3)], 1);
      } else {
        vs.line = "Oh — for me? I'll put it somewhere I can see it.";
      }
      pushLog(s, v.name + " loved the " + ITEMS[action.item].name.toLowerCase() + ".");
      break;
    }
    case "deliver": {
      const v = VILLAGERS.find((x) => x.id === action.villager);
      const vs = s.villagers[v.id];
      const req = vs.request;
      take(s, action.item);
      s.player.coins += req.reward;
      vs.friendship += 12;
      vs.requestDone += 1;
      vs.line = "You actually brought it. Here — it's not much, but it's warm.";
      pushLog(s, "Delivered to " + v.name + " — " + req.reward + " Sun Coins.");
      vs.request = pickRequest(v, s);
      break;
    }
    case "fish": {
      const caught = fishCatch(s);
      give(s, caught, 1);
      s.lastFish = now;
      s.stats.fish += 1;
      s.player.coins += 2;
      pushLog(s, "Fished up " + ITEMS[caught].name.toLowerCase() + ".");
      if (roll(s) < 0.15) {
        const m = { id: "m-f" + now, kind: "fish", text: "You waited long enough that the pond decided to trust you.", at: now, seen: false };
        s.moments.unshift(m);
      }
      break;
    }
    case "wish": {
      if (s.player.coins >= 5) {
        s.player.coins -= 5;
        if (roll(s) < 0.5) {
          const coins = 10 + Math.round(roll(s) * 20);
          s.player.coins += coins;
          pushLog(s, "The fountain gave back " + coins + " Sun Coins. Rude, but kind.");
        } else {
          const m = { id: "m-w" + now, kind: "wish", text: "You dropped a coin in the fountain. The water made a sound like a small yes.", at: now, seen: false };
          s.moments.unshift(m);
        }
      } else {
        const m = { id: "m-w" + now, kind: "wish", text: "No coins to spare — so you just told the fountain about your day. It listened.", at: now, seen: false };
        s.moments.unshift(m);
      }
      break;
    }
    case "readMail": {
      const mail = s.mail.find((m) => m.id === action.id);
      mail.read = true;
      if (mail.item) {
        give(s, mail.item, 1);
        mail.item = null;
      }
      pushLog(s, "Read a letter from " + mail.from + ".");
      break;
    }
    case "buy": {
      const entry = shopEntry(action.item);
      s.player.coins -= entry.cost;
      if (entry.kind === "wall") s.player.wall = action.item.replace("wall_", "");
      else if (entry.kind === "floor") s.player.floor = action.item.replace("floor_", "");
      else give(s, action.item, 1);
      pushLog(s, "Bought " + (ITEMS[action.item] ? ITEMS[action.item].name.toLowerCase() : action.item.replace(/_/g, " ")) + ".");
      break;
    }
    case "sell": {
      const def = ITEMS[action.item];
      const qty = clamp(action.qty || 1, 1, 99);
      const have = s.inventory[action.item] || 0;
      const n = Math.min(qty, have);
      take(s, action.item, n);
      s.player.coins += def.price * n;
      pushLog(s, "Sold " + n + " × " + def.name.toLowerCase() + " for " + def.price * n + " coins.");
      break;
    }
    case "place": {
      take(s, action.item);
      s.placed.push({
        uid: "p" + (s.placed.length + 1) + "-" + Math.floor(now),
        item: action.item,
        area: action.area === "garden" ? "garden" : "home",
        x: ROUNDED(clamp(action.x, -3.4, 3.4)),
        z: ROUNDED(clamp(action.z, -3.4, 3.4)),
        rot: clamp(action.rot || 0, 0, 3),
      });
      pushLog(s, "Placed " + ITEMS[action.item].name.toLowerCase() + ".");
      break;
    }
    case "remove": {
      const idx = s.placed.findIndex((p) => p.uid === action.uid);
      if (idx >= 0) {
        const piece = s.placed[idx];
        give(s, piece.item, 1);
        s.placed.splice(idx, 1);
        pushLog(s, "Put " + ITEMS[piece.item].name.toLowerCase() + " back in the bag.");
      }
      break;
    }
    case "theme": {
      if (action.wall) s.player.wall = action.wall;
      if (action.floor) s.player.floor = action.floor;
      break;
    }
    case "seen": {
      const m = s.moments.find((x) => x.id === action.id);
      if (m) m.seen = true;
      break;
    }
    case "save": {
      s.save = saveStamp(s);
      pushLog(s, "Progress saved.");
      break;
    }
    default:
      break;
  }
  return s;
}

function render_level(vs) {
  return levelOf(vs.friendship);
}

export function isGameOver(state) {
  return { over: false };
}

// ── view ──────────────────────────────────────────────────────────────────
const CATALOG = {
  items: ITEMS,
  walls: WALLS,
  floors: FLOORS,
  zones: ZONES,
  villagers: VILLAGERS.map((v) => ({
    id: v.id, name: v.name, species: v.species, trait: v.trait, home: v.home, fur: v.fur, accent: v.accent, fave: v.fave,
  })),
  shop: Object.keys(ITEMS).filter((id) => ITEMS[id].buy).map((id) => ({ id, cost: ITEMS[id].buy, kind: ITEMS[id].kind }))
    .concat(WALLS.filter((w) => w.buy).map((w) => ({ id: "wall_" + w.id, cost: w.buy, kind: "wall", label: w.name, c: w.c })))
    .concat(FLOORS.filter((f) => f.buy).map((f) => ({ id: "floor_" + f.id, cost: f.buy, kind: "floor", label: f.name, c: f.c }))),
  phaseLabel: PHASE_LABEL,
};

export function viewFor(state, playerId) {
  const phase = PHASE(state.clock.min);
  const villagers = {};
  for (const v of VILLAGERS) {
    const vs = state.villagers[v.id];
    villagers[v.id] = {
      friendship: vs.friendship,
      level: levelOf(vs.friendship),
      met: vs.met,
      line: vs.line,
      request: vs.request,
      requestDone: vs.requestDone,
      fave: v.fave,
    };
  }
  return {
    ready: state.ready,
    name: state.player.name,
    look: state.player.look,
    coins: state.player.coins,
    pos: state.player.pos,
    wall: state.player.wall,
    floor: state.player.floor,
    clock: { day: state.clock.day, min: state.clock.min, phase, label: PHASE_LABEL[phase] },
    plots: state.plots,
    nodes: state.nodes.filter((n) => !n.taken),
    trees: state.trees,
    bushes: state.bushes,
    mail: state.mail.filter((m) => !m.read),
    moments: state.moments.filter((m) => !m.seen),
    allMoments: state.moments,
    villagers,
    inventory: state.inventory,
    placed: state.placed,
    collection: state.collection,
    stats: state.stats,
    log: state.log,
    save: state.save ? { day: state.save.day, min: state.save.min, at: state.save.at } : null,
    catalog: CATALOG,
  };
}
