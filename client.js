/**
 * Sunshine Meadows — the screen.
 *
 * The room is authoritative for the village (logic.js). This file draws it,
 * moves the villager around locally, and turns clicks into intents. It never
 * decides an outcome: every promise about coins, growth or friendship lives on
 * the other side of the socket.
 */

import * as THREE from "./vendor/three.module.js";
import * as logic from "./logic.js";

/* ── 0. page & small helpers ─────────────────────────────────────────────── */
const $ = (sel) => document.querySelector(sel);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ROUNDED = (v) => Math.round(v * 10) / 10;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const T = {
  gather: (n) => "Gather " + n,
  talk: (n) => "Talk to " + n,
  plant: "Plant a seed",
  water: "Water",
  growing: "Still growing",
  harvest: "Harvest",
  mail: "Check the mailbox",
  board: "Read the village board",
  shop: "Browse the little stall",
  wish: "Make a wish",
  fish: "Fish",
  inside: "Go inside",
  outside: "Step outside",
};
const SHAPE_GLYPH = { flower: "✿", shell: "◗", shroom: "▲", fossil: "✦", bug: "●", fish: "◒", treasure: "◆", crop: "❋", seed: "•", chair: "▮", rug: "◍", sofa: "▭", plant: "❦", lamp: "◉", shelf: "▤", table: "◯", art: "▣", lantern: "◈", planter: "✿", hat: "⌒", glasses: "◎", scarf: "≋", apron: "◫" };
const SPECIES_GLYPH = { bear: "🐻", rabbit: "🐰", fox: "🦊", cat: "🐱", deer: "🦌" };

/* ── 1. net (the template's harness, kept) ───────────────────────────────── */
function playerId() {
  const key = "hf:game:playerId";
  let id = localStorage.getItem(key);
  if (!id) {
    id = Math.random().toString(36).slice(2, 10);
    localStorage.setItem(key, id);
  }
  return id;
}
const PID = playerId();
// A personal village: the room name is derived from this browser, so every
// visitor gets their own meadow and their own saved progress.
const room = new URLSearchParams(location.search).get("room") || "meadow-" + PID;

const PING = "__ping";
const PONG = "__pong";
let socket = null;
let retry = 0;

/* Static (GitHub Pages) build: the village runs entirely in this browser.
   The same rules file (logic.js) the server used decides every action, and
   progress is saved to this browser's localStorage. No server, no accounts. */
const LOCAL_KEY = "sm-room-" + room;
const META = { game: logic.meta.game || "Sunshine Meadows", minPlayers: logic.meta.minPlayers || 1, maxPlayers: logic.meta.maxPlayers || 1 };
function loadGame() {
  try { const g = JSON.parse(localStorage.getItem(LOCAL_KEY)); if (g && g.seats) return g; } catch {}
  return { status: "waiting", seats: [], state: null, result: null };
}
function saveGame(g) { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(g)); } catch {} }
let localGame = loadGame();
function stateMsg(g) {
  return { type: "state", status: g.status, seats: g.seats, you: PID, connected: 1,
    view: g.state ? logic.viewFor(g.state, PID) : null, result: g.result, meta: META };
}
function handleLocal(msg) {
  const g = localGame;
  if (msg.type === "join") {
    if (!g.seats.includes(msg.playerId) && g.seats.length < META.maxPlayers) g.seats.push(msg.playerId);
    if (g.status === "waiting" && g.seats.length >= META.minPlayers) { g.state = logic.setup(g.seats); g.status = "playing"; }
    saveGame(g); return stateMsg(g);
  }
  if (msg.type === "action") {
    if (g.status !== "playing") return { type: "error", error: "game is not in progress" };
    const verdict = logic.validateAction(g.state, PID, msg.action);
    if (!verdict.ok) return { type: "error", error: verdict.error || "invalid action" };
    g.state = logic.applyAction(g.state, PID, msg.action);
    const end = logic.isGameOver(g.state);
    if (end && end.over) { g.status = "over"; g.result = end; }
    saveGame(g); return stateMsg(g);
  }
  if (msg.type === "reset") {
    g.state = logic.setup(g.seats); g.status = "playing"; g.result = null;
    saveGame(g); return stateMsg(g);
  }
  return null;
}
function deliver(out) {
  if (!out) return;
  if (out.type === "state") applyState(out);
  else if (out.type === "error") note(out.error);
}
function connect() {
  socket = { readyState: WebSocket.OPEN };
  setTimeout(() => send({ type: "join", playerId: PID }), 0);
}
function send(msg) {
  let out = null;
  try { out = handleLocal(JSON.parse(JSON.stringify(msg))); } catch (err) { console.error(err); out = { type: "error", error: "Something went wrong" }; }
  setTimeout(() => deliver(out), 0);
}


function act(action) {
  const a = Object.assign({ px: ROUNDED(self.pos.x), pz: ROUNDED(self.pos.z) }, action);
  send({ type: "action", action: a });
}

/* ── 2. renderer, camera, light ──────────────────────────────────────────── */
const canvas = $("#world");
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
} catch (err) {
  showErr("This browser could not start the 3D village. Try Chrome, Safari or Firefox with hardware acceleration on.");
  throw err;
}
const LITE = new URLSearchParams(location.search).get("lite") === "1";
renderer.setPixelRatio(LITE ? 1 : Math.min(window.devicePixelRatio || 1, 1.75));
renderer.shadowMap.enabled = !LITE;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color("#a9d8ed");
scene.fog = new THREE.Fog("#a9d8ed", 62, 140);

const camera = new THREE.OrthographicCamera(-16, 16, 16, -16, 0.1, 320);
const CAM_DIST = 60;
let camAz = Math.atan2(0.94, 1); // orbit angle, free to turn all the way round
const CAM_PITCH = 0.72;
const ZOOM_PARAM = Number(new URLSearchParams(location.search).get("zoom"));
let camHeight = Number.isFinite(ZOOM_PARAM) && ZOOM_PARAM > 0 ? clamp(ZOOM_PARAM, 12, 70) : 33; // visible world height in units
let camTarget = new THREE.Vector3(0, 0.8, 8);
let camFocus = new THREE.Vector3(0, 0.8, 8);

const hemi = new THREE.HemisphereLight("#fff7e4", "#a9d9a1", 0.85);
scene.add(hemi);
const sun = new THREE.DirectionalLight("#fff2cf", 1.5);
sun.position.set(18, 26, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -30;
sun.shadow.camera.right = 30;
sun.shadow.camera.top = 30;
sun.shadow.camera.bottom = -30;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 90;
sun.shadow.bias = -0.0012;
scene.add(sun);
const moon = new THREE.DirectionalLight("#b9c8f0", 0);
moon.position.set(-14, 22, -12);
scene.add(moon);
const warmLamp = new THREE.PointLight("#ffd9a0", 0, 22, 2);
warmLamp.position.set(0, 3.2, 2);
scene.add(warmLamp);

const world = new THREE.Group();
const interior = new THREE.Group();
avg();
scene.add(world, interior);
function avg() { interior.visible = false; }

/* ── 3. materials & primitives ───────────────────────────────────────────── */
const MATS = new Map();
function mat(color, opts) {
  const key = color + JSON.stringify(opts || {});
  if (MATS.has(key)) return MATS.get(key);
  const m = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    roughness: opts && opts.rough !== undefined ? opts.rough : 0.88,
    metalness: 0,
    flatShading: true,
    emissive: new THREE.Color(opts && opts.emissive ? opts.emissive : "#000000"),
    emissiveIntensity: opts && opts.ei !== undefined ? opts.ei : 1,
    transparent: Boolean(opts && opts.opacity !== undefined && opts.opacity < 1),
    opacity: opts && opts.opacity !== undefined ? opts.opacity : 1,
  });
  MATS.set(key, m);
  return m;
}
const GEO = {};
function geo(key, make) { if (!GEO[key]) GEO[key] = make(); return GEO[key]; }

function addBox(parent, w, h, d, color, x, y, z, opts) {
  const g = geo(`box${w}_${h}_${d}`, () => new THREE.BoxGeometry(w, h, d));
  const m = new THREE.Mesh(g, mat(color, opts));
  m.position.set(x, y, z);
  m.castShadow = Boolean(opts && opts.shadow);
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
function addCyl(parent, rt, rb, h, color, x, y, z, seg, opts) {
  const g = geo(`cyl${rt}_${rb}_${h}_${seg || 12}`, () => new THREE.CylinderGeometry(rt, rb, h, seg || 12));
  const m = new THREE.Mesh(g, mat(color, opts));
  m.position.set(x, y, z);
  m.castShadow = Boolean(opts && opts.shadow);
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
function addSphere(parent, r, color, x, y, z, seg, opts) {
  const g = geo(`sph${r}_${seg || 16}`, () => new THREE.SphereGeometry(r, seg || 16, (seg || 16) - 4));
  const m = new THREE.Mesh(g, mat(color, opts));
  m.position.set(x, y, z);
  m.castShadow = Boolean(opts && opts.shadow);
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
function addCone(parent, r, h, color, x, y, z, seg, opts) {
  const g = geo(`cone${r}_${h}_${seg || 6}`, () => new THREE.ConeGeometry(r, h, seg || 6));
  const m = new THREE.Mesh(g, mat(color, opts));
  m.position.set(x, y, z);
  m.castShadow = Boolean(opts && opts.shadow);
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
function addTorus(parent, r, t, color, x, y, z, opts) {
  const g = geo(`tor${r}_${t}`, () => new THREE.TorusGeometry(r, t, 6, 18));
  const m = new THREE.Mesh(g, mat(color, opts));
  m.position.set(x, y, z);
  m.rotation.x = Math.PI / 2;
  parent.add(m);
  return m;
}

/* ── 4. builders ─────────────────────────────────────────────────────────── */
const OBSTACLES = []; // {x,z,r}
const PICKABLES = []; // {mesh, kind, id}
function obstacle(x, z, r) { OBSTACLES.push({ x, z, r }); }

function cottage(opts) {
  const g = new THREE.Group();
  const w = opts.w, d = opts.d, h = opts.h;
  addBox(g, w, h, d, opts.wall, 0, h / 2, 0, { shadow: true });
  const roof = addCone(g, Math.max(w, d) * 0.82, 2.0, opts.roof, 0, h + 0.95, 0, 4, { shadow: true });
  roof.rotation.y = Math.PI / 4;
  addBox(g, 0.86, 1.5, 0.14, opts.door || "#a9744a", 0, 0.75, d / 2 + 0.04, { shadow: false });
  addSphere(g, 0.07, "#f7d875", 0.26, 0.72, d / 2 + 0.14);
  for (const sx of [-1, 1]) {
    addBox(g, 0.6, 0.6, 0.1, "#fdf4df", sx * w * 0.3, h * 0.62, d / 2 + 0.03, { emissive: "#ffe6ae", ei: 0.35 });
    addBox(g, 0.72, 0.1, 0.16, opts.trim || "#e7d3b3", sx * w * 0.3, h * 0.62 - 0.36, d / 2 + 0.05);
    // window box with a couple of flowers
    addBox(g, 0.7, 0.16, 0.28, "#c98a5a", sx * w * 0.3, h * 0.62 - 0.44, d / 2 + 0.13);
    addSphere(g, 0.085, sx < 0 ? "#f3b5b8" : "#f7d875", sx * w * 0.3, h * 0.62 - 0.3, d / 2 + 0.16, 6);
  }
  addBox(g, 0.36, 1.2, 0.36, opts.chimney || "#d9b3a0", w * 0.28, h + 1.4, -d * 0.24, { shadow: true });
  if (opts.porch) {
    addBox(g, w * 0.9, 0.16, 1.5, "#e7d3b3", 0, 0.16, d / 2 + 0.8, { shadow: true });
    for (const sx of [-1, 1]) addCyl(g, 0.08, 0.08, 1.7, "#e7d3b3", sx * w * 0.36, 1.0, d / 2 + 1.4, 8, { shadow: true });
    addBox(g, w * 0.94, 0.12, 1.7, opts.roof, 0, 1.9, d / 2 + 0.85, { shadow: true });
    addBox(g, 0.5, 0.1, 0.5, "#f7d875", -w * 0.2, 0.28, d / 2 + 0.55);
  }
  if (opts.fence) {
    for (let i = 0; i < 7; i++) {
      addCyl(g, 0.05, 0.05, 0.5, "#f3ead9", -w / 2 + i * (w / 6), 0.25, d / 2 + 1.9, 6);
    }
    addBox(g, w, 0.06, 0.06, "#f3ead9", 0, 0.42, d / 2 + 1.9);
  }
  return g;
}

function treeMesh(kind, s, color) {
  const g = new THREE.Group();
  addCyl(g, 0.13 * s, 0.18 * s, 1.1 * s, "#a9784f", 0, 0.55 * s, 0, 7, { shadow: true });
  if (kind === "pine") {
    addCone(g, 0.78 * s, 1.5 * s, color || "#79b083", 0, 1.7 * s, 0, 7, { shadow: true });
    addCone(g, 0.58 * s, 1.1 * s, color || "#79b083", 0, 2.5 * s, 0, 7, { shadow: true });
  } else {
    addSphere(g, 0.92 * s, color || "#8fc57e", 0, 1.75 * s, 0, 10, { shadow: true });
    addSphere(g, 0.6 * s, color || "#9ad189", 0.45 * s, 2.15 * s, 0.2 * s, 8);
    addSphere(g, 0.55 * s, color || "#86bb74", -0.4 * s, 2.05 * s, -0.3 * s, 8);
  }
  return g;
}

function buildFountain() {
  const g = new THREE.Group();
  addCyl(g, 2.9, 3.0, 0.6, "#ded3c0", 0, 0.3, 0, 20, { shadow: true });
  addCyl(g, 2.55, 2.55, 0.5, "#a9d8ed", 0, 0.62, 0, 20, { opacity: 0.92 });
  addCyl(g, 0.5, 0.62, 1.4, "#e7ddc9", 0, 1.4, 0, 12, { shadow: true });
  addCyl(g, 1.25, 0.95, 0.28, "#ded3c0", 0, 2.05, 0, 14, { shadow: true });
  addCyl(g, 0.95, 0.95, 0.12, "#bfe6f5", 0, 2.2, 0, 14);
  addCyl(g, 0.09, 0.09, 0.75, "#dff2f8", 0, 2.55, 0, 6);
  addSphere(g, 0.17, "#eaf8ff", 0, 2.95, 0, 8);
  const water = g.children[1];
  water.userData.spin = true;
  return g;
}

function buildBench(color) {
  const g = new THREE.Group();
  addBox(g, 1.8, 0.12, 0.6, "#c99b6a", 0, 0.45, 0, { shadow: true });
  addBox(g, 1.8, 0.5, 0.1, "#c99b6a", 0, 0.72, -0.28);
  for (const sx of [-0.75, 0.75]) {
    addBox(g, 0.1, 0.42, 0.5, color || "#a9784f", sx, 0.21, 0);
  }
  return g;
}

function buildStall() {
  const g = new THREE.Group();
  addBox(g, 3.0, 0.16, 1.6, "#d9b98c", 0, 0.9, 0, { shadow: true });
  for (const sx of [-1.3, 1.3]) for (const sz of [-0.6, 0.6]) addCyl(g, 0.07, 0.07, 2.2, "#c99b6a", sx, 1.1, sz, 6);
  addBox(g, 3.4, 0.2, 2.1, "#f3b5b8", 0, 2.25, 0, { shadow: true });
  addBox(g, 3.42, 0.12, 0.5, "#fff3e2", 0, 2.3, 0.35);
  addBox(g, 0.5, 0.34, 0.5, "#ead7b8", -0.8, 1.14, 0);
  addBox(g, 0.5, 0.34, 0.5, "#f7d875", 0.1, 1.14, 0);
  addSphere(g, 0.22, "#e8686b", 0.9, 1.16, 0, 8);
  addSphere(g, 0.22, "#ef9a4a", 1.2, 1.16, 0, 8);
  return g;
}

function buildBoard() {
  const g = new THREE.Group();
  for (const sx of [-0.9, 0.9]) addCyl(g, 0.08, 0.08, 1.6, "#c99b6a", sx, 0.8, 0, 6);
  addBox(g, 2.2, 1.2, 0.12, "#c99b6a", 0, 1.5, 0, { shadow: true });
  addBox(g, 2.0, 1.0, 0.05, "#f6ecd8", 0, 1.5, 0.1);
  addBox(g, 0.5, 0.6, 0.03, "#fffaf1", -0.55, 1.5, 0.14);
  addBox(g, 0.55, 0.42, 0.03, "#f3d3d5", 0.3, 1.6, 0.14);
  return g;
}

function buildMailbox() {
  const g = new THREE.Group();
  addCyl(g, 0.08, 0.08, 1.1, "#c99b6a", 0, 0.55, 0, 6);
  addBox(g, 0.6, 0.45, 0.85, "#a9d8ed", 0, 1.3, 0, { shadow: true });
  addBox(g, 0.62, 0.12, 0.2, "#f3b5b8", 0, 1.56, 0.34);
  addBox(g, 0.08, 0.5, 0.08, "#e8686b", 0.4, 1.6, 0);
  return g;
}

function buildLamp() {
  const g = new THREE.Group();
  addCyl(g, 0.07, 0.1, 2.4, "#6f6459", 0, 1.2, 0, 6);
  addSphere(g, 0.22, "#fff0c0", 0, 2.55, 0, 10, { emissive: "#ffe6a8", ei: 0.9 });
  addCone(g, 0.28, 0.22, "#6f6459", 0, 2.75, 0, 6);
  return g;
}

/* ── 5. world assembly ───────────────────────────────────────────────────── */
let built = false;
let worldBits = { nodeRoot: null, plotRoot: null, villagerRoot: null, player: null, placedRoot: null, yardThings: [] };
const nodeMeshes = new Map();
const villagerViews = new Map();
const waterMeshes = [];
const spinMeshes = [];
const flowerField = { mesh: null, geoms: [] };

function buildWorld(v) {
  world.clear();
  OBSTACLES.length = 0;
  PICKABLES.length = 0;

  // ground
  const groundGeo = new THREE.CircleGeometry(78, 56);
  const ground = new THREE.Mesh(groundGeo, mat("#a9d9a1", { rough: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  world.add(ground);

  // soft meadow colour patches would read as unfinished decals, so the ground
  // keeps one honest colour and lets the planting do the work

  // plaza
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(7.4, 40), mat("#e6ded1"));
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = 0.02;
  plaza.receiveShadow = true;
  world.add(plaza);
  const plazaIn = new THREE.Mesh(new THREE.CircleGeometry(6.4, 36), mat("#efe8dc"));
  plazaIn.rotation.x = -Math.PI / 2;
  plazaIn.position.y = 0.03;
  plazaIn.receiveShadow = true;
  world.add(plazaIn);
  addTorus(world, 6.9, 0.12, "#d8cbb6", 0, 0.04, 0);

  // paths
  for (const [x, z, w, l, rot] of [[0, -12, 3.2, 18, 0], [-11, -2, 3.2, 20, 0.85], [11, -6, 3.2, 20, -0.75], [12, 14, 3.0, 16, 0.9], [0, 17, 3.0, 12, 0]]) {
    const path = new THREE.Mesh(new THREE.PlaneGeometry(w, l), mat("#efe3cc"));
    path.rotation.x = -Math.PI / 2;
    path.rotation.z = rot;
    path.position.set(x, 0.012, z);
    path.receiveShadow = true;
    world.add(path);
  }

  // zone grounds
  const woods = new THREE.Mesh(new THREE.CircleGeometry(9.6, 26), mat("#98c98f", { opacity: 0.85 }));
  woods.rotation.x = -Math.PI / 2;
  woods.position.set(16, 0.008, -16);
  woods.receiveShadow = true;
  world.add(woods);

  const field = new THREE.Mesh(new THREE.PlaneGeometry(12, 9), mat("#cbb489"));
  field.rotation.x = -Math.PI / 2;
  field.position.set(17, 0.01, 8);
  field.receiveShadow = true;
  world.add(field);
  for (let i = 0; i < 5; i++) {
    const row = new THREE.Mesh(new THREE.PlaneGeometry(11, 0.7), mat("#b99f74"));
    row.rotation.x = -Math.PI / 2;
    row.position.set(17, 0.02, 4.8 + i * 1.6);
    world.add(row);
  }

  // pond
  const shore = new THREE.Mesh(new THREE.CircleGeometry(8.6, 30), mat("#ded3c0"));
  shore.rotation.x = -Math.PI / 2;
  shore.position.set(0, 0.015, 24);
  shore.receiveShadow = true;
  world.add(shore);
  const water = new THREE.Mesh(new THREE.CircleGeometry(7.4, 32), mat("#a9d8ed", { rough: 0.25, opacity: 0.94 }));
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, 0.04, 24);
  water.userData.water = true;
  world.add(water);
  obstacle(0, 24, 6.6);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    addCyl(world, 0.05, 0.05, 0.9, "#8fbf7a", Math.cos(a) * 7.1, 0.45, 24 + Math.sin(a) * 7.1, 5);
  }
  for (let i = 0; i < 5; i++) {
    const pad = new THREE.Mesh(new THREE.CircleGeometry(0.42, 10), mat("#7fae5c"));
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(-2.4 + i * 1.2, 0.06, 22 + (i % 3) * 1.4);
    world.add(pad);
  }

  // fountain + plaza furniture
  const fountain = buildFountain();
  world.add(fountain);
  obstacle(0, 0, 3.2);
  for (const [x, z, rot] of [[-4.6, -2.6, 0.5], [4.6, -2.6, -0.5], [-4.8, 3.4, -0.4], [4.8, 3.4, 0.4]]) {
    const bench = buildBench();
    bench.position.set(x, 0, z);
    bench.rotation.y = rot;
    world.add(bench);
  }
  for (const [x, z] of [[-6.2, -5.4], [6.2, -5.4], [-6.2, 5.6], [6.2, 5.6]]) {
    const lamp = buildLamp();
    lamp.position.set(x, 0, z);
    lamp.userData.lamp = true;
    world.add(lamp);
  }
  const board = buildBoard();
  board.position.set(4.2, 0, 1.4);
  board.rotation.y = -0.6;
  world.add(board);
  tagPickable(board, "board", "board");

  const stall = buildStall();
  stall.position.set(-4.8, 0, 3.2);
  stall.rotation.y = 0.5;
  world.add(stall);
  obstacle(-4.8, 3.2, 1.9);
  tagPickable(stall, "shop", "stall");

  const mail = buildMailbox();
  mail.position.set(-10.4, 0, -8);
  world.add(mail);
  obstacle(-10.4, -8, 0.5);
  tagPickable(mail, "mailbox", "mail");

  // flower beds at the square edges — two instanced meshes for the whole ring
  {
    const bedBox = new THREE.InstancedMesh(new THREE.BoxGeometry(0.8, 0.1, 0.5), mat("#c98a5a"), 24);
    const bedBloom = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 6, 5), mat("#fff8e7"), 24);
    bedBloom.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(24 * 3), 3);
    const bm = new THREE.Matrix4();
    const bq = new THREE.Quaternion();
    const be = new THREE.Euler();
    const bc = new THREE.Color();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const x = Math.cos(a) * 6.6;
      const z = Math.sin(a) * 6.6;
      be.set(0, a, 0);
      bq.setFromEuler(be);
      bm.compose(new THREE.Vector3(x, 0.06, z), bq, new THREE.Vector3(1, 1, 1));
      bedBox.setMatrixAt(i, bm);
      bm.compose(new THREE.Vector3(x, 0.2, z), bq, new THREE.Vector3(1, 1, 1));
      bedBloom.setMatrixAt(i, bm);
      bc.set(i % 2 ? "#f3b5b8" : i % 3 ? "#f7d875" : "#a9c6ed");
      bedBloom.setColorAt(i, bc);
    }
    bedBox.instanceMatrix.needsUpdate = true;
    bedBloom.instanceMatrix.needsUpdate = true;
    if (bedBloom.instanceColor) bedBloom.instanceColor.needsUpdate = true;
    world.add(bedBox, bedBloom);
  }

  // homes
  const homes = v.catalog.villagers;
  const roofColors = { benny: "#e8909d", mimi: "#f3b5b8", oliver: "#e8a06b", poppy: "#b9b3c9", daisy: "#a9d8ed" };
  for (const h of homes) {
    const c = cottage({ w: 3.5, d: 3.2, h: 2.3, wall: "#fff6e6", roof: roofColors[h.id] || "#f3b5b8", fence: true });
    c.position.set(h.home.x, 0, h.home.z);
    c.rotation.y = Math.atan2(-h.home.x, -h.home.z) + Math.PI;
    world.add(c);
    obstacle(h.home.x, h.home.z, 3.3); // keep the fence line clear too
  }

  // player cottage + garden
  const home = cottage({ w: 5.4, d: 4.6, h: 2.9, wall: "#fff3e0", roof: "#e8909d", porch: true, chimney: "#d9b3a0" });
  home.position.set(-14, 0, -6);
  home.rotation.y = Math.PI * 0.15;
  world.add(home);
  obstacle(-14, -6, 3.6);
  const doorZone = new THREE.Mesh(new THREE.CircleGeometry(1.2, 12), new THREE.MeshBasicMaterial({ visible: false }));
  doorZone.position.set(-14, 0.05, -3.2);
  world.add(doorZone);
  tagPickable(doorZone, "door", "home");

  // garden fence + plots
  for (let i = 0; i < 9; i++) addCyl(world, 0.06, 0.06, 0.55, "#f3ead9", -19.4 + i * 1.9, 0.27, -15.4, 6);
  addBox(world, 15.4, 0.07, 0.07, "#f3ead9", -11.8, 0.46, -15.4);
  worldBits.plotRoot = new THREE.Group();
  world.add(worldBits.plotRoot);
  worldBits.gardenRoot = new THREE.Group();
  world.add(worldBits.gardenRoot);
  for (const p of v.plots) {
    const soil = addBox(worldBits.plotRoot, 1.7, 0.14, 1.7, "#a9784f", p.x, 0.07, p.z);
    soil.receiveShadow = true;
  }
  // garden sign
  const sign = new THREE.Group();
  addCyl(sign, 0.06, 0.06, 0.9, "#c99b6a", 0, 0.45, 0, 6);
  addBox(sign, 0.9, 0.4, 0.06, "#f6ecd8", 0, 0.95, 0);
  sign.position.set(-19.2, 0, -9.6);
  world.add(sign);

  // trees
  const oak = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), mat("#8fc57e", { rough: 0.95 }), 64);
  oak.castShadow = true;
  oak.receiveShadow = true;
  const pine = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 7), mat("#79b083", { rough: 0.95 }), 32);
  pine.castShadow = true;
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.2, 1, 6), mat("#a9784f"), 96);
  trunk.castShadow = true;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  let oaks = 0, pines = 0, trunks = 0;
  for (const t of v.trees) {
    sc.set(1.05 * t.s, 1.0 * t.s, 1.05 * t.s);
    m4.compose(new THREE.Vector3(t.x, 1.75 * t.s, t.z), q, sc);
    if (t.k === "pine") {
      if (pines < 32) pine.setMatrixAt(pines++, m4);
      sc.set(t.s, 2.4 * t.s, t.s);
      m4.compose(new THREE.Vector3(t.x, 1.3 * t.s, t.z), q, sc);
      if (trunks < 96) trunk.setMatrixAt(trunks++, m4);
    } else {
      sc.set(0.95 * t.s, 0.9 * t.s, 0.95 * t.s);
      m4.compose(new THREE.Vector3(t.x, 1.8 * t.s, t.z), q, sc);
      if (oaks < 64) oak.setMatrixAt(oaks++, m4);
      sc.set(t.s, 1.3 * t.s, t.s);
      m4.compose(new THREE.Vector3(t.x, 0.6 * t.s, t.z), q, sc);
      if (trunks < 96) trunk.setMatrixAt(trunks++, m4);
    }
    obstacle(t.x, t.z, Math.max(0.55, t.s * 0.5));
  }
  oak.count = oaks; pine.count = pines; trunk.count = trunks;
  oak.instanceMatrix.needsUpdate = true; pine.instanceMatrix.needsUpdate = true; trunk.instanceMatrix.needsUpdate = true;
  world.add(oak, pine, trunk);

  // bushes
  const bushGeo = new THREE.IcosahedronGeometry(0.55, 0);
  const bushes = new THREE.InstancedMesh(bushGeo, mat("#86bb74"), Math.max(1, v.bushes.length));
  let bi = 0;
  for (const b of v.bushes) {
    m4.compose(new THREE.Vector3(b.x, 0.4 * b.s + 0.15, b.z), q, new THREE.Vector3(b.s, b.s * 0.9, b.s));
    bushes.setMatrixAt(bi++, m4);
    if (b.flower) addSphere(world, 0.09, "#f3b5b8", b.x + 0.2, 0.7 * b.s, b.z, 6);
  }
  bushes.count = bi;
  bushes.instanceMatrix.needsUpdate = true;
  world.add(bushes);

  // grass tufts + tiny flowers (instanced, one draw call each)
  const bladeGeo = new THREE.ConeGeometry(0.07, 0.34, 4);
  const blades = new THREE.InstancedMesh(bladeGeo, mat("#8fc97d"), 420);
  let gi = 0;
  const rnd = seeded(9182);
  for (let i = 0; i < 460; i++) {
    const x = (rnd() - 0.5) * 62;
    const z = (rnd() - 0.5) * 62;
    if (blockedClient(x, z)) continue;
    m4.compose(new THREE.Vector3(x, 0.17, z), q, new THREE.Vector3(1, 0.7 + rnd(), 1));
    blades.setMatrixAt(gi++, m4);
    if (gi >= 420) break;
  }
  blades.count = gi;
  blades.instanceMatrix.needsUpdate = true;
  world.add(blades);

  const petalGeo = new THREE.SphereGeometry(0.09, 6, 5);
  const petals = new THREE.InstancedMesh(petalGeo, mat("#fff8e7"), 220);
  petals.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(220 * 3), 3);
  let pi = 0;
  const colors = ["#f3b5b8", "#f7d875", "#a9c6ed", "#fff8e7"];
  const col = new THREE.Color();
  for (let i = 0; i < 300; i++) {
    const x = (rnd() - 0.5) * 56;
    const z = (rnd() - 0.5) * 56;
    if (blockedClient(x, z)) continue;
    m4.compose(new THREE.Vector3(x, 0.12, z), q, new THREE.Vector3(1, 1, 1));
    petals.setMatrixAt(pi, m4);
    col.set(colors[Math.floor(rnd() * colors.length)]);
    petals.setColorAt(pi, col);
    pi++;
    if (pi >= 220) break;
  }
  petals.count = pi;
  petals.instanceMatrix.needsUpdate = true;
  if (petals.instanceColor) petals.instanceColor.needsUpdate = true;
  world.add(petals);

  // dynamic roots
  worldBits.nodeRoot = new THREE.Group();
  worldBits.villagerRoot = new THREE.Group();
  world.add(worldBits.nodeRoot, worldBits.villagerRoot);

  worldBits.player = makeHuman(v.look);
  world.add(worldBits.player);

  addVillageDressing();
  addComingSoon();

  // fireflies + butterflies
  buildCritters();

  // pond ducks (Little Moment)
  worldBits.ducks = makeDucks();
  worldBits.ducks.visible = false;
  world.add(worldBits.ducks);

  built = true;
  waterMeshes.length = 0;
  spinMeshes.length = 0;
  world.traverse((o) => {
    if (o.userData.water) waterMeshes.push(o);
    if (o.userData.spin) spinMeshes.push(o);
  });
  syncWorld(v);
  flashHint("Hold and drag to walk · tap to head somewhere · E to interact", 6500);
}

/* ── village dressing: every corner gets something to look at ─────────────── */
function addVillageDressing() {
  // Sunny Fields — scarecrow, bales, barrow, crates
  const scare = new THREE.Group();
  addCyl(scare, 0.06, 0.07, 1.9, "#a9784f", 0, 0.95, 0, 6, { shadow: true });
  addBox(scare, 1.05, 0.08, 0.08, "#a9784f", 0, 1.5, 0);
  addBox(scare, 0.5, 0.62, 0.26, "#a9c6ed", 0, 1.2, 0);
  addSphere(scare, 0.23, "#f0d9a8", 0, 2.0, 0, 10, { shadow: true });
  addCone(scare, 0.36, 0.24, "#e8a06b", 0, 2.24, 0, 8);
  addSphere(scare, 0.04, "#3a3230", -0.08, 2.02, 0.2, 6);
  addSphere(scare, 0.04, "#3a3230", 0.08, 2.02, 0.2, 6);
  addBox(scare, 1.1, 0.04, 0.04, "#e8a06b", 0, 1.62, 0);
  scare.position.set(21.4, 0, 4.2);
  scare.rotation.y = -0.5;
  world.add(scare);
  obstacle(21.4, 4.2, 0.5);

  for (const [x, z, rot] of [[13.6, 12.6, 0.4], [17.9, 13.1, -0.2], [15.4, 13.6, 1.1]]) {
    const bale = new THREE.Group();
    const drum = addCyl(bale, 0.52, 0.52, 0.86, "#e8cd85", 0, 0.52, 0, 12, { shadow: true });
    drum.rotation.z = Math.PI / 2;
    addTorus(bale, 0.5, 0.03, "#cfae62", 0, 0.52, 0.44);
    bale.position.set(x, 0, z);
    bale.rotation.y = rot;
    world.add(bale);
  }

  const barrow = new THREE.Group();
  addBox(barrow, 0.9, 0.35, 0.56, "#a9c6ed", 0, 0.45, 0, { shadow: true });
  for (const sx of [-1, 1]) addCyl(barrow, 0.04, 0.04, 0.7, "#8a6a48", sx * 0.5, 0.45, 0.4, 5).rotation.x = 0.4;
  addCyl(barrow, 0.22, 0.22, 0.1, "#6f6459", 0.1, 0.22, 0.36, 10).rotation.z = Math.PI / 2;
  for (let i = 0; i < 3; i++) addSphere(barrow, 0.1, "#ef9a4a", -0.2 + i * 0.2, 0.66, 0, 6);
  barrow.position.set(12.4, 0, 4.2);
  barrow.rotation.y = 0.7;
  world.add(barrow);
  obstacle(12.4, 4.2, 0.6);

  for (const [x, z, s] of [[19.6, 6.2, 0.9], [19.9, 5.4, 0.7], [20.3, 6.4, 0.55]]) {
    addBox(world, 0.7 * s, 0.55 * s, 0.7 * s, "#c99b6a", x, 0.28 * s, z);
    addBox(world, 0.72 * s, 0.06, 0.72 * s, "#e7d3b3", x, 0.57 * s, z);
  }

  // Whispering Woods — log, stumps, ferns, mushroom rings
  const log = addCyl(world, 0.34, 0.36, 2.4, "#a9784f", 21, 0.36, -12.4, 9, { shadow: true });
  log.rotation.z = Math.PI / 2;
  log.rotation.y = 0.5;
  addCyl(world, 0.2, 0.2, 0.02, "#d9b98c", 22.1, 0.36, -11.9, 9).rotation.z = Math.PI / 2;
  obstacle(21, -12.4, 1.1);

  for (const [x, z, h] of [[12.6, -19.6, 0.5], [19.2, -20.4, 0.42], [23.4, -16.8, 0.55]]) {
    addCyl(world, 0.3, 0.34, h, "#a9784f", x, h / 2, z, 9, { shadow: true });
    addCyl(world, 0.24, 0.26, 0.04, "#d9b98c", x, h, z, 9);
    obstacle(x, z, 0.4);
  }
  const rnd = seeded(4242);
  // ferns as one instanced mesh — 3 fronds per clump, one draw call for all of them
  const ferns = new THREE.InstancedMesh(new THREE.ConeGeometry(0.1, 0.7, 4), mat("#6fa86a"), 60);
  const fernM = new THREE.Matrix4();
  const fernQ = new THREE.Quaternion();
  const fernE = new THREE.Euler();
  let fi = 0;
  for (let i = 0; i < 22 && fi < 60; i++) {
    const a = rnd() * Math.PI * 2;
    const d = 3 + rnd() * 7;
    const x = 16 + Math.cos(a) * d;
    const z = -16 + Math.sin(a) * d;
    if (blockedClient(x, z)) continue;
    for (let k = 0; k < 3 && fi < 60; k++) {
      fernE.set((rnd() - 0.5) * 0.5, rnd() * Math.PI, (rnd() - 0.5) * 0.7);
      fernQ.setFromEuler(fernE);
      fernM.compose(new THREE.Vector3(x + (rnd() - 0.5) * 0.4, 0.3, z + (rnd() - 0.5) * 0.4), fernQ, new THREE.Vector3(1, 0.8 + rnd() * 0.6, 1));
      ferns.setMatrixAt(fi++, fernM);
    }
  }
  ferns.count = fi;
  ferns.instanceMatrix.needsUpdate = true;
  world.add(ferns);

  const caps = new THREE.InstancedMesh(new THREE.ConeGeometry(0.11, 0.1, 6), mat("#e06b6b"), 24);
  const stems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.045, 0.16, 5), mat("#f0e2cc"), 24);
  const mushM = new THREE.Matrix4();
  const mushQ = new THREE.Quaternion();
  let mi = 0;
  for (const [cx, cz] of [[13.2, -14.4], [20.6, -18.6], [11.8, -18.2], [23.2, -12.6]]) {
    for (let i = 0; i < 3; i++) {
      const x = cx + (rnd() - 0.5) * 1.1;
      const z = cz + (rnd() - 0.5) * 1.1;
      mushM.compose(new THREE.Vector3(x, 0.08, z), mushQ, new THREE.Vector3(1, 1, 1));
      stems.setMatrixAt(mi, mushM);
      mushM.compose(new THREE.Vector3(x, 0.2, z), mushQ, new THREE.Vector3(1, 1, 1));
      caps.setMatrixAt(mi, mushM);
      mi++;
    }
  }
  stems.count = mi;
  caps.count = mi;
  stems.instanceMatrix.needsUpdate = true;
  caps.instanceMatrix.needsUpdate = true;
  world.add(stems, caps);

  // Pebble Pond — little dock, rowboat, cattails, stepping stones
  const dock = new THREE.Group();
  addBox(dock, 2.6, 0.12, 1.4, "#c99b6a", 0, 0.28, 0, { shadow: true });
  for (const sx of [-1.1, 1.1]) for (const sz of [-0.55, 0.55]) addCyl(dock, 0.08, 0.08, 0.9, "#8a6a48", sx, 0.12, sz, 6);
  dock.position.set(-2.2, 0, 18.2);
  dock.rotation.y = 0.1;
  world.add(dock);

  const boat = new THREE.Group();
  addBox(boat, 0.9, 0.24, 1.9, "#d9b98c", 0, 0.12, 0, { shadow: true });
  addCone(boat, 0.45, 0.6, "#d9b98c", 0, 0.12, 1.15, 4).rotation.x = Math.PI / 2;
  addCone(boat, 0.45, 0.6, "#d9b98c", 0, 0.12, -1.15, 4).rotation.x = -Math.PI / 2;
  addBox(boat, 0.55, 0.06, 0.5, "#e7d3b3", 0, 0.26, -0.3);
  boat.position.set(3.2, 0.05, 21.4);
  boat.rotation.y = 0.6;
  world.add(boat);

  // cattails around the pond, instanced
  const reedStems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.03, 0.035, 1, 4), mat("#7fae5c"), 16);
  const reedHeads = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.05, 0.24, 5), mat("#a9784f"), 16);
  const reedM = new THREE.Matrix4();
  const reedQ = new THREE.Quaternion();
  const reedE = new THREE.Euler();
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const r = 7.2 + (i % 3) * 0.4;
    const x = Math.cos(a) * r;
    const z = 24 + Math.sin(a) * r * 0.95;
    const h = 0.9 + (i % 4) * 0.2;
    reedE.set(0, a, 0);
    reedQ.setFromEuler(reedE);
    reedM.compose(new THREE.Vector3(x, h / 2, z), reedQ, new THREE.Vector3(1, h, 1));
    reedStems.setMatrixAt(i, reedM);
    reedM.compose(new THREE.Vector3(x, h, z), reedQ, new THREE.Vector3(1, 1, 1));
    reedHeads.setMatrixAt(i, reedM);
  }
  reedStems.count = 14;
  reedHeads.count = 14;
  reedStems.instanceMatrix.needsUpdate = true;
  reedHeads.instanceMatrix.needsUpdate = true;
  world.add(reedStems, reedHeads);
  for (let i = 0; i < 6; i++) addCyl(world, 0.26, 0.28, 0.06, "#ded3c0", -4.4 - i * 0.7, 0.04, 17.4 + i * 0.5, 8);

  // Your little home — laundry line, bird bath, stepping stones, woodpile
  const laundry = new THREE.Group();
  for (const sx of [-1.7, 1.7]) addCyl(laundry, 0.06, 0.06, 1.6, "#a9784f", sx, 0.8, 0, 6);
  addBox(laundry, 3.4, 0.02, 0.02, "#e7d3b3", 0, 1.5, 0);
  for (let i = 0; i < 3; i++) addBox(laundry, 0.5, 0.55, 0.03, ["#f3b5b8", "#a9d8ed", "#f7d875"][i], -1 + i, 1.2, 0.02);
  laundry.position.set(-19.6, 0, -1.2);
  laundry.rotation.y = 0.35;
  world.add(laundry);
  obstacle(-19.6, -1.2, 0.4);

  const bath = new THREE.Group();
  addCyl(bath, 0.5, 0.42, 0.18, "#ded3c0", 0, 0.6, 0, 12);
  addCyl(bath, 0.12, 0.16, 0.55, "#ded3c0", 0, 0.3, 0, 8);
  addSphere(bath, 0.38, "#bfe6f5", 0, 0.66, 0, 10);
  addSphere(bath, 0.1, "#f7d875", 0.3, 0.78, 0.2, 6);
  bath.position.set(-11.4, 0, -10.6);
  world.add(bath);
  obstacle(-11.4, -10.6, 0.4);

  for (let i = 0; i < 5; i++) addCyl(world, 0.34, 0.34, 0.06, "#e6ded1", -11.2 - i * 0.75, 0.04, -3.6 - i * 0.55, 8);
  for (let i = 0; i < 6; i++) addCyl(world, 0.12, 0.13, 0.5, "#a9784f", -16.6 + i * 0.3, 0.25 + (i % 2) * 0.24, -7.4, 6);

  // Meadow Square — bunting, flower cart, stone planters, signposts
  for (const [x1, z1, x2, z2] of [[-6.2, -5.4, 6.2, -5.4], [6.2, 5.6, -6.2, 5.6]]) {
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const x = x1 + (x2 - x1) * t;
      const z = z1 + (z2 - z1) * t;
      addCone(world, 0.14, 0.26, ["#f3b5b8", "#f7d875", "#a9d8ed", "#a9d9a1"][i % 4], x, 2.15 - Math.sin(t * Math.PI) * 0.18, z, 4).rotation.x = Math.PI;
    }
  }

  const cart = new THREE.Group();
  addBox(cart, 1.5, 0.16, 0.9, "#d9b98c", 0, 0.72, 0, { shadow: true });
  for (const sx of [-0.55, 0.55]) for (const sz of [-0.42, 0.42]) addCyl(cart, 0.2, 0.2, 0.06, "#8a6a48", sx, 0.24, sz, 10);
  for (const [dx, dz, c] of [[-0.4, 0, "#f3b5b8"], [0, 0, "#f7d875"], [0.4, 0, "#a9c6ed"], [0.2, 0.24, "#fff8e7"]]) {
    addBox(cart, 0.26, 0.2, 0.26, "#c98a5a", dx, 0.86, dz, 6);
    addSphere(cart, 0.13, c, dx, 1.02, dz, 6);
  }
  cart.position.set(2.6, 0, 5.4);
  cart.rotation.y = -0.5;
  world.add(cart);
  obstacle(2.6, 5.4, 0.8);

  for (const [x, z] of [[-7.2, 0.2], [7.2, 0.4], [0.2, -7.6]]) {
    addCyl(world, 0.42, 0.48, 0.42, "#e6ded1", x, 0.21, z, 10);
    addSphere(world, 0.1, "#f3b5b8", x - 0.1, 0.5, z, 6);
    addSphere(world, 0.09, "#f7d875", x + 0.12, 0.5, z + 0.1, 6);
  }

  for (const [x, z, rot] of [[-8.4, 5.2, 0.6], [9.2, 3.2, -0.9], [8.2, -7.6, -0.4], [-8.8, -7.2, 0.9]]) {
    const post = new THREE.Group();
    addCyl(post, 0.06, 0.07, 1.3, "#a9784f", 0, 0.65, 0, 6);
    addBox(post, 0.72, 0.2, 0.05, "#f6ecd8", 0, 1.12, 0);
    post.position.set(x, 0, z);
    post.rotation.y = rot;
    world.add(post);
  }

  // The land past the village: dense belts of trees, undergrowth and a few
  // small places of interest, so the map never ends at a bare line of grass.
  const outerRnd = seeded(9911);
  const trunkGeo = new THREE.CylinderGeometry(0.2, 0.26, 1.4, 6);
  const leafGeo = new THREE.IcosahedronGeometry(1, 0);
  const MAX_OUTER = 420;
  const trunks = new THREE.InstancedMesh(trunkGeo, mat("#a9784f"), MAX_OUTER);
  const leaves = new THREE.InstancedMesh(leafGeo, mat("#8fc57e"), MAX_OUTER);
  const crowns = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 7), mat("#79b083"), 160);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const belt = [
    { from: 29, to: 35, count: 110, scale: [0.9, 1.5] },
    { from: 35, to: 46, count: 130, scale: [1.0, 1.8] },
    { from: 46, to: 64, count: 120, scale: [1.1, 2.0] },
  ];
  let oi = 0, ci = 0;
  for (const band of belt) {
    for (let i = 0; i < band.count && oi < MAX_OUTER; i++) {
      const a = outerRnd() * Math.PI * 2;
      const d = band.from + outerRnd() * (band.to - band.from);
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      if (Math.abs(x) > 74 || Math.abs(z) > 74) continue;
      const s = band.scale[0] + outerRnd() * (band.scale[1] - band.scale[0]);
      m4.compose(new THREE.Vector3(x, 0.7 * s, z), q, new THREE.Vector3(s, s, s));
      trunks.setMatrixAt(oi, m4);
      if (outerRnd() < 0.28) {
        m4.compose(new THREE.Vector3(x, 1.9 * s, z), q, new THREE.Vector3(0.9 * s, 2.2 * s, 0.9 * s));
        if (ci < 160) crowns.setMatrixAt(ci++, m4);
      } else {
        m4.compose(new THREE.Vector3(x, 1.8 * s, z), q, new THREE.Vector3(1.15 * s, 1.0 * s, 1.15 * s));
      }
      leaves.setMatrixAt(oi, m4);
      oi++;
    }
  }
  trunks.count = oi;
  leaves.count = oi;
  crowns.count = ci;
  trunks.instanceMatrix.needsUpdate = true;
  leaves.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  world.add(trunks, leaves, crowns);

  // undergrowth: a hedge line and bushes, one draw call each
  const scrub = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.55, 0), mat("#86bb74"), 220);
  let si = 0;
  for (let i = 0; i < 420 && si < 220; i++) {
    const a = outerRnd() * Math.PI * 2;
    const d = 27 + outerRnd() * 33;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (Math.abs(x) > 74 || Math.abs(z) > 74) continue;
    if (blockedClient(x, z)) continue;
    const s = 0.5 + outerRnd() * 0.85;
    m4.compose(new THREE.Vector3(x, 0.35 * s, z), q, new THREE.Vector3(s, s * 0.8, s));
    scrub.setMatrixAt(si++, m4);
  }
  scrub.count = si;
  scrub.instanceMatrix.needsUpdate = true;
  world.add(scrub);

  const tufts = new THREE.InstancedMesh(new THREE.ConeGeometry(0.09, 0.45, 4), mat("#9ad189"), 380);
  let ti = 0;
  for (let i = 0; i < 900 && ti < 380; i++) {
    const a = outerRnd() * Math.PI * 2;
    const d = 12 + outerRnd() * 46;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (Math.abs(x) > 74 || Math.abs(z) > 74) continue;
    if (blockedClient(x, z)) continue;
    m4.compose(new THREE.Vector3(x, 0.2, z), q, new THREE.Vector3(1, 0.7 + outerRnd() * 0.9, 1));
    tufts.setMatrixAt(ti++, m4);
  }
  tufts.count = ti;
  tufts.instanceMatrix.needsUpdate = true;
  world.add(tufts);

  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.5, 0), mat("#d8d2c4"), 120);
  let ri = 0;
  for (let i = 0; i < 320 && ri < 120; i++) {
    const a = outerRnd() * Math.PI * 2;
    const d = 9 + outerRnd() * 55;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (blockedClient(x, z)) continue;
    const s = 0.4 + outerRnd() * 0.9;
    m4.compose(new THREE.Vector3(x, 0.2 * s, z), q, new THREE.Vector3(s, s * 0.7, s));
    rocks.setMatrixAt(ri++, m4);
  }
  rocks.count = ri;
  rocks.instanceMatrix.needsUpdate = true;
  world.add(rocks);

  const blooms = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 5, 4), mat("#fff8e7"), 340);
  blooms.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(340 * 3), 3);
  const bcol = new THREE.Color();
  const palette = ["#f3b5b8", "#f7d875", "#a9c6ed", "#fff8e7", "#e8a7b8"];
  let bi = 0;
  for (let i = 0; i < 900 && bi < 340; i++) {
    const a = outerRnd() * Math.PI * 2;
    const d = 10 + outerRnd() * 30;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (blockedClient(x, z)) continue;
    m4.compose(new THREE.Vector3(x, 0.12, z), q, new THREE.Vector3(1, 1, 1));
    blooms.setMatrixAt(bi, m4);
    bcol.set(palette[Math.floor(outerRnd() * palette.length)]);
    blooms.setColorAt(bi, bcol);
    bi++;
  }
  blooms.count = bi;
  blooms.instanceMatrix.needsUpdate = true;
  if (blooms.instanceColor) blooms.instanceColor.needsUpdate = true;
  world.add(blooms);

  // A few small places out in the wild, so there is always somewhere to walk.
  const camp = new THREE.Group();
  addCone(camp, 1.5, 1.7, "#e8a06b", 0, 0.85, 0, 5, { shadow: true });
  addBox(camp, 0.9, 0.05, 0.05, "#a9784f", 1.4, 0.1, 0.4);
  addCone(camp, 0.5, 0.3, "#c9b6a0", 2.0, 0.12, 0.4, 7);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    addSphere(camp, 0.12, "#8a7d70", 2.0 + Math.cos(a) * 0.45, 0.1, 0.4 + Math.sin(a) * 0.45, 6);
  }
  camp.position.set(-27, 0, 16);
  camp.rotation.y = 0.9;
  world.add(camp);
  obstacle(-27, 16, 1.7);

  const hayField = new THREE.Group();
  for (let i = 0; i < 7; i++) {
    const bale = addCyl(hayField, 0.5, 0.5, 0.8, "#e8cd85", (i % 3) * 1.6, 0.5, Math.floor(i / 3) * 1.6, 10, { shadow: true });
    bale.rotation.z = Math.PI / 2;
  }
  hayField.position.set(26, 0, 30);
  hayField.rotation.y = -0.4;
  world.add(hayField);
  obstacle(26.8, 30.4, 2.4);

  const stones = new THREE.Group();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    addCyl(stones, 0.5, 0.6, 1.6 + (i % 3) * 0.3, "#d8d2c4", Math.cos(a) * 3.2, 0.9, Math.sin(a) * 3.2, 6, { shadow: true });
  }
  stones.position.set(-28, 0, -22);
  world.add(stones);
  obstacle(-28, -22, 3.6);

  const swing = new THREE.Group();
  addBox(swing, 0.1, 2.2, 0.1, "#a9784f", -0.9, 1.1, 0, { shadow: true });
  addBox(swing, 0.1, 2.2, 0.1, "#a9784f", 0.9, 1.1, 0, { shadow: true });
  addBox(swing, 2.0, 0.1, 0.1, "#a9784f", 0, 2.2, 0);
  for (const sx of [-0.35, 0.35]) addBox(swing, 0.03, 1.3, 0.03, "#e7d3b3", sx, 1.5, 0);
  addBox(swing, 0.7, 0.08, 0.3, "#c99b6a", 0, 0.85, 0);
  swing.position.set(22, 0, -32);
  swing.rotation.y = -0.7;
  world.add(swing);
  obstacle(22, -32, 1.2);
}

/* ── places that are still being built, each with its own sign ───────────── */
function signTexture(lines, bg, fg) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = bg || "#f6ecd8";
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = "#b3926a";
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 240);
  ctx.fillStyle = fg || "#7a6142";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach((line, i) => {
    ctx.font = i === 0 ? "bold 58px Georgia, serif" : "bold 40px Georgia, serif";
    ctx.fillText(line, 256, 96 + i * 74);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSignBoard(lines, w, h, bg, fg) {
  const g = new THREE.Group();
  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: signTexture(lines, bg, fg), side: THREE.DoubleSide }),
  );
  board.position.y = 2.1;
  g.add(board);
  for (const sx of [-w * 0.36, w * 0.36]) {
    addCyl(g, 0.07, 0.08, 1.9, "#a9784f", sx, 0.95, 0, 6, { shadow: true });
  }
  return g;
}

function addComingSoon() {
  // Lily Lake — a second lake, still being filled
  const lakeX = -28;
  const lakeZ = 24;
  const shore = new THREE.Mesh(new THREE.CircleGeometry(6.6, 26), mat("#ded3c0"));
  shore.rotation.x = -Math.PI / 2;
  shore.position.set(lakeX, 0.015, lakeZ);
  shore.receiveShadow = true;
  const lakeWater = new THREE.Mesh(new THREE.CircleGeometry(5.5, 28), mat("#a9d8ed", { rough: 0.25, opacity: 0.95 }));
  lakeWater.rotation.x = -Math.PI / 2;
  lakeWater.position.set(lakeX, 0.04, lakeZ);
  lakeWater.userData.water = true;
  world.add(shore, lakeWater);
  obstacle(lakeX, lakeZ, 5.1);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    addCyl(world, 0.03, 0.035, 0.8 + (i % 3) * 0.2, "#7fae5c", lakeX + Math.cos(a) * 5.2, 0.45, lakeZ + Math.sin(a) * 5.2, 4);
    addCyl(world, 0.05, 0.05, 0.2, "#a9784f", lakeX + Math.cos(a) * 5.2, 0.9, lakeZ + Math.sin(a) * 5.2, 5);
  }
  for (let i = 0; i < 4; i++) {
    const pad = new THREE.Mesh(new THREE.CircleGeometry(0.42, 10), mat("#7fae5c"));
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(lakeX - 2 + i * 1.3, 0.06, lakeZ - 1.6 + (i % 2) * 1.1);
    world.add(pad);
  }
  const lakeSign = makeSignBoard(["Lily Lake", "IN PROGRESS"], 3.4, 1.3);
  lakeSign.position.set(lakeX + 5.6, 0, lakeZ + 4.6);
  lakeSign.rotation.y = -2.3;
  world.add(lakeSign);

  // Meadow Kitchen — a restaurant, being fitted out
  const resto = new THREE.Group();
  addBox(resto, 8, 3.2, 6, "#fff3e0", 0, 1.6, 0, { shadow: true });
  addBox(resto, 8.4, 0.3, 6.4, "#e8909d", 0, 3.4, 0, { shadow: true });
  addBox(resto, 8.2, 0.18, 1.8, "#f3b5b8", 0, 2.9, 3.6, { shadow: true });
  addBox(resto, 1.3, 2.1, 0.12, "#8a6a48", 0, 1.05, 3.04);
  for (const sx of [-2.7, 2.7]) addBox(resto, 1.9, 1.2, 0.12, "#bfe6f2", sx, 1.9, 3.04, { emissive: "#dff2f8", ei: 0.3 });
  addBox(resto, 0.42, 1.5, 0.42, "#d9b3a0", 3.2, 4.3, -1.8, { shadow: true });
  for (const [tx, tz] of [[-3.4, 5.2], [0, 5.4], [3.4, 5.2]]) {
    addCyl(resto, 0.46, 0.46, 0.08, "#e7d3b3", tx, 0.75, tz, 12);
    addCyl(resto, 0.08, 0.1, 0.7, "#8a6a48", tx, 0.38, tz, 6);
    for (const sx of [-0.7, 0.7]) addBox(resto, 0.34, 0.34, 0.34, "#c99b6a", tx + sx, 0.2, tz);
    addSphere(resto, 0.09, "#f3b5b8", tx, 0.86, tz, 6);
  }
  resto.position.set(26, 0, -8);
  resto.rotation.y = -Math.PI / 2;
  world.add(resto);
  obstacle(26, -8, 5.4);
  const restoSign = makeSignBoard(["Meadow Kitchen", "IN PROGRESS"], 3.8, 1.5);
  restoSign.position.set(24.4, 0, -3.2);
  restoSign.rotation.y = 0.1;
  world.add(restoSign);

  // Meadow Mall — a shopping centre with a glass front
  const mall = new THREE.Group();
  addBox(mall, 10, 4.2, 7, "#dff0f7", 0, 2.1, 0, { shadow: true });
  addBox(mall, 10.4, 0.4, 7.4, "#a9c6ed", 0, 4.35, 0, { shadow: true });
  for (let i = 0; i < 5; i++) addBox(mall, 1.6, 2.6, 0.12, "#cfeaf8", -3.6 + i * 1.8, 1.6, 3.55, { emissive: "#e6f6ff", ei: 0.35 });
  addBox(mall, 1.8, 2.5, 0.16, "#8a6a48", 0, 1.25, 3.62);
  addBox(mall, 2.6, 0.2, 1.4, "#f3b5b8", 0, 2.9, 4.1, { shadow: true });
  mall.position.set(-27, 0, -14);
  mall.rotation.y = 0.9;
  world.add(mall);
  obstacle(-27, -14, 6.4);
  const mallSign = makeSignBoard(["Meadow Mall", "IN PROGRESS"], 4.2, 1.6);
  mallSign.position.set(-23.4, 0, -10.2);
  mallSign.rotation.y = 0.9;
  world.add(mallSign);

  // two more cottages, promised but not finished
  for (const [x, z, rot, roof] of [[-26, 8, 0.7, "#a9c6ed"], [10, -27, -0.5, "#f3b5b8"]]) {
    const c = cottage({ w: 4.4, d: 3.8, h: 2.6, wall: "#fff6e6", roof, fence: true });
    c.position.set(x, 0, z);
    c.rotation.y = rot;
    world.add(c);
    obstacle(x, z, 3.6);
    const sign = makeSignBoard(["Coming soon", "IN PROGRESS"], 2.5, 1.15);
    sign.position.set(x + 3.4, 0, z + 2.8);
    sign.rotation.y = rot - 0.7;
    world.add(sign);
  }
}

function blockedClient(x, z) {
  if (Math.hypot(x, z) < 8) return true;
  if (Math.hypot(x, z - 24) < 8.4) return true;
  if (Math.hypot(x + 14, z + 6) < 7) return true;
  if (Math.abs(x - 17) < 6.5 && Math.abs(z - 8) < 5) return true;
  return false;
}

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tagPickable(obj, kind, id) {
  obj.traverse((o) => {
    if (o.isMesh) {
      o.userData.pick = { kind, id };
      PICKABLES.push(o);
    }
  });
  return obj;
}

/* ── 6. characters ───────────────────────────────────────────────────────── */
const SKINS = { s1: "#f6ddc4", s2: "#eac6a4", s3: "#cf9c74", s4: "#a9704c", s5: "#7d5238", s6: "#5d3a26" };
const HAIRS = { brown: "#6b4a32", black: "#2f2a28", blonde: "#e8cf94", ginger: "#c4703a", silver: "#c9c6c0", pink: "#e8a7b8" };
const OUTFITS = { apron: "#a9d9a1", dungarees: "#a9c6ed", dress: "#f3b5b8", jumper: "#ead7b8", shirt: "#f7d875", overalls: "#c9b6d8" };

function makeHuman(look) {
  const g = new THREE.Group();
  const skin = SKINS[look.skin] || SKINS.s2;
  const hairColor = HAIRS[look.hairColor] || HAIRS.brown;
  const outfit = OUTFITS[look.outfit] || OUTFITS.apron;
  const gender = look.gender || "nonbinary";

  const body = new THREE.Group();
  g.add(body);

  // Legs hang from hip pivots, so a step swings from the hip and the leg itself
  // stays straight and forward-facing — no spinning cylinders.
  const legs = [];
  for (const sx of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(sx * 0.145, 0.6, 0);
    const seg = addCyl(hip, 0.095, 0.11, 0.52, "#6b5b4a", 0, -0.26, 0, 8);
    seg.castShadow = true;
    const shoe = addSphere(hip, 0.14, look.shoes === "sneakers" ? "#f6f2e8" : look.shoes === "clogs" ? "#c99b6a" : "#7d5a3f", 0, -0.55, 0.06, 10);
    shoe.scale.set(1, 0.7, 1.28);
    g.add(hip);
    legs.push(hip);
  }

  // Shoulders and waist give the silhouette its shape; the clothes and the hair
  // stay available to everyone whatever gender is chosen.
  const shoulder = gender === "man" ? 0.31 : gender === "woman" ? 0.255 : 0.28;
  const waist = gender === "man" ? 0.26 : gender === "woman" ? 0.225 : 0.245;
  const hipW = gender === "woman" ? 0.3 : gender === "man" ? 0.26 : 0.28;

  if (look.outfit === "dress") {
    addCone(body, hipW + 0.12, 0.86, outfit, 0, 0.72, 0, 12);
    addCyl(body, shoulder * 0.82, waist, 0.38, outfit, 0, 1.02, 0, 10);
  } else {
    addCyl(body, shoulder * 0.86, waist, 0.64, outfit, 0, 0.86, 0, 10);
    addBox(body, shoulder * 1.5, 0.34, 0.3, outfit, 0, 0.84, 0.02);
    if (look.outfit === "dungarees" || look.outfit === "overalls") {
      addBox(body, 0.24, 0.3, 0.06, "#a9c6ed", 0, 1.04, 0.16);
      addBox(body, 0.06, 0.34, 0.05, "#a9c6ed", -0.14, 1.08, 0.16);
      addBox(body, 0.06, 0.34, 0.05, "#a9c6ed", 0.14, 1.08, 0.16);
    }
    if (look.outfit === "apron") addBox(body, 0.34, 0.5, 0.05, "#e7eef5", 0, 0.84, 0.19);
  }

  // Arms hang from shoulder pivots, the same idea as the hips.
  const arms = [];
  for (const sx of [-1, 1]) {
    const shoulderPivot = new THREE.Group();
    shoulderPivot.position.set(sx * shoulder * 0.98, 1.06, 0);
    const arm = addCyl(shoulderPivot, 0.07, 0.082, 0.46, skin, 0, -0.23, 0, 8);
    arm.castShadow = true;
    addSphere(shoulderPivot, 0.085, skin, 0, -0.46, 0, 8);
    body.add(shoulderPivot);
    arms.push(shoulderPivot);
  }

  // a little watering can, held in the right hand only while watering
  const can = new THREE.Group();
  addCyl(can, 0.12, 0.14, 0.24, "#a9d8ed", 0, 0, 0, 10);
  addCyl(can, 0.032, 0.06, 0.3, "#a9d8ed", 0.18, 0.05, 0, 6).rotation.z = -0.9;
  addTorus(can, 0.065, 0.014, "#7f9fdd", -0.02, 0.14, 0);
  can.position.set(0, -0.52, 0.18);
  can.rotation.x = 0.5;
  can.visible = false;
  arms[1].add(can);

  // head
  addSphere(body, 0.27, skin, 0, 1.38, 0, 18);
  for (const sx of [-1, 1]) {
    addSphere(body, 0.035, "#3a3230", sx * 0.1, 1.41, 0.24, 8);
    addSphere(body, 0.045, "#f3b5b8", sx * 0.16, 1.33, 0.2, 6, { opacity: 0.85 });
  }
  addSphere(body, 0.03, "#c98a8a", 0, 1.32, 0.26, 6);

  // hair
  const hair = look.hair || "bob";
  if (hair === "bob") {
    addSphere(body, 0.3, hairColor, 0, 1.42, -0.02, 16).scale.set(1, 0.92, 1.02);
    addBox(body, 0.5, 0.24, 0.3, hairColor, 0, 1.28, -0.08);
  } else if (hair === "buns") {
    addSphere(body, 0.28, hairColor, 0, 1.46, -0.03, 16).scale.set(1, 0.8, 1);
    for (const sx of [-1, 1]) addSphere(body, 0.13, hairColor, sx * 0.27, 1.64, -0.05, 10);
  } else if (hair === "short") {
    addSphere(body, 0.29, hairColor, 0, 1.44, -0.03, 16).scale.set(1, 0.72, 1);
  } else if (hair === "long") {
    addSphere(body, 0.3, hairColor, 0, 1.44, -0.03, 16).scale.set(1, 0.9, 1);
    for (const sx of [-1, 1]) addCyl(body, 0.09, 0.13, 0.62, hairColor, sx * 0.26, 1.14, -0.1, 8);
    addBox(body, 0.46, 0.4, 0.14, hairColor, 0, 1.18, -0.22);
  } else {
    addSphere(body, 0.31, hairColor, 0, 1.44, -0.02, 12).scale.set(1, 0.85, 1);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      addSphere(body, 0.12, hairColor, Math.cos(a) * 0.2, 1.54, Math.sin(a) * 0.16 - 0.03, 8);
    }
  }
  // hats
  if (look.hat === "straw_hat" || look.hat === "sun_hat") {
    const c = look.hat === "straw_hat" ? "#f2d79a" : "#f7d875";
    addCyl(body, 0.44, 0.44, 0.05, c, 0, 1.6, 0, 14);
    addCyl(body, 0.24, 0.27, 0.2, c, 0, 1.7, 0, 12);
    addTorus(body, 0.25, 0.03, "#f3b5b8", 0, 1.62, 0);
  } else if (look.hat === "beanie") {
    addSphere(body, 0.3, "#a9c6ed", 0, 1.5, -0.02, 14).scale.set(1, 0.7, 1);
    addCyl(body, 0.3, 0.3, 0.1, "#7f9fdd", 0, 1.42, 0, 14);
  }
  g.userData.anim = { legs, arms, body, can };
  return g;
}

const SPECIES_BUILD = {
  bear: { bodyR: 0.5, tall: 1.12, headR: 0.35, legH: 0.24, ear: "round", tail: "stub", prop: "rod" },
  rabbit: { bodyR: 0.33, tall: 1.24, headR: 0.29, legH: 0.3, ear: "long", tail: "fluff", prop: "can" },
  fox: { bodyR: 0.36, tall: 1.0, headR: 0.3, legH: 0.42, ear: "point", tail: "bushy", prop: "satchel" },
  cat: { bodyR: 0.32, tall: 1.06, headR: 0.29, legH: 0.32, ear: "tri", tail: "long", prop: "brush" },
  deer: { bodyR: 0.36, tall: 1.0, headR: 0.27, legH: 0.66, ear: "leaf", tail: "fluff", prop: "scarf" },
};

function makeVillager(spec) {
  const g = new THREE.Group();
  const fur = spec.fur;
  const accent = spec.accent;
  const species = spec.species;
  const b = SPECIES_BUILD[species] || SPECIES_BUILD.bear;
  const bodyY = b.legH + b.bodyR * 0.9;
  const headY = bodyY + b.bodyR * 0.95 + b.headR * 0.55;

  // legs first, so every species stands on the ground instead of hovering
  for (const sx of [-1, 1]) {
    addCyl(g, b.bodyR * 0.22, b.bodyR * 0.26, b.legH, fur, sx * b.bodyR * 0.5, b.legH / 2, 0, 7, { shadow: true });
    addSphere(g, b.bodyR * 0.3, species === "deer" ? "#6f5a46" : fur, sx * b.bodyR * 0.5, 0.05, 0.06, 8);
  }

  addSphere(g, b.bodyR, fur, 0, bodyY, 0, 16, { shadow: true }).scale.set(1, b.tall, 0.92);
  addSphere(g, b.bodyR * 0.62, accent, 0, bodyY - b.bodyR * 0.1, b.bodyR * 0.42, 12, { opacity: 0.95 }).scale.set(1, 1.05, 0.55);
  addSphere(g, b.headR, fur, 0, headY, 0, 18, { shadow: true });
  addSphere(g, b.headR * 0.58, accent, 0, headY - b.headR * 0.28, b.headR * 0.78, 12).scale.set(1, 0.78, 0.85);
  const mouth = addSphere(g, b.headR * 0.2, "#5a4a42", 0, headY - b.headR * 0.16, b.headR * 1.24, 8);
  const eyes = [];
  for (const sx of [-1, 1]) eyes.push(addSphere(g, b.headR * 0.13, "#3a3230", sx * b.headR * 0.4, headY + b.headR * 0.24, b.headR * 0.86, 8));

  // ears / antlers — the clearest "who is that" signal at a distance
  if (b.ear === "round") {
    for (const sx of [-1, 1]) addSphere(g, b.headR * 0.36, fur, sx * b.headR * 0.72, headY + b.headR * 0.78, -0.02, 10);
  } else if (b.ear === "long") {
    for (const sx of [-1, 1]) {
      const ear = addCyl(g, b.headR * 0.2, b.headR * 0.26, 0.62, fur, sx * b.headR * 0.34, headY + b.headR * 0.95, -0.02, 7, { shadow: true });
      ear.rotation.z = sx * 0.1;
      addSphere(g, b.headR * 0.16, "#f3b5b8", sx * b.headR * 0.34, headY + b.headR * 1.3, 0.03, 6);
    }
  } else if (b.ear === "point") {
    for (const sx of [-1, 1]) {
      const ear = addCone(g, b.headR * 0.42, b.headR * 1.05, fur, sx * b.headR * 0.6, headY + b.headR * 0.9, 0, 5, { shadow: true });
      ear.rotation.z = sx * 0.22;
    }
  } else if (b.ear === "tri") {
    for (const sx of [-1, 1]) {
      const ear = addCone(g, b.headR * 0.36, b.headR * 0.9, fur, sx * b.headR * 0.58, headY + b.headR * 0.82, 0, 5, { shadow: true });
      ear.rotation.z = sx * 0.3;
    }
  } else {
    // deer: sideways leaf ears plus antlers
    for (const sx of [-1, 1]) {
      const ear = addCone(g, b.headR * 0.3, b.headR * 0.7, fur, sx * b.headR * 0.95, headY + b.headR * 0.5, 0, 5);
      ear.rotation.z = sx * 1.15;
      addCyl(g, 0.025, 0.03, 0.3, "#a9977f", sx * b.headR * 0.45, headY + b.headR * 1.05, 0, 5).rotation.z = sx * 0.3;
      addCyl(g, 0.022, 0.022, 0.22, "#a9977f", sx * b.headR * 0.62, headY + b.headR * 1.3, 0, 5).rotation.z = sx * 0.85;
    }
  }

  // tails
  let tailMesh = null;
  if (b.tail === "bushy") {
    const tail = addCone(g, b.bodyR * 0.42, b.bodyR * 1.4, fur, 0, bodyY, -b.bodyR * 0.95, 7);
    tail.rotation.x = -1.05;
    tailMesh = tail;
    addSphere(g, b.bodyR * 0.28, accent, 0, bodyY + b.bodyR * 0.35, -b.bodyR * 1.5, 8);
  } else if (b.tail === "long") {
    const tail = addCyl(g, 0.04, 0.06, b.bodyR * 1.5, fur, 0, bodyY + b.bodyR * 0.2, -b.bodyR * 0.9, 6);
    tail.rotation.x = -0.7;
    tail.rotation.z = 0.2;
    tailMesh = tail;
  } else if (b.tail === "fluff") {
    tailMesh = addSphere(g, b.bodyR * 0.3, accent, 0, bodyY - b.bodyR * 0.1, -b.bodyR * 0.92, 8);
  } else {
    tailMesh = addSphere(g, b.bodyR * 0.2, accent, 0, bodyY, -b.bodyR * 0.9, 8);
  }

  // arms
  for (const sx of [-1, 1]) {
    const arm = addCyl(g, b.bodyR * 0.16, b.bodyR * 0.19, b.bodyR * 0.85, fur, sx * (b.bodyR * 0.92), bodyY + b.bodyR * 0.1, 0, 6);
    arm.rotation.z = sx * 0.32;
    addSphere(g, b.bodyR * 0.18, fur, sx * (b.bodyR * 1.15), bodyY - b.bodyR * 0.35, 0, 8);
  }

  // one small belonging each, so they read as five different people
  if (b.prop === "rod") {
    const rod = addCyl(g, 0.02, 0.03, 1.5, "#8a6a48", b.bodyR * 1.2, bodyY + 0.35, 0.1, 5);
    rod.rotation.z = -0.5;
    addCyl(g, 0.005, 0.005, 0.5, "#f6ecd8", b.bodyR * 1.55, bodyY + 0.0, 0.28, 4);
    addSphere(g, 0.05, "#f3b5b8", b.bodyR * 1.61, bodyY - 0.25, 0.3, 6);
  } else if (b.prop === "can") {
    addCyl(g, 0.14, 0.16, 0.26, "#a9d8ed", -b.bodyR * 1.25, bodyY - b.bodyR * 0.3, 0.06, 10);
    addCyl(g, 0.03, 0.05, 0.3, "#a9d8ed", -b.bodyR * 1.5, bodyY - b.bodyR * 0.2, 0.2, 6).rotation.z = 0.8;
    addTorus(g, 0.12, 0.02, "#7f9fdd", -b.bodyR * 1.25, bodyY - b.bodyR * 0.16, 0.06);
  } else if (b.prop === "satchel") {
    addBox(g, 0.3, 0.26, 0.16, "#c99b6a", b.bodyR * 0.55, bodyY - b.bodyR * 0.2, b.bodyR * 0.75, { shadow: true });
    addBox(g, 0.04, 0.6, 0.04, "#8a6a48", b.bodyR * 0.1, bodyY + b.bodyR * 0.3, b.bodyR * 0.72);
  } else if (b.prop === "brush") {
    addCyl(g, 0.02, 0.02, 0.34, "#c99b6a", -b.bodyR * 1.2, bodyY + 0.1, 0.16, 5).rotation.z = 0.6;
    addSphere(g, 0.06, "#e8686b", -b.bodyR * 1.35, bodyY + 0.26, 0.2, 6);
    addCyl(g, 0.19, 0.22, 0.06, spec.accent, 0, headY + b.headR * 0.55, -0.02, 12);
    addSphere(g, b.headR * 0.1, "#e8686b", 0.02, headY + b.headR * 0.68, 0, 6);
  } else {
    addTorus(g, b.bodyR * 0.55, 0.07, "#f3b5b8", 0, bodyY + b.bodyR * 0.62, 0);
    addBox(g, 0.18, 0.34, 0.1, spec.accent, -b.bodyR * 0.9, bodyY + b.bodyR * 0.1, -0.1, { shadow: true });
  }

  g.userData.baseY = 0;
  g.userData.headY = (headY + b.headR * 1.1) * 1.28;
  g.userData.face = { head: null, eyes, mouth };
  g.userData.tail = tailMesh;
  g.userData.spec = spec;
  g.scale.setScalar(1.28);
  return g;
}

function makeDucks() {
  const g = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const d = new THREE.Group();
    addSphere(d, 0.16, "#fff6e2", 0, 0.16, 0, 10).scale.set(1.3, 0.9, 1);
    addSphere(d, 0.1, "#fff6e2", 0.17, 0.3, 0, 8);
    addCone(d, 0.05, 0.1, "#ef9a4a", 0.28, 0.29, 0, 5).rotation.z = -Math.PI / 2;
    d.position.set(-1.5 + i * 0.8, 0.04, i * 0.1);
    g.add(d);
  }
  g.position.set(1.5, 0, 23);
  return g;
}

/* ── critters ────────────────────────────────────────────────────────────── */
let fireflies = null;
let butterflies = null;
function buildCritters() {
  const fireGeo = new THREE.BufferGeometry();
  const positions = new Float32Array(90 * 3);
  const rnd = seeded(55);
  for (let i = 0; i < 90; i++) {
    positions[i * 3] = (rnd() - 0.5) * 54;
    positions[i * 3 + 1] = 0.5 + rnd() * 2.4;
    positions[i * 3 + 2] = (rnd() - 0.5) * 54;
  }
  fireGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const fireMat = new THREE.PointsMaterial({ color: "#ffe9a1", size: 0.22, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  fireflies = new THREE.Points(fireGeo, fireMat);
  world.add(fireflies);

  const bflyGeo = new THREE.PlaneGeometry(0.26, 0.18);
  const bflyMat = new THREE.MeshBasicMaterial({ color: "#8ec5f0", side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
  butterflies = new THREE.InstancedMesh(bflyGeo, bflyMat, 14);
  butterflies.frustumCulled = false;
  world.add(butterflies);
}

/* ── 7. sync from view ───────────────────────────────────────────────────── */
let last = { nodes: "", plots: "", placed: "", villagers: "", theme: "", look: "" };
let view = null;

function syncWorld(v) {
  if (!built) return;

  // nodes
  const nodeKey = v.nodes.map((n) => n.id + n.item).join("|");
  if (nodeKey !== last.nodes) {
    last.nodes = nodeKey;
    for (const [, m] of nodeMeshes) worldBits.nodeRoot.remove(m.mesh);
    nodeMeshes.clear();
    for (const n of v.nodes) {
      const def = v.catalog.items[n.item] || { shape: "treasure", c1: "#f7d875", c2: "#ead7b8" };
      const mesh = nodeShape(def);
      // nudge a find out of a trunk or a wall; if it is buried deep in a
      // building from an older save, leave it out of sight until it respawns
      const spot = pushOut(n.x, n.z, 0.45);
      const moved = Math.hypot(spot.x - n.x, spot.z - n.z);
      if (moved > 1.4) continue;
      mesh.position.set(spot.x, 0.4, spot.z);
      mesh.userData.node = n.id;
      mesh.traverse((o) => { if (o.isMesh) { o.userData.pick = { kind: "node", id: n.id }; PICKABLES.push(o); } });
      worldBits.nodeRoot.add(mesh);
      nodeMeshes.set(n.id, { mesh, def });
    }
    PICKABLES.length = 0;
    refreshPickables();
  }

  // plots
  const nowAbs = (v.clock.day - 1) * 1440 + v.clock.min;
  const plotKey = v.plots.map((p) => (p.seed || "-") + Math.round(p.growth) + (p.wateredUntil > nowAbs ? "w" : "")).join("|");
  if (plotKey !== last.plots) {
    last.plots = plotKey;
    for (const child of [...worldBits.plotRoot.children]) {
      if (child.userData.plant) {
        worldBits.plotRoot.remove(child);
      }
    }
    for (const p of v.plots) {
      const wet = p.wateredUntil > nowAbs;
      if (wet) {
        const damp = new THREE.Mesh(new THREE.CircleGeometry(0.92, 16), mat("#4b3324", { opacity: 0.6 }));
        damp.rotation.x = -Math.PI / 2;
        damp.position.set(p.x, 0.155, p.z);
        damp.userData.plant = true;
        worldBits.plotRoot.add(damp);
        const sheen = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.62, 16), mat("#8fb6c9", { opacity: 0.35 }));
        sheen.rotation.x = -Math.PI / 2;
        sheen.position.set(p.x, 0.16, p.z);
        sheen.userData.plant = true;
        worldBits.plotRoot.add(sheen);
      }
      if (!p.seed) continue;
      const plant = makePlant(v.catalog.items[p.seed], p.growth);
      plant.position.set(p.x, 0.14, p.z);
      plant.userData.plant = true;
      plant.userData.plot = p.id;
      plant.traverse((o) => { if (o.isMesh) o.userData.pick = { kind: "plot", id: p.id }; });
      worldBits.plotRoot.add(plant);
    }
    refreshPickables();
  }

  // villagers
  const vKey = v.catalog.villagers.map((x) => x.id).join("|");
  if (vKey !== last.villagers) {
    last.villagers = vKey;
    for (const [, rec] of villagerViews) worldBits.villagerRoot.remove(rec.mesh);
    villagerViews.clear();
    for (const spec of v.catalog.villagers) {
      const mesh = makeVillager(spec);
      mesh.position.set(spec.home.x, 0, spec.home.z + 2.4);
      mesh.userData.pick = { kind: "villager", id: spec.id };
      mesh.traverse((o) => { if (o.isMesh) o.userData.pick = { kind: "villager", id: spec.id }; });
      worldBits.villagerRoot.add(mesh);
      villagerViews.set(spec.id, { mesh, spec, phase: Math.random() * 6.28 });
    }
    refreshPickables();
  }

  // interior
  if (v.placed.map((p) => p.uid + p.item).join("|") !== last.placed || v.wall !== last.theme || v.floor !== last.theme) {
    last.placed = v.placed.map((p) => p.uid + p.item).join("|");
    last.theme = v.wall + v.floor;
    rebuildInterior(v);
    rebuildGarden(v);
  }

  // player look
  const lookKey = JSON.stringify(v.look);
  if (lookKey !== last.look) {
    last.look = lookKey;
    if (worldBits.player) world.remove(worldBits.player);
    worldBits.player = makeHuman(v.look);
    worldBits.player.position.copy(self.pos);
    world.add(worldBits.player);
  }
}

function refreshPickables() {
  PICKABLES.length = 0;
  world.traverse((o) => { if (o.isMesh && o.userData.pick) PICKABLES.push(o); });
}

function nodeShape(def) {
  const g = new THREE.Group();
  const c1 = def.c1 || "#f7d875";
  const c2 = def.c2 || "#ead7b8";
  let mesh;
  switch (def.shape) {
    case "flower": {
      mesh = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), mat(c1, { emissive: c1, ei: 0.18 }));
      mesh.scale.set(1, 0.65, 1);
      addCyl(g, 0.025, 0.03, 0.28, "#7fae5c", 0, -0.16, 0, 5);
      break;
    }
    case "shroom": {
      mesh = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.2, 8), mat(c1, { emissive: c1, ei: 0.12 }));
      mesh.position.y = 0.08;
      addCyl(g, 0.06, 0.07, 0.18, c2, 0, -0.1, 0, 6);
      break;
    }
    case "shell": {
      mesh = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 6), mat(c1, { emissive: c1, ei: 0.15 }));
      mesh.scale.set(1.1, 0.45, 1);
      break;
    }
    case "fossil": {
      mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16, 0), mat(c1));
      break;
    }
    case "bug": {
      mesh = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), mat(c1, { emissive: c1, ei: 0.4 }));
      mesh.scale.set(1.4, 1, 0.7);
      break;
    }
    case "fish": {
      mesh = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), mat(c1, { emissive: c1, ei: 0.2 }));
      mesh.scale.set(1.6, 0.8, 0.8);
      break;
    }
    case "crop": {
      mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 0), mat(c1));
      addCone(g, 0.09, 0.16, c2, 0, 0.2, 0, 5);
      break;
    }
    default: {
      mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.17, 0), mat(c1, { emissive: c1, ei: 0.35 }));
    }
  }
  mesh.castShadow = true;
  g.add(mesh);
  g.userData.spin = true;
  return g;
}

function makePlant(seedDef, growth) {
  const g = new THREE.Group();
  const cropColor = seedDef.c1 || "#ef9a4a";
  const stage = growth / 100;
  const ripe = growth >= 100;
  // four readable stages: sprout, bush, tall, ripe
  const h = growth < 25 ? 0.18 : growth < 55 ? 0.42 : growth < 100 ? 0.7 : 0.88;

  addSphere(g, 0.17, "#8a6a48", 0, 0.02, 0, 7).scale.set(1, 0.45, 1);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const shootH = h * (0.85 + 0.15 * i);
    const shoot = addCone(g, 0.06 + stage * 0.05, shootH, i === 0 ? "#6fa86a" : "#8fbf6a", Math.cos(a) * 0.11, 0.09 + shootH / 2, Math.sin(a) * 0.11, 5);
    shoot.rotation.z = Math.cos(a) * 0.3;
    shoot.rotation.x = Math.sin(a) * 0.3;
    shoot.castShadow = true;
  }
  if (growth >= 40) addSphere(g, 0.1, "#a9d9a1", 0.06, 0.18 + h * 0.7, 0.05, 6);
  if (growth >= 55) addSphere(g, 0.11, ripe ? cropColor : "#cfe6c4", 0, 0.2 + h * 0.8, 0, 8);
  if (ripe) {
    addSphere(g, 0.13, cropColor, 0.13, 0.24 + h * 0.8, 0.07, 8).scale.set(1, 0.9, 1);
    addSphere(g, 0.11, cropColor, -0.12, 0.2 + h * 0.8, -0.06, 8);
    addSphere(g, 0.07, "#fff8e7", 0.02, 0.36 + h * 0.8, 0.02, 6, { emissive: "#fff8e7", ei: 0.2 });
  }
  g.userData.growth = growth;
  return g;
}

/* ── 8. interior ─────────────────────────────────────────────────────────── */
const INTERIOR = { x: 0, z: 130 };
let interiorReady = false;
function rebuildInterior(v) {
  interior.clear();
  const wallC = (v.catalog.walls.find((w) => w.id === v.wall) || {}).c || "#ead7b8";
  const floorC = (v.catalog.floors.find((f) => f.id === v.floor) || {}).c || "#d9b98c";
  const IX = INTERIOR.x, IZ = INTERIOR.z;

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 8.4), mat(floorC));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(IX, 0.01, IZ);
  floor.receiveShadow = true;
  interior.add(floor);
  for (let i = 0; i < 11; i++) {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 0.02), mat("#000000", { opacity: 0.05 }));
    line.rotation.x = -Math.PI / 2;
    line.position.set(IX, 0.02, IZ - 4 + i * 0.8);
    interior.add(line);
  }
  const backWall = addBox(interior, 8.4, 3.2, 0.2, wallC, IX, 1.6, IZ - 4.2, { shadow: true });
  backWall.receiveShadow = true;
  addBox(interior, 0.2, 3.2, 8.4, wallC, IX - 4.2, 1.6, IZ, { shadow: true });
  addBox(interior, 8.5, 0.16, 0.24, "#f3ead9", IX, 0.08, IZ - 4.16);
  addBox(interior, 0.24, 0.16, 8.5, "#f3ead9", IX - 4.16, 0.08, IZ);
  addBox(interior, 8.5, 0.12, 0.18, "#fff6e2", IX, 3.12, IZ - 4.1);
  addBox(interior, 0.18, 0.12, 8.5, "#fff6e2", IX - 4.1, 3.12, IZ);
  // window with sky
  addBox(interior, 2.2, 1.4, 0.1, "#bfe6f2", IX + 1.4, 2.0, IZ - 4.08, { emissive: "#dff2f8", ei: 0.4 });
  addBox(interior, 2.4, 0.12, 0.16, "#fff8e7", IX + 1.4, 2.74, IZ - 4.05);
  addBox(interior, 2.4, 0.12, 0.16, "#fff8e7", IX + 1.4, 1.28, IZ - 4.05);
  addBox(interior, 0.12, 1.5, 0.16, "#fff8e7", IX + 1.4, 2.0, IZ - 4.05);
  // rug if placed else bare
  for (const piece of v.placed) {
    const def = v.catalog.items[piece.item];
    if (!def) continue;
    const obj = makeFurniture(def);
    if (piece.area === "garden") continue;
    obj.position.set(IX + piece.x * 0.9, 0.02, IZ + piece.z * 0.9);
    obj.rotation.y = (piece.rot || 0) * (Math.PI / 2);
    obj.traverse((o) => { if (o.isMesh) o.userData.piece = piece.uid; });
    interior.add(obj);
  }
  interior.visible = mode === "home";
  interiorReady = true;
}

function rebuildGarden(v) {
  if (!worldBits.gardenRoot) return;
  worldBits.gardenRoot.clear();
  for (const piece of v.placed) {
    if (piece.area !== "garden") continue;
    const def = v.catalog.items[piece.item];
    if (!def) continue;
    const obj = makeFurniture(def);
    obj.position.set(piece.x, 0.02, piece.z);
    obj.rotation.y = (piece.rot || 0) * (Math.PI / 2);
    worldBits.gardenRoot.add(obj);
  }
}

function makeFurniture(def) {
  const g = new THREE.Group();
  const c1 = def.c1, c2 = def.c2;
  switch (def.shape) {
    case "chair":
      addBox(g, 0.6, 0.08, 0.6, c1, 0, 0.45, 0, { shadow: true });
      addBox(g, 0.6, 0.6, 0.08, c1, 0, 0.75, -0.26);
      for (const sx of [-0.24, 0.24]) for (const sz of [-0.24, 0.24]) addCyl(g, 0.04, 0.04, 0.45, c2, sx, 0.22, sz, 5);
      break;
    case "rug": {
      const m = addCyl(g, 1.0, 1.0, 0.04, c1, 0, 0.02, 0, 20);
      addTorus(g, 0.9, 0.04, c2, 0, 0.03, 0);
      break;
    }
    case "sofa":
      addBox(g, 1.7, 0.42, 0.8, c1, 0, 0.28, 0, { shadow: true });
      addBox(g, 1.7, 0.55, 0.2, c1, 0, 0.62, -0.3);
      for (const sx of [-0.83, 0.83]) addBox(g, 0.16, 0.5, 0.8, c1, sx, 0.42, 0);
      addBox(g, 0.7, 0.14, 0.6, c2, -0.4, 0.52, 0.02);
      addBox(g, 0.6, 0.14, 0.55, c2, 0.45, 0.52, 0.02);
      break;
    case "plant":
      addCyl(g, 0.22, 0.16, 0.34, c2, 0, 0.17, 0, 8);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        addSphere(g, 0.18, c1, Math.cos(a) * 0.14, 0.5 + (i % 2) * 0.12, Math.sin(a) * 0.14, 6);
      }
      break;
    case "lamp":
      addCyl(g, 0.05, 0.08, 1.5, c2, 0, 0.75, 0, 6);
      addCyl(g, 0.26, 0.16, 0.34, c1, 0, 1.62, 0, 10, { emissive: "#ffe6a8", ei: 0.8 });
      break;
    case "shelf":
      addBox(g, 1.1, 1.6, 0.34, c1, 0, 0.85, -3.8, { shadow: true });
      for (let i = 0; i < 3; i++) {
        addBox(g, 1.0, 0.06, 0.3, c2, 0, 0.5 + i * 0.45, -3.68);
        for (let b = 0; b < 4; b++) addBox(g, 0.08, 0.24, 0.2, ["#f3b5b8", "#a9d8ed", "#f7d875", "#a9d9a1"][b], -0.36 + b * 0.22, 0.64 + i * 0.45, -3.66);
      }
      break;
    case "table":
      addCyl(g, 0.55, 0.55, 0.07, c1, 0, 0.6, 0, 14, { shadow: true });
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        addCyl(g, 0.05, 0.05, 0.6, c2, Math.cos(a) * 0.34, 0.3, Math.sin(a) * 0.34, 5);
      }
      addCyl(g, 0.1, 0.1, 0.16, "#fff8e7", 0.16, 0.7, 0, 8);
      break;
    case "art":
      addBox(g, 0.9, 0.7, 0.06, "#f6ecd8", 0, 2.2, -4.05);
      addBox(g, 0.78, 0.58, 0.04, c1, 0.02, 2.22, -4.0);
      addSphere(g, 0.12, c2, -0.1, 2.2, -3.98, 6);
      break;
    case "lantern":
      addBox(g, 0.4, 0.5, 0.4, c1, 0, 0.25, 0, { shadow: true });
      addCone(g, 0.3, 0.25, "#b8b2a4", 0, 0.62, 0, 6);
      addSphere(g, 0.14, c2, 0, 0.48, 0, 8, { emissive: c2, ei: 0.9 });
      break;
    case "planter":
      addBox(g, 0.9, 0.4, 0.5, c1, 0, 0.2, 0, { shadow: true });
      for (let i = 0; i < 5; i++) addSphere(g, 0.1, c2, -0.32 + i * 0.16, 0.48, 0, 6);
      break;
    default:
      addBox(g, 0.6, 0.6, 0.6, c1, 0, 0.3, 0, { shadow: true });
  }
  return g;
}

/* ── 9. state application ────────────────────────────────────────────────── */
const self = { pos: new THREE.Vector3(0, 0, 8), target: null, facing: Math.PI, walking: false };
let snapOnce = false;
let mode = "world";
let pending = null;
let placing = null;
let ghost = null;
const seenMoments = new Set();
let lastToast = 0;

function applyState(msg) {
  const first = !view;
  view = msg.view;
  if (!view) return;
  if (first) {
    self.pos.set(view.pos.x, 0, view.pos.z);
    camTarget.set(self.pos.x, 0.8, self.pos.z);
    camFocus.copy(camTarget);
  } else if (snapOnce && (Math.abs(view.pos.x - self.pos.x) > 2.5 || Math.abs(view.pos.z - self.pos.z) > 2.5)) {
    // The only thing that moves the villager for us is a deliberate jump
    // (map travel). Everything else is local walking, so leave it alone.
    self.pos.set(view.pos.x, 0, view.pos.z);
    self.target = null;
    snapOnce = false;
  }
  if (!built) buildWorld(view);
  else syncWorld(view);

  if (!view.ready) showCreator();
  else hideCreator();

  syncHud();
  maybeToast();
  // A panel only redraws when what it shows has actually changed — otherwise a
  // one-second tick would replace the buttons under the player's finger.
  const sig = sheetSignature(view);
  if (sheetOpen && sheetKind !== "settings" && sig !== sheetSig) {
    sheetSig = sig;
    refreshSheet();
  }
  if (!deepLinked && view.ready) {
    deepLinked = true;
    const q = new URLSearchParams(location.search);
    if (q.get("panel")) openPanel(q.get("panel"));
    if (q.get("inside") === "1") enterHome();
  }
}
let deepLinked = false;

function syncHud() {
  if (!view || !view.ready) {
    $("#hud").style.opacity = "0.35";
  } else {
    $("#hud").style.opacity = "";
  }
  $("#dayLabel").textContent = "Day " + view.clock.day;
  $("#timeLabel").textContent = view.clock.label;
  const h = Math.floor(view.clock.min / 60);
  const phase = view.clock.phase;
  $("#clockDot").style.background = { dawn: "#f6c9a0", morning: "#f7d875", afternoon: "#f2d867", evening: "#ef9a6a", night: "#8ea3d6" }[phase] || "#f7d875";
  $("#coins").textContent = view.coins;
  document.title = view.ready ? `${view.name} · Sunshine Meadows` : "Sunshine Meadows";
}

function maybeToast() {
  if (!view || !view.ready) return;
  const un = view.moments.filter((m) => !seenMoments.has(m.id));
  if (!un.length) return;
  if (performance.now() - lastToast < 3500) return;
  const m = un[0];
  seenMoments.add(m.id);
  lastToast = performance.now();
  $("#toastBody").textContent = m.text;
  const hintEl = $("#hint");
  if (hintEl) hintEl.hidden = true;
  const t = $("#toast");
  t.hidden = false;
  requestAnimationFrame(() => t.classList.add("show"));
  setTimeout(() => { t.classList.remove("show"); setTimeout(() => { t.hidden = true; }, 400); }, 7000);
  act({ type: "seen", id: m.id });
  chime();
}

function flashHint(text, ms) {
  const h = $("#hint");
  h.textContent = text;
  h.hidden = false;
  clearTimeout(flashHint.t);
  flashHint.t = setTimeout(() => { h.hidden = true; }, ms || 5000);
}

function note(text) {
  if (!text) return;
  flashHint(text, 2600);
}

function showErr(text) {
  const e = $("#err");
  e.textContent = text;
  e.style.display = "block";
}

/* ── 10. the loop ────────────────────────────────────────────────────────── */
const keys = new Set();
let stickVec = { x: 0, z: 0 };
const clock = new THREE.Clock();
const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const pointer = new THREE.Vector2();
const clickMarker = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.42, 20), new THREE.MeshBasicMaterial({ color: "#fff8e7", transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
clickMarker.rotation.x = -Math.PI / 2;
clickMarker.visible = false;
world.add(clickMarker);

let nearest = null;
let time = 0;

function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, clock.getDelta());
  time += dt;

  if (view) {
    if (keys.has("KeyZ")) camAz += 1.7 * dt;
    if (keys.has("KeyC")) camAz -= 1.7 * dt;
    updateMovement(dt);
    updateGhost(dt);
    updateAction(dt);
    updateCamera(dt);
    updateAnimations(dt);
    updateReactionBubble();
    updateSky();
    if (actx && view) setMusic(view.clock.phase);
    updateNearest();
    updateLabels();
  }
  renderer.render(scene, camera);
}

const CAM_UP = new THREE.Vector3();
const CAM_RIGHT = new THREE.Vector3();

/** The ground directions matching the current camera angle. */
function camBasis() {
  CAM_UP.set(-Math.cos(camAz), 0, -Math.sin(camAz)).normalize();
  CAM_RIGHT.set(-CAM_UP.z, 0, CAM_UP.x);
  return { up: CAM_UP, right: CAM_RIGHT };
}

/** Input is read the way the player sees it: up is up-screen, right is right-screen. */
function inputDir() {
  let ix = 0, iz = 0;
  if (keys.has("KeyW") || keys.has("ArrowUp")) iz -= 1;
  if (keys.has("KeyS") || keys.has("ArrowDown")) iz += 1;
  if (keys.has("KeyA") || keys.has("ArrowLeft")) ix -= 1;
  if (keys.has("KeyD") || keys.has("ArrowRight")) ix += 1;
  ix += stickVec.x;
  iz += stickVec.z;
  let len = Math.hypot(ix, iz);
  if (len > 1) { ix /= len; iz /= len; len = 1; }
  if (len < 0.001) return { x: 0, z: 0, len: 0 };
  const basis = camBasis();
  const wx = ix * basis.right.x + -iz * basis.up.x;
  const wz = ix * basis.right.z + -iz * basis.up.z;
  const wl = Math.hypot(wx, wz) || 1;
  return { x: wx / wl, z: wz / wl, len };
}

const moveState = { vx: 0, vz: 0, phase: 0, facing: Math.PI };
let footAccum = 0;

function lerpAngle(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function updateMovement(dt) {
  const p = worldBits.player;
  if (mode === "home") {
    if (p) p.visible = false;
    moveState.vx = 0;
    moveState.vz = 0;
    return;
  }
  if (p) p.visible = true;

  const dir = inputDir();
  let wantX = 0, wantZ = 0, wantSpeed = 0;

  if (dir.len > 0.02) {
    self.target = null;
    pending = null;
    wantX = dir.x;
    wantZ = dir.z;
    wantSpeed = 5.4 * Math.min(1, dir.len);
  } else if (self.target) {
    const dx = self.target.x - self.pos.x;
    const dz = self.target.z - self.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.24) {
      self.target = null;
      clickMarker.visible = false;
      if (pending) {
        const q = pending;
        pending = null;
        if (dist2(self.pos.x, self.pos.z, q.x, q.z) < 4.4) interact(q.kind, q.id);
      }
    } else {
      wantX = dx / d;
      wantZ = dz / d;
      wantSpeed = 4.8;
    }
  }

  // Accelerate and slow down toward the wanted velocity, so starts and stops
  // ease instead of snapping.
  const ease = 1 - Math.exp(-11 * dt);
  moveState.vx += (wantX * wantSpeed - moveState.vx) * ease;
  moveState.vz += (wantZ * wantSpeed - moveState.vz) * ease;
  const spd = Math.hypot(moveState.vx, moveState.vz);

  if (spd > 0.06) {
    moveBy(moveState.vx * dt, moveState.vz * dt, dt);
    moveState.facing = lerpAngle(moveState.facing, Math.atan2(moveState.vx, moveState.vz), 1 - Math.exp(-16 * dt));
    moveState.phase += spd * dt * 2.6;
  } else {
    moveState.phase += dt * 1.3;
  }
  self.walking = spd > 0.3;
  self.facing = moveState.facing;

  // one soft footfall every stride
  if (spd > 0.8) {
    footAccum += spd * dt;
    if (footAccum > 0.85) {
      footAccum = 0;
      if (actx && !document.hidden) footstep();
    }
  } else {
    footAccum = 0;
  }

  if (!p) return;
  p.position.set(self.pos.x, 0, self.pos.z);
  p.rotation.y = moveState.facing;

  const rig = p.userData.anim;
  if (!rig) return;
  const gait = clamp(spd / 5.4, 0, 1);
  const swing = Math.sin(moveState.phase) * 0.55 * gait;
  if (rig.legs) {
    rig.legs[0].rotation.x = swing;
    rig.legs[1].rotation.x = -swing;
  }
  if (rig.arms) {
    rig.arms[0].rotation.x = -swing * 0.65;
    rig.arms[1].rotation.x = swing * 0.65;
  }
  if (rig.body) {
    rig.body.position.y = Math.abs(Math.sin(moveState.phase)) * 0.045 * gait + (1 - gait) * Math.sin(time * 1.6) * 0.006;
    rig.body.rotation.z = Math.sin(moveState.phase) * 0.018 * gait;
  }
}

/** The ghost piece drifts a little above the floor, with its shadow beneath. */
function updateGhost(dt) {
  if (!ghost) return;
  ghost.position.y = 0.07 + Math.sin(time * 2.6) * 0.03;
  if (ghostShadow) {
    ghostShadow.position.set(ghost.position.x, 0.025, ghost.position.z);
    const s = 1 + Math.sin(time * 2.6) * 0.06;
    ghostShadow.scale.set(s, s, 1);
  }
}

/* ── interaction animation: crouch, water, pick up, react ────────────────── */
let playerAction = { kind: null, t: 0, dur: 0, target: null };
let waterFx = null;
let pickFly = null;
let reaction = null;

function startAction(kind, dur, target) {
  playerAction = { kind, t: 0, dur, target: target || null };
}

/** Turn to face whatever you are about to use. */
function faceToward(x, z) {
  moveState.facing = Math.atan2(x - self.pos.x, z - self.pos.z);
  self.facing = moveState.facing;
}

let handCan = null;

/** A can held in front of the villager while watering — placed in world space so
 *  it always reads clearly, whatever the arm rig is doing. */
function ensureHandCan() {
  if (handCan) return handCan;
  const g = new THREE.Group();
  addCyl(g, 0.14, 0.16, 0.26, "#a9d8ed", 0, 0, 0, 10, { shadow: true });
  const spout = addCyl(g, 0.035, 0.06, 0.34, "#a9d8ed", 0.2, 0.02, 0, 6);
  spout.rotation.z = -1.15;
  addTorus(g, 0.07, 0.015, "#7f9fdd", 0, 0.16, 0);
  g.visible = false;
  world.add(g);
  handCan = g;
  return g;
}

function ensureWaterFx() {
  if (waterFx) return waterFx;
  const group = new THREE.Group();
  const drops = [];
  for (let i = 0; i < 22; i++) {
    drops.push(addSphere(group, 0.095, "#d8effb", 0, 0, 0, 6, { opacity: 0.95 }));
  }
  const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 1, 7, 1, true), mat("#cfeaf8", { opacity: 0.75 }));
  stream.visible = false;
  group.add(stream);
  const splash = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.3, 14), mat("#bfe6f5", { opacity: 0.6 }));
  splash.rotation.x = -Math.PI / 2;
  splash.visible = false;
  group.add(splash);
  group.visible = false;
  world.add(group);
  waterFx = { group, drops, stream, splash, target: new THREE.Vector3() };
  return waterFx;
}

function finishAction() {
  const p = worldBits.player;
  if (p && p.userData.anim) {
    const rig = p.userData.anim;
    rig.body.rotation.x = 0;
    rig.body.rotation.z = 0;
    if (rig.can) rig.can.visible = false;
    rig.arms.forEach((a) => { a.rotation.x = 0; a.rotation.z = 0; });
    rig.legs.forEach((leg) => { leg.rotation.x = 0; leg.scale.y = 1; });
  }
  if (waterFx) {
    waterFx.group.visible = false;
    waterFx.stream.visible = false;
    waterFx.splash.visible = false;
  }
  if (handCan) handCan.visible = false;
  playerAction = { kind: null, t: 0, dur: 0, target: null };
}

function updateAction(dt) {
  const p = worldBits.player;
  if (!p || !p.userData.anim) return;
  const rig = p.userData.anim;

  if (pickFly) {
    pickFly.t += dt;
    const k = clamp(pickFly.t / pickFly.dur, 0, 1);
    const to = new THREE.Vector3(self.pos.x, 1.1, self.pos.z);
    pickFly.mesh.position.lerpVectors(pickFly.from, to, k);
    pickFly.mesh.position.y += Math.sin(k * Math.PI) * 0.5;
    pickFly.mesh.rotation.y += dt * 8;
    pickFly.mesh.scale.setScalar(1 - k * 0.85);
    if (k >= 1) {
      world.remove(pickFly.mesh);
      pickFly = null;
    }
  }

  if (reaction) {
    reaction.t += dt;
    if (reaction.t >= reaction.dur) {
      reaction = null;
      const bubble = $("#reactBubble");
      if (bubble) {
        bubble.style.opacity = "0";
        bubble.style.transform = "scale(0.85)";
        setTimeout(() => { if (!reaction) bubble.hidden = true; }, 200);
      }
      document.querySelectorAll("#labels .world-label").forEach((el) => { el.style.opacity = ""; });
    }
  }

  if (!playerAction.kind) return;
  playerAction.t += dt;
  const k = clamp(playerAction.t / playerAction.dur, 0, 1);
  const bend = Math.sin(Math.PI * k);

  if (playerAction.kind === "water") {
    rig.body.position.y -= 0.12 * bend;
    rig.body.rotation.x = 0.18 * bend;
    rig.arms[1].rotation.x = -1.35 * bend;
    rig.arms[0].rotation.x = 0.3 * bend;
    if (rig.can) rig.can.visible = false;
    const can = ensureHandCan();
    const forward = new THREE.Vector3(Math.sin(moveState.facing), 0, Math.cos(moveState.facing));
    const right = new THREE.Vector3(forward.z, 0, -forward.x);
    can.visible = k < 0.96;
    can.position.set(
      self.pos.x + forward.x * 0.24 + right.x * 0.34,
      1.02 - 0.08 * bend,
      self.pos.z + forward.z * 0.24 + right.z * 0.34,
    );
    can.rotation.set(0.8, moveState.facing, -0.25);
    const fx = ensureWaterFx();
    fx.group.visible = k < 0.98;
    if (fx.group.visible) {
      const from = can.position.clone().add(new THREE.Vector3(forward.x * 0.16, 0.14, forward.z * 0.16));
      const to = playerAction.target || new THREE.Vector3(self.pos.x + forward.x, 0.16, self.pos.z + forward.z);
      fx.drops.forEach((d, i) => {
        const f = ((time * 1.9 + i * 0.045) % 0.5) / 0.5;
        d.position.set(
          from.x + (to.x - from.x) * f,
          from.y + (to.y - from.y) * f + Math.sin(f * Math.PI) * 0.1,
          from.z + (to.z - from.z) * f,
        );
        d.scale.setScalar(1 - f * 0.4);
      });
      // a visible stream from spout to soil
      const mid = from.clone().lerp(to, 0.55);
      fx.stream.position.copy(mid);
      fx.stream.scale.set(1, Math.max(0.2, from.distanceTo(to) * 0.95), 1);
      fx.stream.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), from.clone().sub(to).normalize());
      fx.stream.visible = true;
      const ripple = (time * 1.6) % 1;
      fx.splash.position.set(to.x, to.y + 0.02, to.z);
      fx.splash.scale.setScalar(0.6 + ripple * 1.6);
      fx.splash.visible = true;
    }
  } else if (playerAction.kind === "pick" || playerAction.kind === "plant") {
    // knees bend: the legs shorten and the body drops, arms reach down
    for (const leg of rig.legs) {
      leg.scale.y = 1 - 0.42 * bend;
      leg.rotation.x = -0.35 * bend;
    }
    rig.body.position.y -= 0.42 * bend;
    rig.body.rotation.x = 0.22 * bend;
    rig.arms[0].rotation.x = -0.35 * bend;
    rig.arms[1].rotation.x = -0.35 * bend;
  } else if (playerAction.kind === "gift") {
    rig.body.rotation.x = 0.12 * bend;
    rig.arms[0].rotation.x = -1.35 * bend;
    rig.arms[1].rotation.x = -1.35 * bend;
  }

  if (playerAction.t >= playerAction.dur) finishAction();
}

function startReaction(villagerId, kind) {
  const rec = villagerViews.get(villagerId);
  if (!rec) return;
  reaction = { id: villagerId, t: 0, dur: 1.9, kind };
  const bubble = $("#reactBubble");
  if (bubble) {
    $("#reactGlyph").textContent = kind === "gift" ? "♥" : "!";
    bubble.hidden = false;
    bubble.style.opacity = "0";
    bubble.style.transform = "scale(0.4)";
    requestAnimationFrame(() => {
      bubble.style.opacity = "1";
      bubble.style.transform = "scale(1)";
    });
  }
}

function updateReactionBubble() {
  const bubble = $("#reactBubble");
  if (!bubble) return;
  if (!reaction) return;
  const rec = villagerViews.get(reaction.id);
  if (!rec) { bubble.hidden = true; return; }
  const sp = screenPos(rec.mesh.position.x, (rec.mesh.userData.headY || 2) + 0.35, rec.mesh.position.z);
  bubble.style.left = sp.x + "px";
  bubble.style.top = sp.y + "px";
}

function moveBy(dx, dz, dt) {
  const nx = self.pos.x + dx;
  const nz = self.pos.z + dz;
  const B = 32;
  let x = clamp(nx, -B, B);
  let z = clamp(nz, -B, B);
  for (const o of OBSTACLES) {
    const d = Math.hypot(x - o.x, z - o.z);
    const min = o.r + 0.34;
    if (d < min && d > 0.0001) {
      x = o.x + ((x - o.x) / d) * min;
      z = o.z + ((z - o.z) / d) * min;
    }
  }
  self.pos.set(x, 0, z);
}

function dist2(ax, az, bx, bz) { return Math.hypot(ax - bx, az - bz); }

/** Slide a point out of any solid obstacle, so nobody stands inside a wall. */
function pushOut(x, z, pad) {
  for (const o of OBSTACLES) {
    const dx = x - o.x;
    const dz = z - o.z;
    const d = Math.hypot(dx, dz);
    const min = o.r + (pad || 0.4);
    if (d < min) {
      if (d < 0.001) {
        x = o.x + min;
        z = o.z;
      } else {
        x = o.x + (dx / d) * min;
        z = o.z + (dz / d) * min;
      }
    }
  }
  return { x: clamp(x, -32, 32), z: clamp(z, -32, 32) };
}

function updateCamera(dt) {
  const rec = reaction ? villagerViews.get(reaction.id) : null;
  const focus = mode === "home"
    ? new THREE.Vector3(INTERIOR.x, 1.0, INTERIOR.z)
    : rec
      ? new THREE.Vector3(rec.mesh.position.x, 1.1, rec.mesh.position.z)
      : new THREE.Vector3(self.pos.x, 0.7, self.pos.z);
  camTarget.lerp(focus, 1 - Math.exp(-6 * dt));

  // a gentle push-in while a neighbour reacts, then back to your own zoom
  const wanted = rec ? Math.max(8, Math.min(camHeight, 9.5)) : camHeight;
  if (Math.abs(wanted - viewHeight) > 0.02) {
    viewHeight += (wanted - viewHeight) * (1 - Math.exp(-7 * dt));
    setFrustum(viewHeight);
  }

  const dir = new THREE.Vector3(Math.cos(camAz) * Math.cos(CAM_PITCH), Math.sin(CAM_PITCH), Math.sin(camAz) * Math.cos(CAM_PITCH));
  camera.position.copy(camTarget).addScaledVector(dir, CAM_DIST);
  camera.lookAt(camTarget);
  camera.updateProjectionMatrix();
}

function updateAnimations(dt) {
  // node bob + spin
  for (const [id, rec] of nodeMeshes) {
    rec.mesh.position.y = 0.42 + Math.sin(time * 2 + id.length) * 0.07;
    rec.mesh.rotation.y = time * 0.8;
    const pulse = 1 + Math.sin(time * 2.4 + id.length) * 0.08;
    rec.mesh.scale.setScalar(pulse);
  }
  // plot plants sway
  for (const child of worldBits.plotRoot.children) {
    if (child.userData.plant) child.rotation.z = Math.sin(time * 1.4 + child.position.x) * 0.045;
  }
  // villagers wander + bob
  for (const [id, rec] of villagerViews) {
    const v = view.villagers[id];
    const home = rec.spec.home;
    // stand in front of your own door, never inside the house
    if (!rec.center) {
      const len = Math.hypot(home.x, home.z) || 1;
      rec.center = { x: home.x - (home.x / len) * 3.3, z: home.z - (home.z / len) * 3.3 };
    }
    const ph = rec.phase;
    const rawX = rec.center.x + Math.sin(time * 0.24 + ph) * 1.55;
    const rawZ = rec.center.z + Math.cos(time * 0.19 + ph * 1.7) * 1.45;
    const spot = pushOut(rawX, rawZ, 0.55);
    const prev = rec.mesh.position.clone();
    rec.mesh.position.set(spot.x, Math.sin(time * 2 + ph) * 0.025, spot.z);
    const dx = spot.x - prev.x;
    const dz = spot.z - prev.z;
    if (Math.hypot(dx, dz) > 0.001) rec.mesh.rotation.y = Math.atan2(dx, dz);

    // small life: breathing, blinking, a swaying tail, wide eyes when reacting
    const face = rec.mesh.userData.face;
    const reacting = Boolean(reaction && reaction.id === id);
    rec.mesh.scale.y = 1.28 * (1 + Math.sin(time * 1.5 + ph) * 0.012);
    if (face) {
      const blink = Math.sin(time * 1.7 + ph * 3) > 0.975 ? 0.12 : 1;
      face.eyes.forEach((e) => {
        e.scale.y = reacting ? 1.9 : blink;
        e.scale.x = reacting ? 1.35 : 1;
      });
      face.mouth.scale.set(reacting ? 1.5 : 1, reacting ? 2.1 : 1, reacting ? 1.5 : 1);
    }
    const tail = rec.mesh.userData.tail;
    if (tail) {
      if (rec.baseTailZ === undefined) rec.baseTailZ = tail.rotation.z;
      tail.rotation.z = rec.baseTailZ + Math.sin(time * 2.2 + ph) * 0.16;
    }
  }
  // ducks
  if (worldBits.ducks && worldBits.ducks.visible) {
    worldBits.ducks.position.x = Math.sin(time * 0.2) * 2.2;
    worldBits.ducks.rotation.y = Math.cos(time * 0.2) * 0.3;
  }
  // butterflies
  if (butterflies) {
    const m = new THREE.Matrix4();
    const day = view ? dayFactor(view.clock.min) : 1;
    butterflies.material.opacity = 0.9 * day;
    for (let i = 0; i < 14; i++) {
      const a = time * (0.4 + (i % 5) * 0.08) + i * 1.7;
      const r = 6 + (i % 4) * 3;
      const x = Math.cos(a) * r + Math.sin(time * 2 + i) * 0.6;
      const z = Math.sin(a * 0.8) * r + Math.cos(time * 1.6 + i) * 0.6;
      const y = 1.1 + Math.sin(time * 3 + i) * 0.35;
      m.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, a, Math.sin(time * 12 + i) * 0.4)), new THREE.Vector3(1, 1, 1));
      butterflies.setMatrixAt(i, m);
    }
    butterflies.instanceMatrix.needsUpdate = true;
  }
  // fireflies
  if (fireflies) {
    const night = 1 - (view ? dayFactor(view.clock.min) : 1);
    fireflies.material.opacity = night * 0.95;
    const pos = fireflies.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, 0.5 + Math.sin(time * 0.8 + i) * 0.4 + (i % 7) * 0.18);
    }
    pos.needsUpdate = true;
    fireflies.visible = night > 0.05;
  }
  // pond shimmer
  for (const o of waterMeshes) o.material.opacity = 0.9 + Math.sin(time * 1.4) * 0.04;
  for (const o of spinMeshes) o.rotation.y = time * 0.4;
  // lamps glow at night
  const night = 1 - dayFactor(view.clock.min);
  warmLamp.intensity = night * 22;
}

function dayFactor(min) {
  const h = min / 60;
  if (h >= 8 && h < 17) return 1;
  if (h >= 6 && h < 8) return (h - 6) / 2 * 0.85 + 0.15;
  if (h >= 17 && h < 20) return 1 - (h - 17) / 3 * 0.85;
  if (h >= 20) return Math.max(0.06, 0.15 - (h - 20) / 8 * 0.1);
  return Math.max(0.06, 0.15 - (5 - h) / 5 * 0.1);
}

const SKY_STOPS = [
  { t: 0, sky: "#2c3a5c", sun: "#9fb4e4", si: 0.18, hi: 0.35 },
  { t: 300, sky: "#59648a", sun: "#b9c3ea", si: 0.3, hi: 0.45 },
  { t: 390, sky: "#f6c9a4", sun: "#ffcf9a", si: 0.9, hi: 0.7 },
  { t: 480, sky: "#a9d8ed", sun: "#fff3d0", si: 1.5, hi: 0.9 },
  { t: 720, sky: "#bfe6f5", sun: "#fff8e2", si: 1.7, hi: 0.95 },
  { t: 1020, sky: "#f2b6a0", sun: "#ffb87c", si: 1.4, hi: 0.75 },
  { t: 1200, sky: "#8e6f88", sun: "#e2a0a8", si: 0.7, hi: 0.5 },
  { t: 1290, sky: "#2c3a5c", sun: "#9fb4e4", si: 0.2, hi: 0.35 },
  { t: 1440, sky: "#2c3a5c", sun: "#9fb4e4", si: 0.18, hi: 0.35 },
];
const cA = new THREE.Color(), cB = new THREE.Color(), cOut = new THREE.Color();
function updateSky() {
  if (!view) return;
  const min = view.clock.min;
  let i = 0;
  while (i < SKY_STOPS.length - 2 && min > SKY_STOPS[i + 1].t) i++;
  const a = SKY_STOPS[i], b = SKY_STOPS[i + 1];
  const k = clamp((min - a.t) / Math.max(1, b.t - a.t), 0, 1);
  cA.set(a.sky); cB.set(b.sky); cOut.copy(cA).lerp(cB, k);
  scene.background.copy(cOut);
  scene.fog.color.copy(cOut);
  cA.set(a.sun); cB.set(b.sun); cOut.copy(cA).lerp(cB, k);
  sun.color.copy(cOut);
  sun.intensity = a.si + (b.si - a.si) * k;
  hemi.intensity = a.hi + (b.hi - a.hi) * k;
  const ang = (min / 1440) * Math.PI * 2;
  sun.position.set(Math.cos(ang) * 26, Math.max(4, Math.sin(ang) * 30 + 6), Math.sin(ang * 0.7) * 18);
  moon.intensity = (1 - dayFactor(min)) * 0.5;
  if (built) {
    const lamps = [];
    world.traverse((o) => { if (o.userData.lamp) lamps.push(o); });
  }
}

/* ── 11. targeting, interaction ──────────────────────────────────────────── */
const labelPool = [];
function labelFor(i) {
  if (!labelPool[i]) {
    const d = document.createElement("div");
    d.className = "world-label";
    $("#labels").append(d);
    labelPool[i] = d;
  }
  return labelPool[i];
}

function screenPos(x, y, z) {
  const v = new THREE.Vector3(x, y, z).project(camera);
  return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight, visible: v.z < 1 };
}

let labelCount = 0;
function updateLabels() {
  if (mode !== "world") {
    labelPool.forEach((l) => { if (l) l.style.display = "none"; });
    return;
  }
  labelCount = 0;
  const put = (text, x, y, z, cls) => {
    const l = labelFor(labelCount++);
    const p = screenPos(x, y, z);
    if (!p.visible) { l.style.display = "none"; return; }
    l.style.display = "";
    l.className = "world-label" + (cls ? " " + cls : "");
    l.textContent = text;
    l.style.left = p.x + "px";
    l.style.top = p.y + "px";
  };
  for (const [id, rec] of villagerViews) {
    const v = view.villagers[id];
    if (!v) continue;
    if (dist2(self.pos.x, self.pos.z, rec.mesh.position.x, rec.mesh.position.z) < 40) {
      put(rec.spec.name, rec.mesh.position.x, rec.mesh.position.y + (rec.mesh.userData.headY || 2.1), rec.mesh.position.z);
    }
  }
  for (let i = labelCount; i < labelPool.length; i++) labelPool[i].style.display = "none";
}

function interactables() {
  const out = [];
  if (!view) return out;
  for (const p of view.plots) out.push({ kind: "plot", id: p.id, x: p.x, z: p.z, r: 2.2, label: plotVerb(p) });
  for (const n of view.nodes) {
    const def = view.catalog.items[n.item];
    out.push({ kind: "node", id: n.id, x: n.x, z: n.z, r: 2.4, label: T.gather(def ? def.name.toLowerCase() : "it") });
  }
  for (const [id, rec] of villagerViews) {
    out.push({ kind: "villager", id, x: rec.mesh.position.x, z: rec.mesh.position.z, r: 3.2, label: T.talk(rec.spec.name) });
  }
  out.push({ kind: "mailbox", id: "mail", x: -10.4, z: -8, r: 3.4, label: view.mail.length ? `${T.mail} (${view.mail.length})` : T.mail });
  out.push({ kind: "board", id: "board", x: 4.2, z: 1.4, r: 3.4, label: T.board });
  out.push({ kind: "shop", id: "stall", x: -4.8, z: 3.2, r: 4.2, label: T.shop });
  out.push({ kind: "fountain", id: "fountain", x: 0, z: 0, r: 4.6, label: T.wish });
  const pondD = dist2(self.pos.x, self.pos.z, 0, 24);
  if (pondD < 11.5 && pondD > 4.5) {
    const k = 7.4 / Math.max(0.001, pondD);
    out.push({ kind: "pond", id: "pond", x: self.pos.x * k, z: 24 + (self.pos.z - 24) * k, r: 3.2, label: T.fish });
  }
  out.push({ kind: "door", id: "home", x: -14, z: -3.2, r: 3.4, label: T.inside });
  // the places that are still being built
  out.push({ kind: "coming", id: "kitchen", x: 24.4, z: -3.2, r: 3.6, label: "In progress" });
  out.push({ kind: "coming", id: "mall", x: -23.4, z: -10.2, r: 3.6, label: "In progress" });
  out.push({ kind: "coming", id: "lake", x: -22.4, z: 28.6, r: 3.4, label: "In progress" });
  out.push({ kind: "coming", id: "houseA", x: -22.6, z: 10.8, r: 3.2, label: "In progress" });
  out.push({ kind: "coming", id: "houseB", x: 13.4, z: -24.2, r: 3.2, label: "In progress" });
  return out;
}

function plotVerb(p) {
  if (!p.seed) return T.plant;
  if (p.growth >= 100) return T.harvest;
  return T.water;
}

function updateNearest() {
  if (mode !== "world") { nearest = null; $("#prompt").hidden = true; return; }
  // while an action plays, get the prompt out of the way of the animation
  if (playerAction.kind) { nearest = null; $("#prompt").hidden = true; return; }
  let best = null;
  let bestD = 1e9;
  for (const it of interactables()) {
    const d = dist2(self.pos.x, self.pos.z, it.x, it.z);
    if (d < it.r && d < bestD) { bestD = d; best = it; }
  }
  nearest = best;
  const prompt = $("#prompt");
  if (best) {
    prompt.hidden = false;
    $("#promptText").textContent = best.label;
    $("#promptKey").textContent = touchMode ? "TAP" : "E";
    // anchored over the thing being interacted with, so it always reads as "this one"
    const anchorY = best.kind === "villager" ? 2.1 : best.kind === "plot" ? 1.0 : 1.35;
    const sp = screenPos(best.x, anchorY, best.z);
    prompt.style.left = clamp(sp.x, 96, window.innerWidth - 96) + "px";
    prompt.style.top = clamp(sp.y, 96, window.innerHeight - 120) + "px";
    prompt.style.bottom = "auto";
    prompt.style.transform = "translate(-50%, -100%)";
  } else {
    prompt.hidden = true;
  }
  $("#actBtn").textContent = best ? "Do" : "Look";
}

function interact(kind, id) {
  if (!view) return;
  switch (kind) {
    case "plot": {
      const p = view.plots.find((x) => x.id === id);
      if (!p) return;
      if (!p.seed) { openPanel("plant", { plot: id }); return; }
      if (p.growth >= 100) { faceToward(p.x, p.z); act({ type: "harvest", plot: id }); harvestSound(); startAction("pick", 0.85); }
      else {
        faceToward(p.x, p.z);
        act({ type: "water", plot: id });
        waterSound();
        startAction("water", 1.6, new THREE.Vector3(p.x, 0.16, p.z));
        flashHint("Watered — the bed stays dark and damp for a while.", 1800);
      }
      return;
    }
    case "node": {
      const n = view.nodes.find((x) => x.id === id);
      if (n) faceToward(n.x, n.z);
      act({ type: "collect", node: id });
      pickChime();
      startAction("pick", 0.85);
      if (n) {
        const def = view.catalog.items[n.item] || { c1: "#f7d875" };
        const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 0), mat(def.c1, { emissive: def.c1, ei: 0.2 }));
        mesh.position.set(n.x, 0.5, n.z);
        world.add(mesh);
        pickFly = { mesh, from: mesh.position.clone(), t: 0, dur: 0.6 };
      }
      return;
    }
    case "villager": {
      const rec = villagerViews.get(id);
      if (rec) faceToward(rec.mesh.position.x, rec.mesh.position.z);
      act({ type: "talk", villager: id });
      openPanel("talk", { villager: id });
      talkSound();
      startReaction(id, "talk");
      return;
    }
    case "mailbox": openPanel("mail"); return;
    case "board": openPanel("board"); return;
    case "shop": openPanel("shop"); return;
    case "fountain": act({ type: "wish" }); coinSound(); return;
    case "pond": act({ type: "fish" }); fishSplash(); return;
    case "door": enterHome(); return;
    case "coming": {
      const messages = {
        kitchen: "The Meadow Kitchen is still being fitted out — the tables are on order.",
        mall: "Meadow Mall is just a shell for now. The shops open in a later update.",
        lake: "Lily Lake is still filling up. Bring a rod when it's ready.",
        houseA: "This cottage is promised to someone. Not quite ready.",
        houseB: "Another home in progress — the village is still growing.",
      };
      flashHint(messages[id] || "Still in progress — check back soon.", 3800);
      return;
    }
    default: return;
  }
}

function doAction() {
  if (nearest) interact(nearest.kind, nearest.id);
  else if (view && view.ready) flashHint("Walk up to something — a plant, a neighbour, a sparkle.", 2200);
}

/* ── 12. pointer, floating joystick, keyboard ───────────────────────────── */
const touchMode = matchMedia("(pointer: coarse)").matches || "ontouchstart" in window;
if (touchMode) {
  $("#touch").hidden = false;
  const hint = $("#ctlHint");
  if (hint) hint.textContent = "Hold and drag anywhere to walk · tap the world to head there · the yellow button interacts";
}

const joyEl = $("#joy");
const joyNub = $("#joyNub");
const hintDragEl = $("#hintDrag");
if (hintDragEl) {
  setTimeout(() => { hintDragEl.style.transition = "opacity 1.2s"; hintDragEl.style.opacity = "0"; }, 11000);
}

function castPointer(ev) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
}

function showJoy(x, y) {
  joyEl.style.left = x + "px";
  joyEl.style.top = y + "px";
  joyEl.hidden = false;
  joyNub.style.transform = "translate(0px, 0px)";
}
function hideJoy() {
  joyEl.hidden = true;
  joyNub.style.transform = "translate(0px, 0px)";
}

/** One quick tap: interact if it is in reach, otherwise walk to that spot. */
function tapAt(clientX, clientY) {
  castPointer({ clientX, clientY });
  const hits = raycaster.intersectObjects(PICKABLES, false);
  for (const h of hits) {
    const pick = h.object.userData.pick;
    if (!pick) continue;
    const d = dist2(self.pos.x, self.pos.z, h.point.x, h.point.z);
    if (d < 4.6) {
      interact(pick.kind, pick.id);
      return;
    }
    if (d < 30) {
      pending = { kind: pick.kind, id: pick.id, x: h.point.x, z: h.point.z };
      self.target = { x: h.point.x, z: h.point.z };
      clickMarker.position.set(h.point.x, 0.06, h.point.z);
      clickMarker.visible = true;
      return;
    }
  }
  const hit = new THREE.Vector3();
  if (raycaster.ray.intersectPlane(groundPlane, hit)) {
    const x = clamp(hit.x, -32, 32);
    const z = clamp(hit.z, -32, 32);
    self.target = { x, z };
    pending = null;
    clickMarker.position.set(x, 0.06, z);
    clickMarker.visible = true;
  }
}

// A joystick that appears wherever you touch or press — the same control on a
// phone, a tablet and a mouse: hold and drag to walk, tap to head somewhere.
let drag = null;
const pointers = new Map();
let orbit = null;

canvas.addEventListener("contextmenu", (ev) => ev.preventDefault());

canvas.addEventListener("pointerdown", (ev) => {
  if (!view || !view.ready) return;
  pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  if (document.activeElement && typeof document.activeElement.blur === "function") document.activeElement.blur();
  audioUnlock();
  castPointer(ev);
  // right button, or a second finger: turn the camera instead of walking
  if (ev.button === 2 || pointers.size >= 2) {
    orbit = { x: ev.clientX };
    drag = null;
    stickVec = { x: 0, z: 0 };
    hideJoy();
    return;
  }
  if (mode === "home") {
    if (placing) placeAtPointer();
    return;
  }
  if (drag) return;
  drag = { id: ev.pointerId, x0: ev.clientX, y0: ev.clientY, moved: false };
  try { canvas.setPointerCapture(ev.pointerId); } catch { /* older browsers */ }
  showJoy(ev.clientX, ev.clientY);
}, { passive: true });

canvas.addEventListener("pointermove", (ev) => {
  if (pointers.has(ev.pointerId)) pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  if (orbit) {
    const dx = ev.clientX - orbit.x;
    orbit.x = ev.clientX;
    camAz -= dx * 0.0075;
    return;
  }
  if (mode === "home" && ghost) {
    castPointer(ev);
    const hit = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(groundPlane, hit)) {
      const x = clamp(Math.round((hit.x - INTERIOR.x) / 0.9), -3, 3) * 0.9 + INTERIOR.x;
      const z = clamp(Math.round((hit.z - INTERIOR.z) / 0.9), -3, 3) * 0.9 + INTERIOR.z;
      ghost.position.set(x, 0.02, z);
      if (ghostShadow) {
        ghostShadow.position.set(x, 0.025, z);
        ghostShadow.material.opacity = 0.3;
      }
    }
    return;
  }
  if (!drag || ev.pointerId !== drag.id) return;
  const dx = ev.clientX - drag.x0;
  const dy = ev.clientY - drag.y0;
  const len = Math.hypot(dx, dy);
  if (len > 9) drag.moved = true;
  const max = 52;
  const k = Math.min(1, len / max);
  const nx = len > 0.001 ? dx / len : 0;
  const ny = len > 0.001 ? dy / len : 0;
  stickVec = { x: nx * k, z: ny * k };
  joyNub.style.transform = `translate(${nx * 34 * k}px, ${ny * 34 * k}px)`;
}, { passive: true });

function endPointers(ev, cancelled) {
  pointers.delete(ev.pointerId);
  if (pointers.size < 2) orbit = null;
  endDrag(ev, cancelled);
}

function endDrag(ev, cancelled) {
  if (!drag || ev.pointerId !== drag.id) return;
  const wasMoved = drag.moved;
  const x0 = drag.x0;
  const y0 = drag.y0;
  drag = null;
  stickVec = { x: 0, z: 0 };
  hideJoy();
  if (!wasMoved && !cancelled) tapAt(x0, y0);
}
canvas.addEventListener("pointerup", (ev) => endPointers(ev, false));
canvas.addEventListener("pointercancel", (ev) => endPointers(ev, true));

window.addEventListener("keydown", (ev) => {
  const tag = ev.target && ev.target.tagName;
  const typing = (tag === "INPUT" || tag === "TEXTAREA") && ev.target && ev.target.offsetParent !== null;
  if (typing) return;
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(ev.code)) ev.preventDefault();
  keys.add(ev.code);
  if (ev.code === "KeyE" || ev.code === "Space") { audioUnlock(); doAction(); }
  if (ev.code === "Escape") {
    if (sheetOpen) closeSheet();
    else if (placing) cancelPlacing();
    else if (mode === "home") leaveHome();
    else openPanel("settings");
  }
  if (mode === "home" && (ev.code === "KeyE" || ev.code === "Space") && !sheetOpen) { leaveHome(); return; }
  if (ev.code === "KeyR" && placing) rotateGhost();
  if (ev.code === "KeyT") flashHint("Turn the camera: right-drag, two fingers, or Z and C.", 3200);
});
window.addEventListener("keyup", (ev) => keys.delete(ev.code));
window.addEventListener("blur", () => { keys.clear(); stickVec = { x: 0, z: 0 }; hideJoy(); });

$("#actBtn").addEventListener("click", () => { audioUnlock(); doAction(); });
$("#actBtn").addEventListener("pointerdown", (ev) => ev.stopPropagation());
$("#exitHome").addEventListener("click", () => { audioUnlock(); leaveHome(); });

/* ── 13. panels ──────────────────────────────────────────────────────────── */
let sheetOpen = false;
let sheetKind = null;
let sheetArgs = {};
let sheetSig = "";
const sheet = $("#sheet");
const card = $("#sheetCard");

function sheetSignature(v) {
  return JSON.stringify([
    v.inventory,
    v.coins,
    v.mail.map((m) => m.id),
    v.placed.map((p) => p.uid),
    v.plots.map((p) => (p.seed ? (p.growth >= 100 ? 2 : 1) : 0)),
    Object.keys(v.villagers).map((k) => v.villagers[k].friendship + ":" + (v.villagers[k].request ? v.villagers[k].request.item : "-")),
    v.wall,
    v.floor,
    v.look,
    v.save ? v.save.day + ":" + v.save.min : "-",
  ]);
}

function openPanel(kind, args) {
  sheetKind = kind;
  sheetArgs = args || {};
  sheetOpen = true;
  sheetSig = view ? sheetSignature(view) : "";
  refreshSheet();
  sheet.hidden = false;
  requestAnimationFrame(() => sheet.classList.add("show"));
  audioUnlock();
  uiOpen();
}
function closeSheet() {
  if (sheetOpen) uiClose();
  sheet.classList.remove("show");
  sheetOpen = false;
  cancelPlacing();
  setTimeout(() => { sheet.hidden = true; }, 180);
}
function refreshSheet() {
  if (!view) return;
  switch (sheetKind) {
    case "bag": card.innerHTML = bagHTML(); break;
    case "journal": card.innerHTML = journalHTML(sheetArgs.tab || "all"); break;
    case "map": card.innerHTML = mapHTML(); break;
    case "shop": card.innerHTML = shopHTML(sheetArgs.tab || "seed"); break;
    case "homepanel": card.innerHTML = homeHTML(); break;
    case "dress": card.innerHTML = dressHTML(); break;
    case "settings": card.innerHTML = settingsHTML(); break;
    case "talk": card.innerHTML = talkHTML(sheetArgs.villager); break;
    case "mail": card.innerHTML = mailHTML(); break;
    case "board": card.innerHTML = boardHTML(); break;
    case "plant": card.innerHTML = plantHTML(sheetArgs.plot); break;
    case "moments": card.innerHTML = momentsHTML(); break;
    default: card.innerHTML = "";
  }
}

function ico(def) {
  const glyph = SHAPE_GLYPH[def.shape] || "◆";
  return `<div class="ico" style="background:linear-gradient(150deg, ${def.c1}, ${def.c2}); color:#4a4038">${glyph}</div>`;
}

function bagHTML() {
  const entries = Object.entries(view.inventory).filter(([, n]) => n > 0);
  const groups = [
    ["Seeds", (id) => view.catalog.items[id] && view.catalog.items[id].kind === "seed"],
    ["Harvest", (id) => ["crop", "flower", "mushroom", "shell", "fish", "insect", "fossil", "treasure"].includes((view.catalog.items[id] || {}).kind)],
    ["Home & clothes", (id) => ["furniture", "clothing"].includes((view.catalog.items[id] || {}).kind)],
  ];
  let html = `<div class="spread"><h2>Your bag</h2><button class="x" data-close="1">×</button></div>
    <p class="sub">${entries.length} kinds of things. Selling fills the Sun Coin purse; seeds are for the garden.</p>`;
  for (const [title, pred] of groups) {
    const rows = entries.filter(([id]) => pred(id));
    if (!rows.length) continue;
    html += `<h3 style="margin:0.9rem 0 0.5rem;font-size:1rem">${title}</h3><div class="grid">`;
    for (const [id, n] of rows) {
      const d = view.catalog.items[id];
      if (!d) continue;
      const sell = d.price > 0;
      html += `<div class="item"><span class="count">×${n}</span><div class="top">${ico(d)}<div><div class="name">${esc(d.name)}</div><div class="kind">${esc(d.kind)}</div></div></div>
        ${sell ? `<div class="price">sells for ${d.price}</div><button data-act="sell" data-item="${id}">Sell one</button>` : ""}
        ${d.kind === "seed" ? `<button data-act="plantmode" data-item="${id}">Plant…</button>` : ""}
        ${d.kind === "furniture" ? `<button data-act="decorate">Place in home</button>` : ""}
      </div>`;
    }
    html += "</div>";
  }
  if (!entries.length) html += `<p class="muted">Nothing yet — go and find something small and lovely.</p>`;
  return html;
}

const JOURNAL_TABS = [["flower", "Flowers"], ["shell", "Shells"], ["mushroom", "Mushrooms"], ["fossil", "Fossils"], ["insect", "Insects"], ["fish", "Fish"], ["treasure", "Treasures"]];
function journalHTML(tab) {
  const all = view.catalog.items;
  const kinds = Object.keys(all).filter((id) => JOURNAL_TABS.some(([k]) => k === all[id].kind));
  const found = kinds.filter((id) => view.collection[id]).length;
  let html = `<div class="spread"><h2>Collection journal</h2><button class="x" data-close="1">×</button></div>
    <p class="sub">${found} of ${kinds.length} finds recorded. Nothing here can be missed forever.</p>
    <div class="tabs">
      <button class="tab" data-act="jtab" data-tab="all" aria-selected="${tab === "all"}">All</button>
      ${JOURNAL_TABS.map(([k, label]) => `<button class="tab" data-act="jtab" data-tab="${k}" aria-selected="${tab === k}">${label}</button>`).join("")}
      <button class="tab" data-act="moments" aria-selected="false">Little Moments</button>
    </div><div class="grid">`;
  for (const id of kinds) {
    const d = all[id];
    if (tab !== "all" && d.kind !== tab) continue;
    const got = view.collection[id];
    html += got
      ? `<div class="item"><div class="top">${ico(d)}<div><div class="name">${esc(d.name)}</div><div class="kind">${esc(d.kind)}</div></div></div></div>`
      : `<div class="item locked"><div class="top"><div class="ico">?</div><div><div class="name">Not yet found</div><div class="kind">${esc(d.kind)}</div></div></div></div>`;
  }
  html += `</div><h3 style="margin:1.1rem 0 0.4rem;font-size:1rem">Recent little things</h3>`;
  const recent = (view.allMoments || []).slice(0, 3);
  html += recent.length
    ? recent.map((m) => `<p class="big-quote" style="margin:0 0 0.5rem">${esc(m.text)}</p>`).join("")
    : `<p class="muted">They happen on their own. Keep wandering.</p>`;
  return html;
}

function momentsHTML() {
  const ms = view.allMoments || [];
  let html = `<div class="spread"><h2>Little Moments</h2><button class="x" data-close="1">×</button></div>
    <p class="sub">Small things the village did for you, in the order they arrived.</p>`;
  html += ms.length ? ms.map((m) => `<div class="statline" style="display:block;padding:0.6rem 0"><div class="muted" style="font-size:0.8em">Day ${Math.floor(m.at / 1440) + 1} · ${String(Math.floor((m.at % 1440) / 60)).padStart(2, "0")}:${String(m.at % 60).padStart(2, "0")}</div><div class="big-quote">${esc(m.text)}</div></div>`).join("")
    : `<p class="muted">None yet. The first one is usually a flower.</p>`;
  html += `<div class="row end" style="margin-top:1rem"><button class="btn" data-act="jtab" data-tab="all">Back to the journal</button></div>`;
  return html;
}

function mapHTML() {
  const colors = { meadow: "#f7d875", home: "#f3b5b8", woods: "#8fc57e", fields: "#d9b06a", pond: "#a9d8ed" };
  let html = `<div class="spread"><h2>The village map</h2><button class="x" data-close="1">×</button></div>
    <p class="sub">Walking is the point — but if you are far away, a shortcut never hurt anybody.</p><div class="zones">`;
  for (const z of view.catalog.zones) {
    html += `<div class="zone"><div class="bar" style="background:${colors[z.id] || "#ead7b8"}"></div>
      <h3>${esc(z.name)}</h3><div class="muted" style="font-size:0.86em;flex:1">${esc(z.blurb)}</div>
      <button class="btn" data-act="warp" data-zone="${z.id}">Walk there</button></div>`;
  }
  html += `</div>`;
  return html;
}

function shopHTML(tab) {
  const tabs = [["seed", "Seeds"], ["furniture", "Home"], ["clothing", "Clothes"], ["wall", "Walls & floors"]];
  const list = view.catalog.shop.filter((e) => e.kind === tab || (tab === "wall" && (e.kind === "floor")));
  let html = `<div class="spread"><h2>The little stall</h2><button class="x" data-close="1">×</button></div>
    <p class="sub">You have <strong>${view.coins}</strong> Sun Coins. Everything here is optional, which is the best kind of everything.</p>
    <div class="tabs">${tabs.map(([k, label]) => `<button class="tab" data-act="stab" data-tab="${k}" aria-selected="${tab === k}">${label}</button>`).join("")}</div><div class="grid">`;
  for (const e of list) {
    const d = view.catalog.items[e.id];
    const label = d ? d.name : e.label || e.id.replace(/_/g, " ");
    const c1 = d ? d.c1 : e.c;
    const c2 = d ? d.c2 : e.c;
    const owned = e.kind === "wall" ? view.wall === e.id.replace("wall_", "") : e.kind === "floor" ? view.floor === e.id.replace("floor_", "") : false;
    html += `<div class="item"><div class="top">${d ? ico(d) : `<div class="ico" style="background:linear-gradient(150deg, ${c1}, ${c2})">◍</div>`}
      <div><div class="name">${esc(label)}</div><div class="kind">${esc(e.kind)}</div></div></div>
      <div class="price">${e.cost} Sun Coins${owned ? " · in use" : ""}</div>
      <button data-act="buy" data-item="${e.id}" ${view.coins < e.cost ? "disabled" : ""}>${owned ? "Use again" : "Buy"}</button></div>`;
  }
  html += `</div>`;
  return html;
}

function plantHTML(plotId) {
  const target = plotId || nearestPlotId();
  const seeds = Object.entries(view.inventory).filter(([id, n]) => n > 0 && view.catalog.items[id] && view.catalog.items[id].kind === "seed");
  let html = `<div class="spread"><h2>Plant something</h2><button class="x" data-close="1">×</button></div>
    <p class="sub">Plants grow while you are away and never die. Water them to hurry them along.</p><div class="grid">`;
  for (const [id, n] of seeds) {
    const d = view.catalog.items[id];
    html += `<div class="item"><span class="count">×${n}</span><div class="top">${ico(d)}<div><div class="name">${esc(d.name)}</div><div class="kind">grows ${esc((view.catalog.items[d.grows] || {}).name || "")}</div></div></div>
      <button data-act="plant" data-item="${id}" data-plot="${target}">Plant here</button></div>`;
  }
  if (!seeds.length) html += `<p class="muted">No seeds in the bag. The stall in the square sells them.</p>`;
  html += `</div>`;
  return html;
}

function dressHTML() {
  const looks = view.look;
  const opt = (group, id, color, label, wide) => `<button class="opt${wide ? " wide" : ""}" data-act="look" data-group="${group}" data-value="${id}" aria-pressed="${looks[group] === id}" title="${esc(label)}" style="${color ? `background:${color}` : ""}">${wide ? esc(label) : ""}</button>`;
  return `<div class="spread"><h2>How you look today</h2><button class="x" data-close="1">×</button></div>
    <p class="sub">Nothing is locked. Change your mind as often as you like.</p>
    <label class="field">Gender</label><div class="opt-grid">
      ${[["woman", "Woman"], ["man", "Man"], ["nonbinary", "Non-binary"]].map(([id, l]) => opt("gender", id, "", l, true)).join("")}</div>
    <label class="field">Skin</label><div class="opt-grid">
      ${["s1", "s2", "s3", "s4", "s5", "s6"].map((s) => opt("skin", s, SKINS[s], s)).join("")}</div>
    <label class="field">Hair</label><div class="opt-grid">
      ${[["bob", "Bob"], ["buns", "Buns"], ["short", "Short"], ["long", "Long"], ["curls", "Curls"]].map(([id, l]) => opt("hair", id, "", l, true)).join("")}</div>
    <label class="field">Hair colour</label><div class="opt-grid">
      ${Object.keys(HAIRS).map((c) => opt("hairColor", c, HAIRS[c], c)).join("")}</div>
    <label class="field">Outfit</label><div class="opt-grid">
      ${Object.keys(OUTFITS).map((o) => opt("outfit", o, OUTFITS[o], o)).join("")}</div>
    <label class="field">Hat</label><div class="opt-grid">
      ${opt("hat", "none", "", "No hat", true)}${["straw_hat", "sun_hat", "beanie"].map((h) => opt("hat", h, "", h.replace("_", " "), true)).join("")}</div>
    <label class="field">Shoes</label><div class="opt-grid">
      ${["boots", "sneakers", "clogs"].map((s) => opt("shoes", s, "", s, true)).join("")}</div>`;
}

function settingsHTML() {
  const s = settings;
  return `<div class="spread"><h2>Settings</h2><button class="x" data-close="1">×</button></div>
    <p class="sub">Everything here is yours to change, at any time.</p>
    <label class="field">Text size</label>
    <div class="tabs">
      ${["normal", "large", "huge"].map((t) => `<button class="tab" data-act="text" data-value="${t}" aria-selected="${s.text === t}">${t}</button>`).join("")}
    </div>
    <label class="field">Comfort</label>
    <div class="tabs">
      <button class="tab" data-act="toggle" data-key="calm" aria-selected="${s.calm}">Calmer colours</button>
      <button class="tab" data-act="toggle" data-key="motion" aria-selected="${!s.motion}">Reduce motion</button>
      <button class="tab" data-act="toggle" data-key="lite" aria-selected="${s.lite}">Simple graphics</button>
    </div>
    <label class="field">Music volume</label>
    <input type="range" min="0" max="100" value="${Math.round(s.music * 100)}" data-act="vol" data-key="music" style="width:100%" />
    <label class="field">Sound volume</label>
    <input type="range" min="0" max="100" value="${Math.round(s.sfx * 100)}" data-act="vol" data-key="sfx" style="width:100%" />
    <label class="field">Controls</label>
    <div class="muted" style="font-size:0.9em;line-height:1.7">
      Walk — <strong>WASD</strong>, <strong>arrow keys</strong>, or tap/click the ground<br />
      Interact — <strong>E</strong> or <strong>Space</strong>, or tap what you want<br />
      Settings — <strong>Escape</strong> · Rotate a placed thing — <strong>R</strong><br />
      Camera — <strong>right-drag</strong>, <strong>two fingers</strong>, or <strong>Z</strong> / <strong>C</strong> · Zoom — wheel or pinch
    </div>
    <label class="field">Progress</label>
    <div class="row">
      <button class="btn" data-act="save">Save now</button>
      <button class="btn" data-act="load" ${view.save ? "" : "disabled"}>Load last save</button>
      <span class="muted" style="font-size:0.86em">${view.save ? `Saved Day ${view.save.day}, ${String(Math.floor(view.save.min / 60)).padStart(2, "0")}:${String(view.save.min % 60).padStart(2, "0")}` : "Not saved yet"}</span>
    </div>
    <div class="row end" style="margin-top:1.2rem">
      <button class="btn ghost" data-act="reset">Start the village over…</button>
      <button class="btn primary" data-close="1">Done</button>
    </div>
    <p class="muted" style="font-size:0.78em;margin-top:0.8rem">Your village saves itself after every action. Leaving for a week costs you nothing.</p>`;
}

function talkHTML(vid) {
  const spec = view.catalog.villagers.find((x) => x.id === vid);
  const vs = view.villagers[vid];
  if (!spec || !vs) return "";
  const hearts = "♥".repeat(vs.level) + "♡".repeat(Math.max(0, 3 - vs.level));
  const gifts = Object.entries(view.inventory).filter(([id, n]) => n > 0 && view.catalog.items[id] && !["seed", "furniture", "clothing"].includes(view.catalog.items[id].kind));
  const req = vs.request;
  const canDeliver = req && (view.inventory[req.item] || 0) > 0;
  return `<div class="spread"><h2>${esc(spec.name)}</h2><button class="x" data-close="1">×</button></div>
    <div class="talker">
      <div class="portrait" style="background:linear-gradient(150deg, ${spec.fur}, ${spec.accent})">${SPECIES_GLYPH[spec.species] || "●"}</div>
      <div>
        <div class="muted" style="font-size:0.85em">${esc(spec.trait)} · ${esc(spec.species)}</div>
        <div class="hearts" title="friendship">${hearts}</div>
        <div class="muted" style="font-size:0.78em">${vs.level >= 5 ? "best friends" : vs.level >= 3 ? "good friends" : vs.level >= 1 ? "neighbours" : "just met"}</div>
      </div>
    </div>
    <p class="big-quote">“${esc(vs.line)}”</p>
    ${req ? `<div style="background:#fff7e8;border:1px dashed #e0cba8;border-radius:14px;padding:0.7rem 0.8rem;margin:0.7rem 0">
      <div class="muted" style="font-size:0.78em;letter-spacing:0.1em;text-transform:uppercase">A small favour</div>
      <div>${esc(req.text)}</div>
      <div class="muted" style="font-size:0.86em;margin-top:0.2rem">Brings ${esc((view.catalog.items[req.item] || {}).name || req.item)} · pays ${req.reward} Sun Coins</div>
      <button class="btn" data-act="deliver" data-villager="${vid}" data-item="${req.item}" ${canDeliver ? "" : "disabled"} style="margin-top:0.4rem">${canDeliver ? "Hand it over" : "You don't have it yet"}</button>
    </div>` : ""}
    <label class="field">Give a gift</label>
    <div class="gift-list">
      ${gifts.length ? gifts.map(([id, n]) => `<button data-act="gift" data-villager="${vid}" data-item="${id}">${esc((view.catalog.items[id] || {}).name || id)} ×${n}</button>`).join("") : `<span class="muted" style="font-size:0.9em">Nothing to give — flowers and finds make good presents.</span>`}
    </div>
    <div class="row end" style="margin-top:1rem"><button class="btn" data-act="hint" data-villager="${vid}">Ask about the village</button><button class="btn primary" data-close="1">See you soon</button></div>`;
}

function mailHTML() {
  const mails = view.mail;
  let html = `<div class="spread"><h2>The mailbox</h2><button class="x" data-close="1">×</button></div>
    <p class="sub">A cream tin box with a stubborn latch. Sometimes there is something inside.</p>`;
  if (!mails.length) html += `<p class="muted">Empty. The latch still smells faintly of somebody's garden.</p>`;
  for (const m of mails) {
    html += `<div class="item" style="margin-bottom:0.6rem">
      <div class="muted" style="font-size:0.78em">from ${esc(m.from)}</div>
      <div class="big-quote" style="font-size:1.05em">${esc(m.text)}</div>
      ${m.item ? `<div class="price">enclosed: ${esc((view.catalog.items[m.item] || {}).name || m.item)}</div>` : ""}
      <button data-act="readmail" data-id="${m.id}">Take it inside</button></div>`;
  }
  html += `<div class="row end" style="margin-top:0.8rem"><button class="btn primary" data-close="1">Close the latch</button></div>`;
  return html;
}

function boardHTML() {
  const today = view.clock.day;
  const lines = [
    { who: "Mimi", text: "Garden club! Everyone welcome. Bring a seed and no opinions about my pumpkins." },
    { who: "Benny", text: "Lost: one very good fishing spot. Not lost: my chair. It is under me." },
    { who: "Oliver", text: "If you find river glass, please do not put it in your pocket and forget. Somebody is cataloguing." },
    { who: "Poppy", text: "Painting on my porch. If it's bad, that's the point." },
    { who: "Daisy", text: "Sunset from the hill above the woods. No plan. Just saying." },
  ];
  const two = [lines[today % lines.length], lines[(today + 2) % lines.length]];
  return `<div class="spread"><h2>The village board</h2><button class="x" data-close="1">×</button></div>
    <p class="sub">Pinned crookedly, because a straight board is nobody's friend.</p>
    ${two.map((l) => `<div style="background:#fff;border:1px solid var(--line);border-radius:14px;padding:0.75rem 0.85rem;margin-bottom:0.6rem">
      <div class="muted" style="font-size:0.78em;letter-spacing:0.08em;text-transform:uppercase">${esc(l.who)}</div>
      <div class="big-quote" style="font-size:1.02em">${esc(l.text)}</div></div>`).join("")}
    <p class="muted" style="font-size:0.86em">Neighbours hang their favours up at their own doors — talk to them if you want to help.</p>
    <div class="row end" style="margin-top:0.8rem"><button class="btn primary" data-close="1">Step away</button></div>`;
}

function homeHTML() {
  const owned = Object.entries(view.inventory).filter(([id, n]) => n > 0 && view.catalog.items[id] && view.catalog.items[id].kind === "furniture");
  let html = `<div class="spread"><h2>Your little home</h2><button class="x" data-close="1">×</button></div>
    <p class="sub">A room is just a place to put things you like.</p>`;
  if (mode !== "home") {
    html += `<div class="row"><button class="btn primary" data-act="enter">Go inside</button><span class="muted" style="font-size:0.88em">or walk to your door</span></div>`;
  } else {
    html += `<div class="row"><button class="btn" data-act="leave">Step outside</button><span class="muted" style="font-size:0.88em">Click the floor to place · R rotates · click a piece to pick it up</span></div>`;
  }
  html += `<label class="field" style="margin-top:1rem">Wallpaper</label><div class="opt-grid">
    ${view.catalog.walls.map((w) => `<button class="opt" data-act="theme" data-key="wall" data-value="${w.id}" aria-pressed="${view.wall === w.id}" title="${esc(w.name)}" style="background:${w.c};width:auto;border-radius:999px;padding:0 0.8rem;height:2.2rem;font-size:0.8em">${esc(w.name)}</button>`).join("")}</div>
    <label class="field">Flooring</label><div class="opt-grid">
    ${view.catalog.floors.map((f) => `<button class="opt" data-act="theme" data-key="floor" data-value="${f.id}" aria-pressed="${view.floor === f.id}" style="background:${f.c};width:auto;border-radius:999px;padding:0 0.8rem;height:2.2rem;font-size:0.8em">${esc(f.name)}</button>`).join("")}</div>
    <label class="field">Your things</label><div class="grid">`;
  for (const [id, n] of owned) {
    const d = view.catalog.items[id];
    html += `<div class="item"><span class="count">×${n}</span><div class="top">${ico(d)}<div><div class="name">${esc(d.name)}</div></div></div>
      <button data-act="placemode" data-item="${id}">${mode === "home" ? "Place it" : "Go inside to place"}</button></div>`;
  }
  if (!owned.length) html += `<p class="muted">No furniture yet — the stall sells a few lovely things.</p>`;
  html += `</div>`;
  if (view.placed.length) {
    html += `<label class="field">Already in the room</label><div class="gift-list">`;
    for (const p of view.placed) {
      const d = view.catalog.items[p.item] || { name: p.item };
      html += `<button data-act="unplace" data-uid="${p.uid}">${esc(d.name)} · put away</button>`;
    }
    html += `</div>`;
  }
  return html;
}

/* sheet interactions (one delegated listener) */
card.addEventListener("click", (ev) => {
  const closer = ev.target.closest("[data-close]");
  if (closer) { closeSheet(); return; }
  const btn = ev.target.closest("[data-act]");
  if (!btn) return;
  const a = btn.dataset;
  switch (a.act) {
    case "sell": act({ type: "sell", item: a.item, qty: 1 }); coinSound(); break;
    case "jtab": sheetArgs.tab = a.tab; refreshSheet(); break;
    case "moments": sheetKind = "moments"; refreshSheet(); break;
    case "stab": sheetArgs.tab = a.tab; refreshSheet(); break;
    case "warp": act({ type: "warp", zone: a.zone }); snapOnce = true; closeSheet(); flashHint("You take the long way round…", 2200); break;
    case "buy": act({ type: "buy", item: a.item }); coinSound(); break;
    case "plant": act({ type: "plant", plot: a.plot, item: a.item }); closeSheet(); plantSound(); startAction("plant", 0.8); flashHint("Planted. Water it to hurry it along.", 2600); break;
    case "plantmode": openPanel("plant", { plot: nearestPlotId() }); break;
    case "decorate": openPanel("homepanel"); break;
    case "look": act({ type: "look", look: { [a.group]: a.value } }); break;
    case "toggle":
      settings[a.key] = !settings[a.key];
      saveSettings();
      applySettings();
      refreshSheet();
      break;
    case "text": settings.text = a.value; saveSettings(); applySettings(); refreshSheet(); break;
    case "gift": act({ type: "gift", villager: a.villager, item: a.item }); giftSound(); startAction("gift", 0.7); startReaction(a.villager, "gift"); refreshSheet(); break;
    case "deliver": act({ type: "deliver", villager: a.villager, item: a.item }); giftSound(); refreshSheet(); break;
    case "hint": note(hintFor(a.villager), 3200); break;
    case "readmail": act({ type: "readMail", id: a.id }); chime(); refreshSheet(); break;
    case "theme": act({ type: "theme", [a.key]: a.value }); break;
    case "placemode":
      if (mode !== "home") { openPanel("homepanel"); flashHint("Go inside first — click 'Go inside'.", 2600); break; }
      closeSheet();
      startPlacing(a.item);
      break;
    case "unplace": act({ type: "remove", uid: a.uid }); break;
    case "save": act({ type: "save" }); saveSound(); setTimeout(() => { if (sheetOpen && sheetKind === "settings") refreshSheet(); }, 400); flashHint("Progress saved — the village will remember this moment.", 2600); break;
    case "load":
      if (!view.save) break;
      act({ type: "load" });
      snapOnce = true;
      if (mode === "home") leaveHome();
      closeSheet();
      chime();
      flashHint("Loaded your last save.", 2600);
      break;
    case "enter": enterHome(); closeSheet(); break;
    case "leave": leaveHome(); closeSheet(); break;
    case "reset":
      if (confirm("Start Sunshine Meadows over? Your current garden, coins and decorations are left behind.")) {
        send({ type: "reset" });
        closeSheet();
        flashHint("A new gate creaks open…", 3000);
      }
      break;
    default: break;
  }
});
card.addEventListener("input", (ev) => {
  const el = ev.target;
  if (el.dataset && el.dataset.act === "vol") {
    settings[el.dataset.key] = Number(el.value) / 100;
    saveSettings();
    applyAudioVolumes();
  }
});
sheet.addEventListener("click", (ev) => { if (ev.target === sheet) closeSheet(); });
document.querySelectorAll("#menu button").forEach((b) => b.addEventListener("click", () => {
  audioUnlock();
  openPanel(b.dataset.open);
}));

function nearestPlotId() {
  let best = view.plots[0];
  let bd = 1e9;
  for (const p of view.plots) {
    const d = dist2(self.pos.x, self.pos.z, p.x, p.z);
    if (d < bd) { bd = d; best = p; }
  }
  return best ? best.id : "plot0";
}

const HINTS = {
  benny: "Benny is by the plaza most days. Fishing at the pond is his whole personality.",
  mimi: "Mimi's garden is behind your own cottage — she will absolutely comment on your plots.",
  oliver: "Oliver keeps finds in a hollow log in Whispering Woods. Check the trees on the east side.",
  poppy: "Poppy is shy. Letters go further than small talk. Bluebells are the way in.",
  daisy: "Daisy knows every path. Ask her about the hill, then actually go there.",
};
function hintFor(id) { return HINTS[id] || "Somebody in the square always knows something."; }

/* ── creator ─────────────────────────────────────────────────────────────── */
const draft = { look: { gender: "nonbinary", skin: "s2", hair: "bob", hairColor: "brown", outfit: "apron", hat: "none", shoes: "boots" } };
let creatorShown = false;

function showCreator() {
  if (creatorShown) return;
  creatorShown = true;
  $("#creator").hidden = false;
  $("#pname").value = localStorage.getItem("sm:name") || "";
  buildCreatorOptions();
  // camera frames the villager
  camHeight = 14;
  resize();
  if (!worldBits.player) return;
}
function hideCreator() {
  if (!creatorShown) return;
  creatorShown = false;
  $("#creator").hidden = true;
  camHeight = 29;
  resize();
}

function buildCreatorOptions() {
  const opt = (group, id, color, label, wide) => `<button class="opt${wide ? " wide" : ""}" data-cg="${group}" data-cv="${id}" aria-pressed="${draft.look[group] === id}" title="${esc(label)}" style="${color ? `background:${color}` : ""}">${wide ? esc(label) : ""}</button>`;
  $("#optSkin").innerHTML = ["s1", "s2", "s3", "s4", "s5", "s6"].map((s) => opt("skin", s, SKINS[s], s)).join("");
  $("#optGender").innerHTML = [["woman", "Woman"], ["man", "Man"], ["nonbinary", "Non-binary"]].map(([id, l]) => opt("gender", id, "", l, true)).join("");
  $("#optHair").innerHTML = [["bob", "Bob"], ["buns", "Buns"], ["short", "Short"], ["long", "Long"], ["curls", "Curls"]].map(([id, l]) => opt("hair", id, "", l, true)).join("");
  $("#optHairColor").innerHTML = Object.keys(HAIRS).map((c) => opt("hairColor", c, HAIRS[c], c)).join("");
  $("#optOutfit").innerHTML = Object.keys(OUTFITS).map((o) => opt("outfit", o, OUTFITS[o], o)).join("");
  $("#optHat").innerHTML = opt("hat", "none", "", "No hat", true) + ["straw_hat", "sun_hat", "beanie"].map((h) => opt("hat", h, "", h.replace("_", " "), true)).join("");
  $("#optShoes").innerHTML = ["boots", "sneakers", "clogs"].map((s) => opt("shoes", s, "", s, true)).join("");
}

$("#creator").addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-cg]");
  if (!b) return;
  draft.look[b.dataset.cg] = b.dataset.cv;
  buildCreatorOptions();
  refreshDraftPlayer();
});

function refreshDraftPlayer() {
  if (!built) return;
  if (worldBits.player) world.remove(worldBits.player);
  worldBits.player = makeHuman(draft.look);
  worldBits.player.position.copy(self.pos);
  world.add(worldBits.player);
}

$("#beginBtn").addEventListener("click", () => {
  audioUnlock();
  // The name field keeps focus otherwise, and then every key press would be
  // typed into a hidden input instead of walking the villager.
  if (document.activeElement && typeof document.activeElement.blur === "function") document.activeElement.blur();
  canvas.tabIndex = 0;
  canvas.focus();
  const name = ($("#pname").value || "Wander").slice(0, 16);
  localStorage.setItem("sm:name", name);
  $("#creator").hidden = true;
  creatorShown = false;
  camHeight = 29;
  resize();
  act({ type: "begin", name, look: draft.look });
  startAudio();
  flashHint("Your garden is behind the cottage. The square is a short walk south.", 7000);
});

/* ── interior mode ───────────────────────────────────────────────────────── */
function enterHome() {
  if (mode === "home") return;
  mode = "home";
  world.visible = false;
  interior.visible = true;
  camHeight = 12;
  resize();
  const exit = $("#exitHome");
  if (exit) exit.hidden = false;
  if (sheetKind !== "homepanel") openPanel("homepanel");
  doorSound();
  flashHint("Click the floor to place what you own · R rotates · Escape steps outside", 5000);
}
function leaveHome() {
  if (mode !== "home") return;
  mode = "world";
  world.visible = true;
  interior.visible = false;
  cancelPlacing();
  camHeight = 29;
  resize();
  const exit = $("#exitHome");
  if (exit) exit.hidden = true;
  self.pos.set(-14, 0, -1.4);
  camTarget.set(self.pos.x, 0.7, self.pos.z);
  doorSound();
}

let ghostRot = 0;
let ghostShadow = null;
function startPlacing(itemId) {
  if (mode !== "home") return;
  cancelPlacing();
  const d = view.catalog.items[itemId];
  if (!d) return;
  placing = { item: itemId };
  ghost = makeFurniture(d);
  ghost.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.62; } });
  ghost.position.set(INTERIOR.x, 0.06, INTERIOR.z);
  interior.add(ghost);
  ghostShadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.55, 20),
    new THREE.MeshBasicMaterial({ color: 0x3a3028, transparent: true, opacity: 0.28, depthWrite: false }),
  );
  ghostShadow.rotation.x = -Math.PI / 2;
  ghostShadow.position.set(INTERIOR.x, 0.025, INTERIOR.z);
  interior.add(ghostShadow);
  flashHint("Hover to aim · click the floor to put it down · R rotates · Escape cancels", 5000);
}
function rotateGhost() {
  ghostRot = (ghostRot + 1) % 4;
  if (ghost) ghost.rotation.y = ghostRot * (Math.PI / 2);
}
function cancelPlacing() {
  if (ghost) { interior.remove(ghost); ghost = null; }
  if (ghostShadow) { interior.remove(ghostShadow); ghostShadow = null; }
  placing = null;
  ghostRot = 0;
}
function placeAtPointer() {
  if (!placing) return;
  const hit = new THREE.Vector3();
  if (!raycaster.ray.intersectPlane(groundPlane, hit)) return;
  const x = clamp((hit.x - INTERIOR.x) / 0.9, -3.4, 3.4);
  const z = clamp((hit.z - INTERIOR.z) / 0.9, -3.4, 3.4);
  act({ type: "place", item: placing.item, area: "home", x: ROUNDED(x), z: ROUNDED(z), rot: ghostRot });
  cancelPlacing();
  chime();
}

/* ── 14. audio (soft, synthesised, optional) ─────────────────────────────── */
let actx = null;
let musicBus = null, musicVoice = null, sfxGain = null;
const settings = Object.assign({ text: "normal", calm: false, motion: true, lite: LITE, music: 0.4, sfx: 0.6 }, JSON.parse(localStorage.getItem("sm:settings") || "{}"));
function saveSettings() { localStorage.setItem("sm:settings", JSON.stringify(settings)); }
function applyGraphics() {
  const lite = Boolean(settings.lite);
  renderer.shadowMap.enabled = !lite;
  renderer.setPixelRatio(lite ? 1 : Math.min(window.devicePixelRatio || 1, 1.75));
  if (sun) sun.castShadow = !lite;
}
function applySettings() {
  document.body.classList.toggle("large", settings.text === "large");
  document.body.classList.toggle("huge", settings.text === "huge");
  document.body.classList.toggle("calm", settings.calm);
  document.body.classList.toggle("reduce-motion", !settings.motion);
  applyGraphics();
  applyAudioVolumes();
}
function applyAudioVolumes() {
  if (musicBus) musicBus.gain.value = settings.music * 0.3;
  if (sfxGain) sfxGain.gain.value = settings.sfx * 0.4;
}
function audioUnlock() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    actx = new AC();
    musicBus = actx.createGain();
    sfxGain = actx.createGain();
    musicBus.connect(actx.destination);
    sfxGain.connect(actx.destination);
    applyAudioVolumes();
    startAudio();
  } else if (actx.state === "suspended") {
    actx.resume();
  }
}
const CHORDS = {
  dawn: [196, 246.94, 293.66, 349.23],
  morning: [261.63, 329.63, 392, 493.88],
  afternoon: [293.66, 369.99, 440, 554.37],
  evening: [174.61, 220, 261.63, 329.63],
  night: [220, 261.63, 329.63, 392],
};

/**
 * A lo-fi loop rendered once: soft seventh chords, a lazy kick, brushed hats and
 * a whisper of vinyl crackle. Rendered to a buffer rather than played by live
 * oscillators, because retuned oscillators buzz on some sound cards.
 */
function padBuffer(freqs) {
  const sr = actx.sampleRate;
  const beat = 60 / 72;
  const dur = beat * 16;
  const len = Math.floor(sr * dur);
  const buffer = actx.createBuffer(1, len, sr);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    let v = 0;
    freqs.forEach((f, idx) => {
      const wobble = 1 + Math.sin((Math.PI * 2 * t) / 6.5 + idx) * 0.0028;
      const swell = 0.6 + 0.4 * Math.sin((Math.PI * 2 * t) / (8 + idx * 2) + idx * 1.7);
      v += Math.sin(Math.PI * 2 * f * wobble * t) * (idx === 0 ? 0.085 : 0.06) * swell;
      v += Math.sin(Math.PI * 2 * f * 2 * wobble * t) * 0.018 * swell;
    });
    // lazy bass
    v += Math.sin(Math.PI * 2 * (freqs[0] / 2) * t) * 0.055 * (0.65 + 0.35 * Math.sin((Math.PI * 2 * t) / dur));
    // soft kick on 1 and 3
    const bt = t % (beat * 2);
    if (bt < 0.24) v += Math.sin(Math.PI * 2 * 52 * bt) * 0.11 * Math.exp(-bt * 20);
    // brushed hat on the off-beats
    const ht = (t + beat / 2) % beat;
    if (ht < 0.035) v += (Math.random() * 2 - 1) * 0.018 * Math.exp(-ht * 260);
    // vinyl crackle and a breath of tape hiss
    if (Math.random() < 0.0011) v += (Math.random() * 2 - 1) * 0.03;
    v += (Math.random() * 2 - 1) * 0.0035;
    const edge = Math.min(1, t / 0.5, (dur - t) / 0.5);
    data[i] = v * 0.6 * edge;
  }
  return buffer;
}

function startAudio() {
  if (!actx) return;
  if (!startAudio.timer) {
    setMusic("morning");
    // A quiet pentatonic bell now and then, like wind chimes far away.
    startAudio.timer = setInterval(() => {
      if (!actx || actx.state !== "running" || document.hidden) return;
      const notes = [523.25, 587.33, 659.25, 783.99, 880];
      tone(notes[Math.floor(Math.random() * notes.length)], 2.4, "sine", 0.03);
    }, 11000);
  } else {
    setMusic("morning");
  }
}

function setMusic(phase) {
  if (!actx) return;
  if (musicVoice && musicVoice.phase === phase) return;
  const freqs = CHORDS[phase] || CHORDS.afternoon;
  const src = actx.createBufferSource();
  src.buffer = padBuffer(freqs);
  src.loop = true;
  const filter = actx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 2400;
  const gain = actx.createGain();
  gain.gain.value = 0;
  src.connect(filter);
  filter.connect(gain);
  gain.connect(musicBus);
  src.start();
  gain.gain.linearRampToValueAtTime(0.9, actx.currentTime + 2.5);
  const old = musicVoice;
  musicVoice = { src, gain, phase };
  if (old) {
    try {
      old.gain.gain.cancelScheduledValues(actx.currentTime);
      old.gain.gain.linearRampToValueAtTime(0, actx.currentTime + 2);
      setTimeout(() => { try { old.src.stop(); } catch { /* already stopped */ } }, 2400);
    } catch { /* voice already gone */ }
  }
}
function tone(freq, dur, type, gain, when) {
  if (!actx) return;
  const t = actx.currentTime + (when || 0);
  const o = actx.createOscillator();
  const g = actx.createGain();
  o.type = type || "sine";
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain || 0.12, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(sfxGain);
  o.start(t); o.stop(t + dur + 0.05);
}
function pickChime() { tone(880, 0.18, "sine", 0.14); tone(1320, 0.3, "sine", 0.08, 0.06); }
function coinSound() { tone(1046, 0.12, "square", 0.06); tone(1568, 0.22, "square", 0.05, 0.07); }
function plantSound() { tone(320, 0.2, "triangle", 0.1); tone(240, 0.3, "triangle", 0.08, 0.06); }
function waterSound() {
  noiseBurst(0.35, 1400, 0.9, 0.09);
}
function noiseBurst(dur, freq, q, gain) {
  if (!actx) return;
  const t = actx.currentTime;
  const len = Math.max(1, Math.floor(actx.sampleRate * dur));
  const buffer = actx.createBuffer(1, len, actx.sampleRate);
  const d = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
  const src = actx.createBufferSource();
  const f = actx.createBiquadFilter();
  const g = actx.createGain();
  src.buffer = buffer;
  f.type = "bandpass";
  f.frequency.value = freq;
  f.Q.value = q;
  g.gain.value = gain;
  src.connect(f);
  f.connect(g);
  g.connect(sfxGain);
  src.start(t);
}
function footstep() {
  tone(110 + Math.random() * 26, 0.13, "sine", 0.045);
  noiseBurst(0.06, 700, 1.4, 0.018);
}
function doorSound() {
  tone(196, 0.28, "triangle", 0.06);
  noiseBurst(0.2, 800, 0.7, 0.03);
  tone(294, 0.18, "sine", 0.03, 0.12);
}
function uiOpen() {
  tone(660, 0.09, "sine", 0.05);
  tone(880, 0.1, "sine", 0.035, 0.05);
}
function uiClose() {
  tone(520, 0.08, "sine", 0.035);
}
function harvestSound() {
  noiseBurst(0.12, 1100, 1.6, 0.03);
  tone(430, 0.14, "triangle", 0.07);
  tone(640, 0.22, "sine", 0.05, 0.06);
}
function giftSound() {
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.45, "sine", 0.06, i * 0.07));
}
function saveSound() {
  tone(784, 0.2, "sine", 0.06);
  tone(1046.5, 0.35, "sine", 0.045, 0.1);
  tone(1318.5, 0.5, "sine", 0.03, 0.2);
}
function fishSplash() {
  noiseBurst(0.3, 950, 0.8, 0.07);
  tone(280, 0.22, "sine", 0.04);
}
function talkSound() { tone(520, 0.1, "triangle", 0.06); tone(660, 0.14, "triangle", 0.05, 0.08); }
function chime() {
  [523, 659, 784].forEach((f, i) => tone(f, 0.5, "sine", 0.09, i * 0.08));
}

/* ── 15. resize, ticks, boot ─────────────────────────────────────────────── */
let viewHeight = camHeight;

function setFrustum(h) {
  const w = window.innerWidth;
  const ht = window.innerHeight;
  const aspect = w / ht;
  const visibleH = h * (w < 640 ? 1.25 : 1);
  camera.left = (-visibleH * aspect) / 2;
  camera.right = (visibleH * aspect) / 2;
  camera.top = visibleH / 2;
  camera.bottom = -visibleH / 2;
  camera.updateProjectionMatrix();
}

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  viewHeight = camHeight;
  setFrustum(camHeight);
}
window.addEventListener("resize", resize);
window.addEventListener("wheel", (ev) => {
  camHeight = clamp(camHeight + (ev.deltaY > 0 ? 2 : -2), 12, 44);
  resize();
}, { passive: true });
resize();

let tickTimer = null;
function startTicks() {
  if (tickTimer) return;
  tickTimer = setInterval(() => {
    if (!view || !view.ready) return;
    if (document.hidden) return;
    if (socket && socket.readyState === WebSocket.OPEN) act({ type: "tick" });
  }, 1000);
}

const LAST_VIEW = "sm:lastView";
try {
  const cached = JSON.parse(localStorage.getItem(LAST_VIEW) || "null");
  if (cached) draft.look = Object.assign({ gender: "nonbinary" }, draft.look, cached.look || {});
} catch { /* no cache, no harm */ }

applySettings();
connect();
startTicks();
loop();

// A tiny read-only window onto the villager, for support and for the smoke
// route: it exposes nothing the player cannot already see on screen.
window.__meadow = {
  get pos() { return { x: ROUNDED(self.pos.x), z: ROUNDED(self.pos.z) }; },
  get keys() { return [...keys]; },
  get mode() { return mode; },
  get target() { return self.target ? { x: ROUNDED(self.target.x), z: ROUNDED(self.target.z) } : null; },
  get serverPos() { return view ? view.pos : null; },
  get hidden() { return document.hidden; },
  get calls() { return renderer.info.render.calls; },
  get ready() { return Boolean(view && view.ready); },
  get coins() { return view ? view.coins : null; },
  get placed() { return view ? view.placed.length : 0; },
  get save() { return view ? view.save : null; },
  get crops() { return view ? view.plots.map((p) => (p.seed ? p.growth : -1)) : []; },
  get action() { return { kind: playerAction.kind, t: Math.round(playerAction.t * 100) / 100, dur: playerAction.dur }; },
  get canVisible() { const p = worldBits.player; return Boolean(p && p.userData.anim && p.userData.anim.can && p.userData.anim.can.visible); },
  get playerScreen() { const s = screenPos(self.pos.x, 0.9, self.pos.z); return { x: Math.round(s.x), y: Math.round(s.y) }; },
  get reaction() { return reaction ? { id: reaction.id, kind: reaction.kind, t: Math.round(reaction.t * 10) / 10 } : null; },
  get zoom() { return Math.round(viewHeight * 10) / 10; },
  get pose() {
    const p = worldBits.player;
    if (!p || !p.userData.anim) return null;
    const r = p.userData.anim;
    return {
      bodyY: Math.round(r.body.position.y * 100) / 100,
      bodyRX: Math.round(r.body.rotation.x * 100) / 100,
      legScale: Math.round(r.legs[0].scale.y * 100) / 100,
      armX: Math.round(r.arms[0].rotation.x * 100) / 100,
    };
  },
  get water() {
    if (!waterFx) return null;
    const d = waterFx.drops[0].position;
    const can = new THREE.Vector3();
    if (worldBits.player && worldBits.player.userData.anim) worldBits.player.userData.anim.can.getWorldPosition(can);
    return { group: waterFx.group.visible, drop: [Math.round(d.x * 10) / 10, Math.round(d.y * 10) / 10, Math.round(d.z * 10) / 10], stream: waterFx.stream.visible, can: [Math.round(can.x * 10) / 10, Math.round(can.y * 10) / 10, Math.round(can.z * 10) / 10], target: playerAction.target ? [playerAction.target.x, playerAction.target.y, playerAction.target.z] : null };
  },
  get prompts() { return view ? interactables().map((i) => i.kind + ":" + i.label) : []; },
};

// keep the look cache fresh so the creator shows what you last wore
setInterval(() => {
  if (view && view.ready) {
    localStorage.setItem(LAST_VIEW, JSON.stringify({ look: view.look, name: view.name }));
    if (mode === "world") draft.look = view.look;
  }
}, 5000);
