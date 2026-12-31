"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer } from "@react-three/drei";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { FontLoader } from "three/examples/jsm/loaders/FontLoader.js";
import { TextGeometry } from "three/examples/jsm/geometries/TextGeometry.js";
import { PODIUM_DIGITS } from "./podium-digits";
import type { OrbState } from "@/components/ui/thinking-orb";

export type MascotPose = "idle" | "wave" | "point" | "think" | "celebrate";
export type MascotEmotion = "neutral" | "happy" | "angry" | "sad" | "surprised" | "thinking" | "sleepy" | "laugh";
/** What Syncro wears for the season: nothing, Santa's hat and beard, or a reindeer costume. */
export type MascotOutfit = "none" | "santa" | "reindeer" | "tree" | "elf" | "snowman" | "podium1" | "podium2" | "podium3" | "podium4";
/** What the podium Nubi is doing, for the speech bubbles of the app */
export type PodiumCue = "prank-up" | "prank-up-laugh" | "prank-down" | "prank-down-laugh" | "done";

/* ------------------------------------------------------------------------------------------------
 * Pointer: one window listener shared by every mascot on the page, so the eyes can follow the user.
 * --------------------------------------------------------------------------------------------- */
const pointer = { x: 0, y: 0, at: 0 };
let listening = false;
function trackPointer() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener(
    "pointermove",
    (e) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.at = performance.now();
    },
    { passive: true },
  );
}

/* ------------------------------------------------------------------------------------------------
 * How each emotion looks. The skin keeps its glaze; the colour is only a soft, see-through tint.
 * --------------------------------------------------------------------------------------------- */
type Look = {
  tint: string; // colour mixed into the white skin
  mix: number; // how much of it (low, so it stays glazed white)
  bead: [number, number]; // eye bead scale (width, height)
  arc: number; // happy "bridge" eyes ∩ (0–1)
  brow: number; // brows (0–1)
  browSlant: number; // >0 angry (inner ends down), <0 sad (inner ends up)
  lookY: number; // where the eyes rest vertically (- up, + down)
  headTilt: number;
};
const LOOKS: Record<MascotEmotion, Look> = {
  neutral: { tint: "#ffffff", mix: 0, bead: [1, 1], arc: 0, brow: 0, browSlant: 0, lookY: 0, headTilt: 0 },
  happy: { tint: "#ffb08a", mix: 0.32, bead: [1, 1], arc: 1, brow: 0, browSlant: 0, lookY: 0, headTilt: 0.06 },
  angry: { tint: "#ff6f61", mix: 0.34, bead: [1.05, 0.72], arc: 0, brow: 1, browSlant: 0.5, lookY: 0.05, headTilt: 0 },
  sad: { tint: "#8fb6ff", mix: 0.32, bead: [0.95, 0.9], arc: 0, brow: 1, browSlant: -0.38, lookY: 0.35, headTilt: -0.1 },
  surprised: { tint: "#ffe07a", mix: 0.3, bead: [1.28, 1.32], arc: 0, brow: 0, browSlant: 0, lookY: -0.1, headTilt: 0 },
  thinking: { tint: "#c3adff", mix: 0.3, bead: [1, 0.7], arc: 0, brow: 0, browSlant: 0, lookY: -0.55, headTilt: -0.14 },
  sleepy: { tint: "#aebcd3", mix: 0.24, bead: [1.05, 0.14], arc: 0, brow: 0, browSlant: 0, lookY: 0.25, headTilt: 0.12 },
  // Laughing at its own prank: squinted eyes that turn a glossy blue
  laugh: { tint: "#ffb300", mix: 0.92, bead: [1, 1], arc: 1, brow: 0, browSlant: 0, lookY: 0, headTilt: 0.1 },
};

/* ------------------------------------------------------------------------------------------------
 * Syncro Credit level podium (2 · 1 · 3 · 4): every client starts at 4 and climbs to 1, the top.
 * Everything in "podium units": Nubi's head is ~2 wide, 1.9 tall.
 * --------------------------------------------------------------------------------------------- */
const STEP = {
  w: 1.95,
  d: 1.7,
  h: { 1: 1.3, 2: 0.98, 3: 0.7, 4: 0.44 } as Record<number, number>,
  x: { 2: -1.95, 1: 0, 3: 1.95, 4: 3.9 } as Record<number, number>,
};
const FLOOR = -1.75;
const HALF_H = 0.95; // half the head's height
const onStep = (n: number) => ({ x: STEP.x[n], y: FLOOR + STEP.h[n] + HALF_H });
const podiumLevel = (o: MascotOutfit | undefined) => (o && o.startsWith("podium") ? Number(o.slice(6)) : 0);

function podiumSteps() {
  const font = new FontLoader().parse(PODIUM_DIGITS);
  return [2, 1, 3, 4].map((n) => {
    const h = STEP.h[n];
    const size = Math.min(0.7, h * 0.62);
    const digit = new TextGeometry(String(n), { font, size, depth: 0.08, curveSegments: 12, bevelEnabled: true, bevelThickness: 0.022, bevelSize: 0.016, bevelSegments: 6 });
    digit.center();
    return { n, h, x: STEP.x[n], block: new RoundedBoxGeometry(STEP.w, h, STEP.d, 6, 0.07), digit };
  });
}

/** One piece of the podium choreography */
type Seg =
  | { k: "jump"; to: { x: number; y: number }; dur: number; peak: number }
  | { k: "roll"; toX: number; speed: number }
  | { k: "warp"; x: number }
  | { k: "wait"; dur: number }
  | { k: "laugh"; dur: number }
  | { k: "puff" }
  | { k: "appear"; at: { x: number; y: number } }
  | { k: "step4"; on: boolean }
  | { k: "cue"; cue: PodiumCue }
  | { k: "hop"; h: number; dur: number; spin?: boolean }
  | { k: "lean"; dir: 1 | -1; dur: number }
  | { k: "mood"; m: MascotEmotion; dur: number };

const POSE_EMOTION: Record<MascotPose, MascotEmotion> = { idle: "neutral", wave: "happy", celebrate: "happy", think: "thinking", point: "neutral" };

/* ------------------------------------------------------------------------------------------------
 * Head geometry: a slightly squashed glazed sphere with two black bead eyes set into its surface.
 * --------------------------------------------------------------------------------------------- */
const HEAD = { r: 1, scale: [1.06, 0.95, 1] as [number, number, number], eyeR: 0.15, eyeYaw: 0.32, eyePitch: 0.12 };

function eyePlacement(side: -1 | 1) {
  const [sx, sy, sz] = HEAD.scale;
  const a = HEAD.eyeYaw * side;
  const b = HEAD.eyePitch;
  const pos = new THREE.Vector3(sx * Math.sin(a) * Math.cos(b), sy * Math.sin(b), sz * Math.cos(a) * Math.cos(b)).multiplyScalar(HEAD.r);
  // Normal of the ellipsoid at that point: the eye faces outwards and sinks a little into the skin
  const normal = new THREE.Vector3(pos.x / (sx * sx), pos.y / (sy * sy), pos.z / (sz * sz)).normalize();
  pos.addScaledVector(normal, -HEAD.eyeR * 0.35);
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
  return { pos, quat };
}

/**
 * A Santa hat that isn't a straight cone: soft folds in the fabric and a tip that droops to one side
 * under its own weight. Built from a cylinder whose vertices are bent and rippled.
 */
function santaHatGeometry() {
  const H = 1.4;
  const g = new THREE.CylinderGeometry(0.07, 0.84, H, 96, 64, true);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const h = (v.y + H / 2) / H; // 0 at the brim, 1 at the tip
    const a = Math.atan2(v.z, v.x);
    // Folds: a few soft wrinkles that grow towards the tip, and a little dent where it bends
    const fold = 1 + h * (0.06 * Math.sin(a * 5 + h * 7) + 0.035 * Math.sin(a * 9 - h * 4)) - 0.08 * Math.exp(-((h - 0.62) ** 2) / 0.01) * Math.max(0, Math.cos(a));
    v.x *= fold;
    v.z *= fold;
    // Droop: the top half falls to the side and down
    const bend = Math.max(0, h - 0.35) / 0.65;
    v.x += 0.95 * bend * bend;
    v.y -= 0.72 * bend * bend * bend;
    pos.setXYZ(i, v.x, v.y + H / 2, v.z);
  }
  g.computeVertexNormals();
  return g;
}
/** Where the bent tip ends up (for the pompom). */
const HAT_TIP = new THREE.Vector3(0.95, 1.4 - 0.72, 0);

/**
 * A tube that thins towards its tip (antler beams and tines). The radius goes from r0 at the
 * start of the curve to r1 at the end.
 */
function taperedTube(points: THREE.Vector3[], r0: number, r1: number) {
  const curve = new THREE.CatmullRomCurve3(points);
  const seg = 64;
  const radial = 28;
  const g = new THREE.TubeGeometry(curve, seg, 1, radial, false);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const u = i / seg;
    const center = curve.getPointAt(u);
    // Chunky most of the way, thinning gently near the tip
    const r = r0 + (r1 - r0) * Math.pow(u, 1.4);
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      v.fromBufferAttribute(pos, k).sub(center).multiplyScalar(r).add(center);
      pos.setXYZ(k, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return { geometry: g, tip: curve.getPointAt(1), base: curve.getPointAt(0), r0, r1 };
}

/**
 * One reindeer antler (the right one; the left is mirrored), soft and rounded like a plush toy:
 * a chunky curved beam and four rounded tines, all curves, no corners or straight runs.
 * Every tine starts inside the beam and ends in a round tip, so the joints look moulded in one piece.
 */
function antlerParts() {
  const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  return [
    // Main beam: thick, rises leaning out and curls back up at the top
    taperedTube([P(0, -0.05, 0), P(0.06, 0.28, 0.01), P(0.17, 0.62, -0.01), P(0.2, 0.96, -0.03), P(0.12, 1.3, -0.03)], 0.17, 0.12),
    // Low tine: long, almost flat outwards, lifting at the end like a finger
    taperedTube([P(0.07, 0.22, 0.01), P(0.3, 0.24, 0.03), P(0.52, 0.3, 0.04), P(0.68, 0.46, 0.04)], 0.13, 0.1),
    // Inner tine: towards the middle, then up
    taperedTube([P(0.09, 0.42, 0.01), P(-0.06, 0.55, 0.03), P(-0.16, 0.72, 0.04), P(-0.17, 0.9, 0.03)], 0.12, 0.095),
    // Middle tine: outwards and up, well apart from the low one
    taperedTube([P(0.17, 0.66, -0.01), P(0.38, 0.74, 0), P(0.56, 0.88, 0.01), P(0.64, 1.06, 0.01)], 0.12, 0.095),
    // Upper tine: short, up and a bit out
    taperedTube([P(0.2, 0.98, -0.03), P(0.33, 1.07, -0.02), P(0.42, 1.2, -0.01), P(0.44, 1.34, -0.01)], 0.11, 0.09),
  ];
}

/**
 * Syncro as a star: a five-pointed star with soft rounded points, thick and fully bevelled so every
 * edge is round. Same glazed white as the sphere; it faces the camera.
 */
function starGeometry() {
  const shape = new THREE.Shape();
  const outer = 1;
  const inner = 0.5;
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? outer : inner;
    pts.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r));
  }
  // Round every corner: walk the outline and bend through each vertex with a curve
  const round = (i: number) => (i % 2 === 0 ? 0.32 : 0.22);
  const at = (i: number) => pts[(i + 10) % 10];
  const toward = (from: THREE.Vector2, to: THREE.Vector2, f: number) => from.clone().lerp(to, f);
  shape.moveTo(...(toward(at(0), at(1), round(0)).toArray() as [number, number]));
  for (let i = 1; i <= 10; i++) {
    const v = at(i);
    const a = toward(v, at(i - 1), round(i));
    const b = toward(v, at(i + 1), round(i));
    shape.lineTo(a.x, a.y);
    shape.quadraticCurveTo(v.x, v.y, b.x, b.y);
  }
  const depth = 0.34;
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.14, bevelSegments: 14, curveSegments: 28 });
  g.translate(0, 0, -depth / 2);
  g.computeVertexNormals();
  return g;
}
/**
 * An elf hat: tall and slim, its tip curls backwards like a little wave. Same bent-cylinder idea
 * as the Santa hat, with soft folds.
 */
function elfHatGeometry() {
  const H = 1.7;
  const g = new THREE.CylinderGeometry(0.06, 0.82, H, 96, 80, true);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const h = (v.y + H / 2) / H;
    const a = Math.atan2(v.z, v.x);
    const fold = 1 + h * 0.05 * Math.sin(a * 6 + h * 9);
    v.x *= fold;
    v.z *= fold;
    // Upper part falls to the side and its tip turns back up a little (a soft wave)
    const bend = Math.max(0, h - 0.4) / 0.6;
    v.x += 0.95 * bend * bend;
    v.y -= 0.7 * bend * bend * bend - 0.18 * Math.max(0, bend - 0.75) * 4 * bend;
    pos.setXYZ(i, v.x, v.y + H / 2, v.z);
  }
  g.computeVertexNormals();
  return g;
}
/** Where the curled tip of the elf hat ends (for the bell). */
const ELF_TIP = new THREE.Vector3(0.95, 1.7 - 0.7 + 0.18, 0);

/** A pointy elf ear: a flattened teardrop whose top narrows to a point. */
function elfEarGeometry() {
  const g = new THREE.SphereGeometry(1, 48, 36);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const up = Math.max(0, v.y);
    const narrow = 1 - up * up * 0.9;
    v.x *= narrow;
    v.z *= narrow;
    v.y *= v.y > 0 ? 1.35 : 0.8;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * One loose end of the snowman's scarf: a soft, flat strip of fabric with round edges that hangs
 * from the knot, hugging the body as it falls and waving a little. Its top is at the origin.
 */
function scarfEndGeometry(length: number, width: number, sway: number) {
  const g = new RoundedBoxGeometry(width, length, 0.07, 6, 0.03);
  g.translate(0, -length / 2, 0);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const k = THREE.MathUtils.clamp(-v.y / length, 0, 1); // 0 at the knot, 1 at the bottom
    // Hugs the body: comes forward a little and then follows the curve back in
    v.z += 0.09 * Math.sin(k * Math.PI * 0.75);
    // A soft wave and a slight slant outwards
    v.x += sway * k + 0.025 * Math.sin(k * Math.PI * 2.2);
    // The fabric widens a touch towards the end
    v.x *= 1 + 0.12 * k;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/** How far the star's front face is from its centre (for the eyes). */
const STAR_FACE = 0.34 / 2 + 0.2;

/** One soft tier of the tree: a rounded skirt that narrows to the next tier. */
function treeTier(bottom: number, top: number, R: number, r: number) {
  const P = (x: number, y: number) => new THREE.Vector2(x, y);
  const curve = new THREE.SplineCurve([P(0.001, bottom + 0.03), P(R * 0.78, bottom), P(R, bottom + 0.07), P(R * 0.86, bottom + (top - bottom) * 0.28), P((R + r) / 2, bottom + (top - bottom) * 0.62), P(r, top)]);
  const g = new THREE.LatheGeometry(curve.getPoints(48), 72);
  g.computeVertexNormals();
  return g;
}

/** The Christmas tree under the star: three glazed tiers, shiny baubles and a trunk. */
function treeParts() {
  const tiers = [
    { geometry: treeTier(-0.92, -0.18, 0.92, 0.28), bottom: -0.92, top: -0.18, R: 0.92, r: 0.28 },
    { geometry: treeTier(-0.42, 0.18, 0.74, 0.22), bottom: -0.42, top: 0.18, R: 0.74, r: 0.22 },
    { geometry: treeTier(-0.06, 0.62, 0.56, 0.02), bottom: -0.06, top: 0.62, R: 0.56, r: 0.02 },
  ];
  const colors = ["#e3262d", "#f4c430", "#2f6fe0", "#e3262d", "#f4c430", "#c9d3dc", "#2f6fe0", "#e3262d", "#f4c430", "#c9d3dc", "#e3262d"];
  const baubles: { pos: THREE.Vector3; color: string; r: number }[] = [];
  const spots = [
    [0, 0.25, -0.5], [0, 0.32, 0.15], [0, 0.3, 0.75],
    [1, 0.3, -0.35], [1, 0.36, 0.35], [1, 0.25, 0.95],
    [2, 0.3, -0.25], [2, 0.42, 0.35],
    [0, 0.5, 0.45], [1, 0.55, -0.05], [0, 0.1, 1.3],
  ];
  spots.forEach(([ti, f, a], i) => {
    const t = tiers[ti];
    const y = t.bottom + (t.top - t.bottom) * f;
    const rad = (t.R * 0.92 + (t.r - t.R * 0.92) * f) + 0.02;
    // Angle around the trunk; 0 faces the camera
    baubles.push({ pos: new THREE.Vector3(Math.sin(a) * rad, y, Math.cos(a) * rad), color: colors[i % colors.length], r: ti === 2 ? 0.075 : 0.095 });
  });
  return { tiers, baubles };
}

type EyeParts = { bead: THREE.Mesh | null; arc: THREE.Mesh | null; brow: THREE.Mesh | null };

const ORB_PALETTES: Record<string, { base: string; glow: string; shell: string }> = {
  idle: { base: "#93c5fd", glow: "#38bdf8", shell: "#eef6ff" },
  reasoning: { base: "#c4b5fd", glow: "#8b5cf6", shell: "#f2edff" },
  searching: { base: "#67e8f9", glow: "#06b6d4", shell: "#e8fbff" },
  working: { base: "#fdba74", glow: "#f97316", shell: "#fff2e6" },
  using: { base: "#6ee7b7", glow: "#10b981", shell: "#ecfdf5" },
  compacting: { base: "#fcd34d", glow: "#f59e0b", shell: "#fffbeb" },
  waiting: { base: "#a5b4fc", glow: "#6366f1", shell: "#eef2ff" },
  retrying: { base: "#fda4af", glow: "#f43f5e", shell: "#fff1f2" },
};

function Head({ emotion, pose, still, anchor, poke, outfit, timeline, noSleep, onCue, follow, lookAt, orbState, gazeOverride, lowPower = false }: { emotion?: MascotEmotion; pose: MascotPose; still: boolean; noSleep?: boolean; onCue?: (c: PodiumCue) => void; follow?: React.RefObject<HTMLDivElement | null>; lookAt?: React.RefObject<HTMLElement | null>; anchor: React.RefObject<HTMLDivElement | null>; poke: React.RefObject<number>; outfit: MascotOutfit; timeline?: number; orbState?: OrbState | null; gazeOverride?: { x: number; y: number } | null; lowPower?: boolean }) {
  // "Polished skin": white glazed ceramic with a clear coat; on low-power Core i3 / Windows GPUs
  // drop clearcoat double-pass so WebGL runs crisp without saturating integrated graphics.
  const mat = useMemo(
    () => ({
      skin: lowPower
        ? new THREE.MeshStandardMaterial({ color: "#fbfcfd", roughness: 0.14, metalness: 0.04, emissive: "#000000" })
        : new THREE.MeshPhysicalMaterial({ color: "#fbfcfd", roughness: 0.1, metalness: 0.02, clearcoat: 1, clearcoatRoughness: 0.02, reflectivity: 0.85, ior: 1.48, emissive: "#000000" }),
      orbBack: new THREE.MeshStandardMaterial({ color: "#ffffff", emissive: "#eef6ff", emissiveIntensity: 0.42, roughness: 0.2, transparent: true, opacity: 0.36, side: THREE.BackSide, depthWrite: false }),
      orbDots: new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: false }),
      eye: lowPower
        ? new THREE.MeshStandardMaterial({ color: "#050506", roughness: 0.08, metalness: 0.15 })
        : new THREE.MeshPhysicalMaterial({ color: "#050506", roughness: 0.04, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.01 }),
      // Christmas: glazed red hat, white trim and a soft white beard
      hat: new THREE.MeshPhysicalMaterial({ color: "#c81e24", roughness: 0.32, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06, sheen: 0.6, sheenRoughness: 0.4, sheenColor: new THREE.Color("#ff6b6b"), side: THREE.DoubleSide }),
      fluff: new THREE.MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.55, clearcoat: 0.5, clearcoatRoughness: 0.25, sheen: 1, sheenRoughness: 0.6, sheenColor: new THREE.Color("#ffffff") }),
      // Reindeer: a round, lacquered red nose that glows a little, and glazed caramel antlers
      nose: new THREE.MeshPhysicalMaterial({ color: "#e0141c", roughness: 0.08, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02, emissive: "#ff1a1a", emissiveIntensity: 0.18 }),
      antler: new THREE.MeshPhysicalMaterial({ color: "#8a5530", roughness: 0.14, metalness: 0.04, clearcoat: 1, clearcoatRoughness: 0.03, sheen: 0.3, sheenColor: new THREE.Color("#ffcf9e") }),
      ear: new THREE.MeshPhysicalMaterial({ color: "#c58a52", roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 }),
      earInner: new THREE.MeshPhysicalMaterial({ color: "#f3c9a6", roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08 }),
      // Elf: glazed green hat with a red band, light-green points, a gold bell and rosy cheeks
      elfHat: new THREE.MeshPhysicalMaterial({ color: "#07692c", roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.04, sheen: 0.4, sheenColor: new THREE.Color("#9dffbf"), side: THREE.DoubleSide }),
      elfBand: new THREE.MeshPhysicalMaterial({ color: "#d4202a", roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.03 }),
      elfPoint: new THREE.MeshPhysicalMaterial({ color: "#2fae4f", roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.03 }),
      bell: new THREE.MeshPhysicalMaterial({ color: "#f2b81d", roughness: 0.1, metalness: 0.75, clearcoat: 1, clearcoatRoughness: 0.02 }),
      elfEarInner: new THREE.MeshPhysicalMaterial({ color: "#ffc4cc", roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 }),
      // Snowman: glossy twig arms, coal buttons, red scarf, carrot nose, black top hat
      twig: new THREE.MeshPhysicalMaterial({ color: "#6b4226", roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.04 }),
      coal: new THREE.MeshPhysicalMaterial({ color: "#111214", roughness: 0.08, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.02 }),
      scarf: new THREE.MeshPhysicalMaterial({ color: "#d2232c", roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.06, sheen: 0.5, sheenColor: new THREE.Color("#ff9a9a") }),
      carrot: new THREE.MeshPhysicalMaterial({ color: "#f07a12", roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.03 }),
      topHat: new THREE.MeshPhysicalMaterial({ color: "#16171a", roughness: 0.1, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.02 }),
      blush: new THREE.MeshPhysicalMaterial({ color: "#ff8fa3", roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.1, transparent: true, opacity: 0.55, depthWrite: false }),
      // Tree: Syncro as a star (same white glaze, it turns yellow on top), glazed green tiers
      star: new THREE.MeshPhysicalMaterial({ color: "#fbfcfd", roughness: 0.12, metalness: 0.02, clearcoat: 1, clearcoatRoughness: 0.03, emissive: "#000000" }),
      pine: new THREE.MeshPhysicalMaterial({ color: "#0e6633", roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05, sheen: 0.3, sheenColor: new THREE.Color("#8fffb8") }),
      trunk: new THREE.MeshPhysicalMaterial({ color: "#7a4a28", roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.06 }),
      // Level podium: the very same lacquer as the head; numbers in glossy Syncro orange
      podium: new THREE.MeshPhysicalMaterial({ color: "#fbfcfd", roughness: 0.12, metalness: 0.02, clearcoat: 1, clearcoatRoughness: 0.03, reflectivity: 0.5 }),
      podiumDigit: new THREE.MeshPhysicalMaterial({ color: "#e8541f", roughness: 0.1, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02, reflectivity: 0.55 }),
      puff: new THREE.MeshPhysicalMaterial({ color: "#fbfcfd", roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.1, transparent: true, opacity: 1, depthWrite: false }),
    }),
    [lowPower],
  );
  useEffect(() => () => { Object.values(mat).forEach((m) => m.dispose()); }, [mat]);
  const level = podiumLevel(outfit);
  const hatGeometry = useMemo(() => (outfit === "santa" ? santaHatGeometry() : null), [outfit]);
  useEffect(() => () => { hatGeometry?.dispose(); }, [hatGeometry]);
  const antler = useMemo(() => (outfit === "reindeer" ? antlerParts() : null), [outfit]);
  useEffect(() => () => { antler?.forEach((a) => a.geometry.dispose()); }, [antler]);
  const frame = useRef<THREE.Group>(null);
  const hat = useRef<THREE.Group>(null);
  const beard = useRef<THREE.Group>(null);
  const reindeer = useRef<THREE.Group>(null);
  const elf = useRef<THREE.Group>(null);
  const elfHat = useRef<THREE.Group>(null);
  // ── Podium ──
  const podium = useRef<THREE.Group>(null);
  const actor = useRef<THREE.Group>(null);
  const puffs = useRef<(THREE.Mesh | null)[]>([]);
  const steps = useMemo(() => (level > 0 ? podiumSteps() : []), [level]);
  useEffect(() => () => steps.forEach((p) => { p.block.dispose(); p.digit.dispose(); }), [steps]);
  const puffDirs = useMemo(() => (level > 0 ? Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2 + Math.random() * 0.4;
    return new THREE.Vector3(Math.cos(a), Math.sin(a) * 0.8 + 0.25, (Math.random() - 0.5) * 0.6);
  }) : []), [level]);
  const followV = useMemo(() => new THREE.Vector3(), []);
  const cueRef = useRef(onCue);
  cueRef.current = onCue;
  const gazeOverrideRef = useRef(gazeOverride);
  gazeOverrideRef.current = gazeOverride;
  const act = useRef({
    level: 0, x: 0, y: 0, rot: 0, queue: [] as Seg[], seg: null as Seg | null, t0: 0,
    from: { x: 0, y: 0, rot: 0 }, rotTo: 0, land: -10, laughUntil: 0, puffAt: -10, gone: false, appearAt: -10,
    spinNext: false, nextAction: 0, nextIdle: 0, lastShow: "", lastPoke: 0,
    crouchAt: 0, landPower: 0.3, leanRot: 0, lookX: null as number | null, wide: 0, wideOn: false,
  });
  const elfHatGeo = useMemo(() => (outfit === "elf" ? elfHatGeometry() : null), [outfit]);
  const elfEarGeo = useMemo(() => (outfit === "elf" ? elfEarGeometry() : null), [outfit]);
  useEffect(() => () => { elfHatGeo?.dispose(); elfEarGeo?.dispose(); }, [elfHatGeo, elfEarGeo]);
  const star = useMemo(() => (outfit === "tree" ? starGeometry() : null), [outfit]);
  useEffect(() => () => { star?.dispose(); }, [star]);
  const tree = useMemo(() => (outfit === "tree" ? treeParts() : null), [outfit]);
  useEffect(() => () => { tree?.tiers.forEach((t) => t.geometry.dispose()); }, [tree]);
  const baubleMats = useMemo(
    () => (tree ? tree.baubles.map((b) => new THREE.MeshPhysicalMaterial({ color: b.color, roughness: 0.06, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.02 })) : []),
    [tree],
  );
  useEffect(() => () => baubleMats.forEach((m) => m.dispose()), [baubleMats]);
  const perch = useRef<THREE.Group>(null);
  const sphere = useRef<THREE.Mesh>(null);
  const starMesh = useRef<THREE.Mesh>(null);
  const treeGroup = useRef<THREE.Group>(null);
  const treeTime = useRef(0);
  const snowTime = useRef(0);
  const snowMid = useRef<THREE.Mesh>(null);
  const snowBottom = useRef<THREE.Mesh>(null);
  const snowArms = useRef<(THREE.Group | null)[]>([]);
  const snowButtons = useRef<(THREE.Mesh | null)[]>([]);
  const snowScarf = useRef<THREE.Group>(null);
  const snowNose = useRef<THREE.Group>(null);
  const snowHat = useRef<THREE.Group>(null);
  const twig = useMemo(() => {
    if (outfit !== "snowman") return null;
    const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    // One arm (the right one; the left is mirrored): a curved branch with two little twigs
    return [
      taperedTube([P(0, 0, 0), P(0.28, 0.08, 0.02), P(0.55, 0.22, 0.03), P(0.8, 0.42, 0.02)], 0.055, 0.03),
      taperedTube([P(0.5, 0.19, 0.03), P(0.6, 0.34, 0.05), P(0.64, 0.48, 0.05)], 0.035, 0.022),
      taperedTube([P(0.68, 0.32, 0.02), P(0.84, 0.32, 0.03), P(0.96, 0.37, 0.03)], 0.03, 0.02),
    ];
  }, [outfit]);
  useEffect(() => () => { twig?.forEach((t) => t.geometry.dispose()); }, [twig]);
  const scarfEnds = useMemo(
    () => (outfit === "snowman" ? [scarfEndGeometry(0.46, 0.21, 0.05), scarfEndGeometry(0.32, 0.19, 0.11)] : null),
    [outfit],
  );
  useEffect(() => () => { scarfEnds?.forEach((g) => g.dispose()); }, [scarfEnds]);
  // Body layout (in the frame, before it is scaled): middle and bottom snowballs
  const SNOW = { mid: { y: 0.3, r: 0.56, sy: 0.8 }, bottom: { y: -0.6, r: 0.78, sy: 0.86 } };
  const buttonSpots = useMemo(() => [0.5, 0.31, 0.12].map((y) => {
    const dy = (y - SNOW.mid.y) / (SNOW.mid.r * SNOW.mid.sy);
    return new THREE.Vector3(0, y, Math.sqrt(Math.max(0, 1 - dy * dy)) * SNOW.mid.r * 0.98);
  }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const yellow = useMemo(() => new THREE.Color("#ffbf00"), []);

  const root = useRef<THREE.Group>(null);
  const orbCore = useRef<THREE.Group>(null);
  const orbDotsRef = useRef<THREE.InstancedMesh>(null);
  const orbBackRef = useRef<THREE.Mesh>(null);
  const orbPts = useMemo(() => {
    const count = 160;
    const golden = Math.PI * (3 - Math.sqrt(5));
    const arr: THREE.Vector3[] = [];
    for (let i = 0; i < count; i++) {
      const y = 1 - ((i + 0.5) / count) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const th = i * golden;
      arr.push(new THREE.Vector3(Math.cos(th) * r, y, Math.sin(th) * r));
    }
    return arr;
  }, []);
  const orbDummy = useMemo(() => new THREE.Object3D(), []);
  const orbColorA = useMemo(() => new THREE.Color(), []);
  const orbColorB = useMemo(() => new THREE.Color(), []);
  const orbColorTmp = useMemo(() => new THREE.Color(), []);
  const orbVecA = useMemo(() => new THREE.Vector3(), []);
  const orbVecB = useMemo(() => new THREE.Vector3(), []);
  const orbAxis = useMemo(() => new THREE.Vector3(-0.22, 0.84, 0.49).normalize(), []);
  const head = useRef<THREE.Group>(null);
  const eyes = useRef<THREE.Group>(null);
  const parts = useRef<EyeParts[]>([{ bead: null, arc: null, brow: null }, { bead: null, arc: null, brow: null }]);
  const placement = useMemo(() => [eyePlacement(-1), eyePlacement(1)], []);

  const white = useMemo(() => new THREE.Color("#fbfcfd"), []);
  const tint = useMemo(() => new THREE.Color(), []);
  // Laughing eyes: a glossy blue
  const eyeBlueGlow = useMemo(() => new THREE.Color("#ffb300"), []);
  const brain = useRef({
    nextBlink: 1.2 + Math.random() * 2,
    blinkAt: -10,
    nextSaccade: 0.5,
    sx: 0,
    sy: 0,
    lx: 0,
    ly: 0,
    // a short mood now and then while idle (a happy squint, a curious look)
    mood: null as MascotEmotion | null,
    moodUntil: 0,
    nextMood: 8 + Math.random() * 10,
    lastPoke: 0,
    eyeBlue: 0,
    gx: 0,
    gy: 0,
    nextGaze: 0,
    cur: { mix: 0, bx: 1, by: 1, arc: 0, brow: 0, browSlant: 0, headTilt: 0 },
  });

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const b = brain.current;
    const ease = (speed: number) => 1 - Math.exp(-speed * Math.min(delta, 0.1));
    const now = performance.now();

    // ── What it feels ─────────────────────────────────────────────────────────────────────────
    const rect = anchor.current?.getBoundingClientRect();
    const pointerFresh = pointer.at > 0 && now - pointer.at < 6000;
    const hovered = !!rect && pointerFresh && pointer.x >= rect.left && pointer.x <= rect.right && pointer.y >= rect.top && pointer.y <= rect.bottom;
    const asleep = !noSleep && !still && pointer.at > 0 && now - pointer.at > 30000;
    if (poke.current && poke.current !== b.lastPoke) {
      b.lastPoke = poke.current;
      b.mood = "surprised";
      b.moodUntil = t + 0.7;
    }
    if (!still && !emotion && !b.mood && t > b.nextMood) {
      b.mood = Math.random() < 0.6 ? "happy" : "surprised";
      b.moodUntil = t + (b.mood === "happy" ? 1.6 : 0.6);
      b.nextMood = t + 12 + Math.random() * 14;
    }
    if (b.mood && t > b.moodUntil) b.mood = null;
    const laughing = level > 0 && t < act.current.laughUntil;
    const feeling: MascotEmotion = laughing ? "laugh" : emotion ?? b.mood ?? (asleep ? "sleepy" : hovered ? "happy" : POSE_EMOTION[pose]);
    const look = LOOKS[feeling];

    // ── Where it looks ────────────────────────────────────────────────────────────────────────
    let tx: number;
    let ty: number;
    const override = gazeOverrideRef.current;
    if (override) {
      tx = THREE.MathUtils.clamp(override.x, -1, 1);
      ty = THREE.MathUtils.clamp(override.y, -0.6, 1);
    } else if (rect && pointerFresh) {
      tx = THREE.MathUtils.clamp((pointer.x - (rect.left + rect.width / 2)) / 520, -1, 1);
      ty = THREE.MathUtils.clamp((pointer.y - (rect.top + rect.height * 0.45)) / 520, -1, 1);
    } else if (level || noSleep) {
      if (t > b.nextGaze) {
        const r = Math.random();
        const target = lookAt?.current?.getBoundingClientRect();
        if (target && rect && r < 0.3) {
          b.gx = THREE.MathUtils.clamp((target.left + target.width / 2 - (rect.left + rect.width / 2)) / 420, -1, 1);
          b.gy = THREE.MathUtils.clamp((target.top + target.height * 0.35 - (rect.top + rect.height * 0.45)) / 420, -0.6, 1);
          b.nextGaze = t + 1.2 + Math.random() * 2.4;
        } else if (r < 0.45) {
          b.gx = (Math.random() - 0.5) * 0.15; // back at you
          b.gy = 0;
          b.nextGaze = t + 0.8 + Math.random() * 2.6;
        } else {
          b.gx = (Math.random() * 2 - 1) * 0.85;
          b.gy = (Math.random() * 2 - 1) * 0.45;
          b.nextGaze = t + (Math.random() < 0.3 ? 0.3 + Math.random() * 0.5 : 1 + Math.random() * 3);
        }
      }
      tx = act.current.lookX ?? b.gx;
      ty = b.gy;
    } else {
      tx = Math.sin(t * 0.23) * 0.3;
      ty = Math.sin(t * 0.17) * 0.12;
    }
    if (!override) {
      if (feeling === "thinking") tx = 0.5;
      if (feeling === "sleepy" || still) tx = 0;
      ty = feeling === "thinking" || feeling === "sad" || feeling === "sleepy" ? look.lookY : ty + look.lookY;
    }
    const gazeSpeed = override ? 9 : 3;
    b.lx += (tx - b.lx) * ease(gazeSpeed);
    b.ly += (ty - b.ly) * ease(gazeSpeed);

    // Micro-saccades: tiny quick jumps of the eyes now and then
    if (!still && feeling !== "sleepy" && t > b.nextSaccade) {
      b.sx = (Math.random() - 0.5) * 0.07;
      b.sy = (Math.random() - 0.5) * 0.05;
      b.nextSaccade = t + 0.5 + Math.random() * 2.4;
    }

    // Natural blinking: random gaps, sometimes a double blink
    if (!still && t > b.nextBlink) {
      b.blinkAt = t;
      b.nextBlink = t + (Math.random() < 0.18 ? 0.3 : 2 + Math.random() * 4);
    }
    const p = (t - b.blinkAt) / 0.17;
    const open = p >= 0 && p <= 1 ? 1 - Math.sin(p * Math.PI) * 0.93 : 1;

    // ── Blend towards the look ────────────────────────────────────────────────────────────────
    const c = b.cur;
    const k = ease(9);
    c.bx += (look.bead[0] - c.bx) * k;
    c.by += (look.bead[1] - c.by) * k;
    c.arc += (look.arc - c.arc) * k;
    c.brow += (look.brow - c.brow) * k;
    c.browSlant += (look.browSlant - c.browSlant) * k;
    c.headTilt += (look.headTilt - c.headTilt) * ease(4);
    c.mix += (look.mix - c.mix) * ease(3);

    // Soft, see-through colour on the glaze: mixed into the base plus a faint inner glow.
    // The clear coat stays on top, so the reflections remain white and glossy.
    tint.set(look.tint);
    mat.skin.color.copy(white).lerp(tint, c.mix);
    mat.skin.emissive.copy(tint).multiplyScalar(c.mix * 0.18);
    // Laughing: a warm yellow glow inside the glaze (the clear coat keeps the white shine on top)
    b.eyeBlue = (b.eyeBlue ?? 0) + ((feeling === "laugh" ? 1 : 0) - (b.eyeBlue ?? 0)) * ease(4);
    if (b.eyeBlue > 0.001) mat.skin.emissive.lerp(eyeBlueGlow, b.eyeBlue * 0.38);

    parts.current.forEach((part, i) => {
      const side = i === 0 ? -1 : 1;
      const beadOn = 1 - c.arc;
      const slant = c.browSlant * side;
      if (part.bead) {
        part.bead.scale.set(Math.max(0.001, c.bx * beadOn), Math.max(0.001, 1.08 * c.by * open * beadOn), 0.62);
        part.bead.rotation.z = slant * 0.35;
        part.bead.visible = beadOn > 0.02;
      }
      if (part.arc) {
        part.arc.scale.setScalar(Math.max(0.001, c.arc));
        part.arc.visible = c.arc > 0.02;
      }
      if (part.brow) {
        const shake = feeling === "angry" && !still ? Math.sin(t * 22) * 0.012 : 0;
        part.brow.scale.setScalar(Math.max(0.001, c.brow));
        part.brow.rotation.z = Math.PI / 2 + slant;
        part.brow.position.y = HEAD.eyeR * (1.55 - Math.abs(c.browSlant) * 0.2) + shake;
        part.brow.visible = c.brow > 0.02;
      }
    });

    if (head.current) {
      head.current.rotation.y += (b.lx * 0.38 - head.current.rotation.y) * ease(5);
      head.current.rotation.x += (b.ly * 0.24 - head.current.rotation.x) * ease(5);
      head.current.rotation.z += (c.headTilt - b.lx * 0.05 - head.current.rotation.z) * ease(4);
    }
    if (eyes.current) {
      eyes.current.rotation.y += (b.lx * 0.14 + b.sx - eyes.current.rotation.y) * ease(22);
      eyes.current.rotation.x += (b.ly * 0.1 + b.sy - eyes.current.rotation.x) * ease(22);
    }

    // ── Christmas tree: sphere → star, the tree grows, the star climbs to the top and lights up ─
    // treeTime runs forward while the tree is on (and fast backwards when it goes away)
    const step = Math.min(delta, 0.1);
    if (timeline !== undefined) {
      treeTime.current = outfit === "tree" ? timeline : 0;
      snowTime.current = outfit === "snowman" ? timeline : 0;
    } else {
      treeTime.current = outfit === "tree" ? Math.min(4, treeTime.current + step) : Math.max(0, treeTime.current - step * 2.5);
      snowTime.current = outfit === "snowman" ? Math.min(4, snowTime.current + step) : Math.max(0, snowTime.current - step * 2.5);
    }
    const e = treeTime.current;
    const span = (from: number, len: number) => THREE.MathUtils.smoothstep(e, from, from + len);
    const backOut = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 + 2.4 * Math.pow(x - 1, 3) + 1.4 * Math.pow(x - 1, 2));
    const morph = span(0, 0.7);
    const grow = backOut(THREE.MathUtils.clamp((e - 0.7) / 1.1, 0, 1));
    const rise = span(0.8, 1.1);
    const light = span(1.9, 0.8);
    // The sphere melts away while the star blooms out of it, facing the camera (a little pop)
    const pop = morph < 1 ? Math.sin(morph * Math.PI) * 0.12 : 0;
    if (sphere.current) {
      const k = Math.max(0.001, 1 - THREE.MathUtils.smoothstep(morph, 0.25, 1));
      sphere.current.scale.set(HEAD.scale[0] * k, HEAD.scale[1] * k, HEAD.scale[2] * k);
      sphere.current.visible = k > 0.01;
    }
    if (starMesh.current) {
      starMesh.current.scale.setScalar(Math.max(0.001, THREE.MathUtils.smoothstep(morph, 0, 0.75) + pop));
      starMesh.current.visible = morph > 0.01;
      // A small wiggle while it changes shape, then a gentle sway once it shines
      starMesh.current.rotation.z = (1 - morph) * Math.sin(morph * Math.PI * 3) * 0.35 + (still ? 0 : Math.sin(t * 1.3) * 0.05 * light);
    }
    if (eyes.current) {
      // The eyes settle on the star's flat face
      const shrink = 1 - morph * 0.2;
      const eyeZ = placement[0].pos.z * shrink;
      eyes.current.position.z = -morph * (eyeZ - (STAR_FACE + 0.02));
      eyes.current.position.y = -morph * 0.03;
      eyes.current.scale.setScalar(shrink);
    }
    // ── Snowman: two snowballs grow under the head, then arms, buttons, scarf, nose and top hat ─
    const sn = snowTime.current;
    const sspan = (from: number, len: number) => THREE.MathUtils.smoothstep(sn, from, from + len);
    const sback = (from: number, len: number) => backOut(THREE.MathUtils.clamp((sn - from) / len, 0, 1));
    const headUp = sspan(0, 1.1);
    const popIn = (m: THREE.Object3D | null | undefined, k: number, base: [number, number, number] = [1, 1, 1]) => {
      if (!m) return;
      m.scale.set(Math.max(0.001, k * base[0]), Math.max(0.001, k * base[1]), Math.max(0.001, k * base[2]));
      m.visible = k > 0.01;
    };
    popIn(snowMid.current, sback(0.1, 0.7), [1, SNOW.mid.sy, 1]);
    popIn(snowBottom.current, sback(0.85, 0.75), [1, SNOW.bottom.sy, 1]);
    snowArms.current.forEach((a) => popIn(a, sback(1.3, 0.55)));
    snowButtons.current.forEach((b, i) => popIn(b, sback(1.6 + i * 0.15, 0.35)));
    popIn(snowScarf.current, sback(2.0, 0.45));
    popIn(snowNose.current, sback(2.25, 0.4));
    if (snowHat.current) {
      // The hat drops in from above and bounces into place
      const drop = sback(2.45, 0.6);
      snowHat.current.visible = sn > 2.45;
      snowHat.current.position.y = 0.8 + (1 - drop) * 1.4;
      snowHat.current.scale.setScalar(sn > 2.45 ? 1 : 0.001);
    }

    if (perch.current) {
      perch.current.position.y = rise * 0.66 + headUp * 0.98;
      perch.current.scale.setScalar(1 - rise * 0.62 - headUp * 0.56);
    }
    if (treeGroup.current) {
      treeGroup.current.scale.set(Math.max(0.001, grow), Math.max(0.001, grow), Math.max(0.001, grow));
      treeGroup.current.visible = grow > 0.01;
    }
    // On top it lights up yellow, like the emotion tints, and twinkles softly
    const twinkle = still ? 0 : 0.5 + 0.5 * Math.sin(t * 3.1);
    mat.star.color.copy(mat.skin.color).lerp(yellow, light * 0.9);
    mat.star.emissive.copy(yellow).multiplyScalar(light * (0.3 + 0.15 * twinkle) + (1 - light) * c.mix * 0.18);

    // Season outfit: each piece pops in and out; the head shrinks a bit so hat or antlers fit
    const wear: [THREE.Group | null, boolean][] = [[hat.current, outfit === "santa"], [beard.current, outfit === "santa"], [reindeer.current, outfit === "reindeer"], [elf.current, outfit === "elf"]];
    for (const [g, on] of wear) {
      if (!g) continue;
      const next = g.scale.x + ((on ? 1 : 0) - g.scale.x) * ease(6);
      g.scale.setScalar(Math.max(0.001, next));
      g.visible = next > 0.02;
    }
    // The red nose glows softly, like a little light
    mat.nose.emissiveIntensity = outfit === "reindeer" && !still ? 0.16 + 0.12 * (0.5 + 0.5 * Math.sin(t * 2.6)) : 0.18;
    if (frame.current && !level) {
      // The head keeps its size with any outfit (the canvas has room around it for hats and
      // antlers); only the tall tree and snowman shrink a little so they fit whole
      const treeFit = THREE.MathUtils.smoothstep(e, 0.7, 1.8);
      const snowFit = THREE.MathUtils.smoothstep(sn, 0.1, 1.4);
      const target = 1 - treeFit * 0.05 - snowFit * 0.08;
      const sc = timeline !== undefined ? target : frame.current.scale.x + (target - frame.current.scale.x) * ease(6);
      frame.current.scale.setScalar(sc);
      frame.current.position.y = treeFit * 0.1 - snowFit * 0.12;
      if (hat.current) hat.current.rotation.z = -0.12 + (still ? 0 : Math.sin(t * 2.2) * 0.04);
      // The elf hat's curled tip swings a little, ringing its bell
      if (elfHat.current) elfHat.current.rotation.z = 0.1 + (still ? 0 : Math.sin(t * 2.6) * 0.05);
    }

    // ── Podium: where Nubi is and what it does — its own little decisions, never on a beat ──────
    if (level && frame.current) {
      const A = act.current;
      const rnd = (a: number, z: number) => a + Math.random() * (z - a);
      const vw = state.viewport.width / 1.7; // the box (the canvas reaches 35% past it on every side)
      const vh = state.viewport.height / 1.7;
      // the view opens a little to the right while Nubi plays on the floor beside the lowest step
      A.wide += ((A.wideOn ? 1 : 0) - A.wide) * ease(4);
      const centerX = (STEP.x[2] + STEP.x[4]) / 2 + 1.15 * A.wide;
      const contentW = 8.4 + 2.5 * A.wide;
      const contentH = 4.1;
      const sc = Math.min(vh * 1.04 / contentH, vw * 0.94 / contentW);
      frame.current.scale.setScalar(sc);
      frame.current.position.set(-centerX * sc, -(FLOOR + contentH / 2 - 0.2) * sc, 0);
      const halfW = state.viewport.width / 2 / sc;
      const offR = centerX + halfW + 1.4;
      const offL = centerX - halfW - 1.4;
      const home = onStep(level);
      const floorY = FLOOR + HALF_H;
      if (A.level !== level) {
        // first time, or the level changed: go (jump) to the new step
        if (!A.level) { A.x = home.x; A.y = home.y; } else A.queue = [{ k: "jump", to: home, dur: 1.2, peak: FLOOR + STEP.h[1] + HALF_H * 2 + 1.2 }];
        A.level = level;
        A.nextAction = t + rnd(7, 16);
        A.nextIdle = t + rnd(0.8, 2.5);
      }
      const jumpPeak = (a: { y: number }, z: { y: number }, extra: number) => Math.max(a.y, z.y) + extra;
      const highPeak = FLOOR + STEP.h[1] + HALF_H * 2 + 1.1;

      const tapped = poke.current && poke.current !== A.lastPoke;
      if (tapped) A.lastPoke = poke.current;
      const free = !still && !A.seg && !A.queue.length;
      if (free && (tapped || t > A.nextAction)) {
        // A bigger show, drawn by weight and never the same twice in a row
        const canUp = level >= 2;
        const pool: [string, number][] = [["walk", 3], ["twirl", 1], ["down", 2], ...(canUp ? [["up", 3] as [string, number]] : [])];
        const options = pool.filter(([k]) => k !== A.lastShow);
        let roll = Math.random() * options.reduce((a, [, w]) => a + w, 0);
        const pick = (options.find(([, w]) => (roll -= w) < 0) || options[0])[0];
        A.lastShow = pick;
        if (pick === "up") {
          const up = onStep(level - 1);
          A.queue = [
            { k: "mood", m: "surprised", dur: 0.9 },
            { k: "wait", dur: rnd(0.4, 1.2) },
            { k: "jump", to: up, dur: rnd(1.0, 1.3), peak: jumpPeak(home, up, rnd(1, 1.4)) },
            { k: "mood", m: "happy", dur: 1.6 },
            { k: "wait", dur: rnd(1, 2) },
            { k: "laugh", dur: rnd(2.2, 3.2) },
            { k: "wait", dur: rnd(0.2, 0.7) },
            { k: "jump", to: home, dur: rnd(0.95, 1.2), peak: jumpPeak(home, up, rnd(0.6, 1)) },
          ];
        } else if (pick === "down") {
          // drops below its level (or to the floor from the lowest step), laughs, and vanishes in a puff
          const below = level < 4 ? onStep(level + 1) : { x: STEP.x[4] + STEP.w / 2 + 1.15, y: floorY };
          A.queue = [
            { k: "mood", m: "thinking", dur: 1.3 },
            { k: "step4", on: level === 4 },
            { k: "wait", dur: rnd(0.6, 1.4) },
            { k: "jump", to: below, dur: rnd(1.0, 1.25), peak: jumpPeak(home, below, rnd(0.7, 1.1)) },
            { k: "mood", m: "surprised", dur: 0.8 },
            { k: "wait", dur: rnd(0.5, 1) },
            { k: "laugh", dur: rnd(2, 3) },
            { k: "puff" },
            { k: "wait", dur: rnd(0.5, 1.2) },
            { k: "appear", at: home },
            { k: "step4", on: false },
            { k: "mood", m: "happy", dur: 1.2 },
          ];
        } else if (pick === "twirl") {
          A.queue = [{ k: "hop", h: rnd(0.8, 1.15), dur: rnd(0.9, 1.15), spin: true }];
        } else {
          // off the podium, rolls out of the screen, back in from the other side and up again
          const side = level >= 3 ? (Math.random() < 0.7 ? 1 : -1) : Math.random() < 0.5 ? 1 : -1;
          const edgeR = STEP.x[4] + STEP.w / 2 + 1.25;
          const edgeL = STEP.x[2] - STEP.w / 2 - 1.25;
          const out = side > 0 ? edgeR : edgeL;
          const back = side > 0 ? edgeL : edgeR;
          A.queue = [
            { k: "jump", to: { x: out, y: floorY }, dur: rnd(1, 1.25), peak: jumpPeak(home, { y: floorY }, rnd(0.7, 1.1)) },
            { k: "wait", dur: rnd(0.15, 0.7) },
            { k: "roll", toX: side > 0 ? offR : offL, speed: rnd(2.1, 3.2) },
            { k: "wait", dur: rnd(0.6, 2.4) },
            { k: "warp", x: side > 0 ? offL : offR },
            { k: "roll", toX: back, speed: rnd(2.1, 3.2) },
            { k: "wait", dur: rnd(0.2, 0.9) },
            { k: "jump", to: home, dur: rnd(1.25, 1.5), peak: highPeak },
          ];
        }
        A.nextAction = t + (Math.random() < 0.25 ? rnd(6, 12) : rnd(14, 42));
        A.nextIdle = t + rnd(2, 5);
      } else if (free && t > A.nextIdle) {
        // Little things it decides on its own: a few hops (each different), a lean, a spin, or nothing
        const r = Math.random();
        if (r < 0.46) {
          const n = 1 + Math.floor(Math.random() * Math.random() * 5);
          const q: Seg[] = [];
          for (let i = 0; i < n; i++) {
            q.push({ k: "hop", h: rnd(0.14, 0.45), dur: rnd(0.4, 0.75) });
            if (Math.random() < 0.4) q.push({ k: "wait", dur: rnd(0.05, 0.55) });
          }
          A.queue = q;
        } else if (r < 0.64) {
          A.queue = [{ k: "lean", dir: Math.random() < 0.5 ? -1 : 1, dur: rnd(0.9, 2.2) }];
        } else if (r < 0.71) {
          A.queue = [{ k: "hop", h: rnd(0.75, 1.05), dur: rnd(0.85, 1.1), spin: true }];
        }
        A.nextIdle = t + (Math.random() < 0.3 ? rnd(0.4, 1.5) : rnd(1.8, 6.5));
      }

      // Run the current piece
      if (!A.seg && A.queue.length) {
        let next = A.queue.shift()!;
        if (next.k === "hop") {
          A.spinNext = !!next.spin;
          next = { k: "jump", to: { x: A.x, y: home.y }, dur: next.dur, peak: home.y + next.h };
        }
        A.seg = next;
        A.t0 = t;
        A.from = { x: A.x, y: A.y, rot: A.rot };
        if (next.k === "jump") {
          // crouch a moment before the take-off, then fly; it lands upright
          A.crouchAt = t;
          A.t0 = t + rnd(0.08, 0.16);
          A.landPower = Math.min(0.5, Math.max(0.24, 0.22 + (next.peak - next.to.y) * 0.14));
          const dx = next.to.x - A.x;
          const turns = Math.round(A.rot / (Math.PI * 2));
          if (A.spinNext) {
            A.spinNext = false;
            A.rotTo = (turns + (Math.random() < 0.5 ? 1 : -1)) * Math.PI * 2;
          } else if (Math.abs(dx) < 0.01) {
            A.rotTo = turns * Math.PI * 2;
          } else {
            const far = Math.abs(dx) > 2.5 ? 1 : 0;
            A.rotTo = (dx > 0 ? Math.floor(A.rot / (Math.PI * 2)) - far : Math.ceil(A.rot / (Math.PI * 2)) + far) * Math.PI * 2;
          }
        }
        if (next.k === "warp") { A.x = next.x; A.seg = null; }
        else if (next.k === "laugh") A.laughUntil = t + next.dur;
        else if (next.k === "puff") { A.puffAt = t; A.gone = true; }
        else if (next.k === "appear") { A.x = next.at.x; A.y = next.at.y; A.appearAt = t; A.gone = false; }
        else if (next.k === "mood") { b.mood = next.m; b.moodUntil = t + next.dur; A.seg = null; }
        else if (next.k === "step4") { A.wideOn = next.on; A.seg = null; }
        else if (next.k === "cue") A.seg = null;
      }
      const seg = A.seg;
      let stretch = 0;
      let crouch = 0;
      A.lookX = null;
      A.leanRot += (0 - A.leanRot) * ease(4);
      if (seg) {
        const el = t - A.t0;
        if (seg.k === "jump") {
          if (el < 0) {
            crouch = Math.sin(Math.min(1, (t - A.crouchAt) / Math.max(0.01, A.t0 - A.crouchAt)) * Math.PI / 2) * 0.24;
          } else {
            const u = Math.min(1, el / seg.dur);
            const cy = 2 * seg.peak - (A.from.y + seg.to.y) / 2; // quadratic curve through the peak
            const ux = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
            A.x = A.from.x + (seg.to.x - A.from.x) * (0.35 * u + 0.65 * ux);
            A.y = (1 - u) * (1 - u) * A.from.y + 2 * (1 - u) * u * cy + u * u * seg.to.y;
            A.rot = A.from.rot + (A.rotTo - A.from.rot) * (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
            // stretched while it moves fast (take-off and fall), round at the top
            stretch = Math.abs(1 - 2 * u) * 0.2;
            if (Math.abs(seg.to.x - A.from.x) > 0.2) A.lookX = Math.sign(seg.to.x - A.from.x) * 0.7;
            if (u >= 1) { A.seg = null; A.land = t; }
          }
        } else if (seg.k === "roll") {
          const dx = seg.toX - A.x;
          const stepX = Math.sign(dx) * Math.min(Math.abs(dx), seg.speed * Math.min(delta, 0.05));
          A.x += stepX;
          A.rot -= stepX / 0.98; // rolling: turns as much as it travels
          A.y = floorY + Math.abs(Math.sin(A.rot * 2)) * 0.02;
          A.lookX = Math.sign(dx) * 0.8;
          if (Math.abs(seg.toX - A.x) < 1e-3) A.seg = null;
        } else if (seg.k === "lean") {
          const u = Math.min(1, el / seg.dur);
          A.leanRot = seg.dir * 0.2 * Math.sin(u * Math.PI);
          A.lookX = seg.dir * 0.9 * Math.sin(u * Math.PI);
          if (u >= 1) A.seg = null;
        } else if (seg.k === "wait" || seg.k === "laugh") {
          if (el >= seg.dur) A.seg = null;
        } else if (seg.k === "puff") {
          if (el >= 0.45) A.seg = null;
        } else if (seg.k === "appear") {
          if (el >= 0.5) A.seg = null;
        }
      } else if (!A.gone) {
        A.y += (home.y - A.y) * ease(10);
      }

      // Jelly: it squashes on landing (harder the higher it fell) and wobbles back; keeps its volume
      const sl = t - A.land;
      let squash = sl >= 0 && sl < 1.1 ? Math.exp(-sl * 5) * Math.cos(sl * 13) * A.landPower : 0;
      squash = Math.max(squash, crouch);
      const shake = t < A.laughUntil ? Math.sin(t * 22) * 0.05 : 0;
      let size = 1;
      if (A.gone) size = Math.max(0.001, 1 - (t - A.puffAt) / 0.18);
      const ap = t - A.appearAt;
      if (!A.gone && ap >= 0 && ap < 0.5) size = Math.max(0.001, 1 + 2.4 * Math.pow(ap / 0.5 - 1, 3) + 1.4 * Math.pow(ap / 0.5 - 1, 2));
      if (actor.current) {
        const k = Math.max(0.35, 1 - squash + stretch);
        const sy = k * size;
        const sx = size / Math.sqrt(k);
        actor.current.scale.set(sx, sy, sx);
        // stays on its feet while it squashes (the bottom doesn't lift)
        actor.current.position.set(A.x + shake * 0.3, A.y - (1 - k) * HALF_H * size + (t < A.laughUntil ? Math.abs(Math.sin(t * 11)) * 0.07 : 0), 0);
        actor.current.rotation.z = A.rot + shake + A.leanRot;
        actor.current.visible = size > 0.01;
      }
      // the puff: little lacquered balls flying out and fading
      const pe = t - A.puffAt;
      puffs.current.forEach((m, i) => {
        if (!m) return;
        const on = pe >= 0 && pe < 0.7;
        m.visible = on;
        if (!on) return;
        const d = puffDirs[i];
        const u = pe / 0.7;
        m.position.set(A.x + d.x * u * 1.5, A.y + d.y * u * 1.4, d.z * u);
        m.scale.setScalar(0.22 * (1 - u * 0.6) + 0.05);
      });
      mat.puff.opacity = pe >= 0 && pe < 0.7 ? 1 - pe / 0.7 : 0;
    } else if (actor.current && !level) {
      actor.current.position.set(0, 0, 0);
      actor.current.rotation.z = 0;
      actor.current.scale.setScalar(1);
      actor.current.visible = true;
    }

    // ── Translucent Thinking Orbs core (active only while thinking/searching/working; works on all outfits) ──
    const orbOn = !!orbState && orbState !== "idle";
    const wantTrans = orbOn;
    if (mat.skin.transparent !== wantTrans) {
      mat.skin.transparent = wantTrans;
      mat.skin.opacity = wantTrans ? 0.54 : 1;
      mat.skin.depthWrite = !wantTrans;
      mat.skin.needsUpdate = true;
    }
    if (mat.star.transparent !== wantTrans) {
      mat.star.transparent = wantTrans;
      mat.star.opacity = wantTrans ? 0.56 : 1;
      mat.star.depthWrite = !wantTrans;
      mat.star.needsUpdate = true;
    }
    const isTreeStar = outfit === "tree" && morph > 0.25;
    if (orbBackRef.current) orbBackRef.current.visible = orbOn && !isTreeStar;
    if (orbCore.current) {
      orbCore.current.visible = orbOn;
      orbCore.current.scale.setScalar(isTreeStar ? 1.12 : 1);
    }
    if (orbOn && orbDotsRef.current) {
      const pal = ORB_PALETTES[orbState || "idle"] ?? ORB_PALETTES.idle;
      orbColorA.set(pal.base);
      orbColorB.set(pal.glow);
      mat.orbBack.emissive.set(pal.shell);
      mat.skin.emissive.lerp(orbColorB, 0.12);
      if (isTreeStar) mat.star.emissive.lerp(orbColorB, 0.22);

      const spinRate = orbState === "working" ? 1.9 : orbState === "searching" ? 0.85 : 0.48;
      if (orbCore.current && !still) orbCore.current.rotation.y = t * spinRate;

      const mesh = orbDotsRef.current;
      const a1 = t * 1.4;
      orbVecA.set(Math.cos(a1) * 0.68, Math.sin(a1 * 0.7) * 0.45, Math.sin(a1) * 0.68).normalize();
      orbVecB.set(-orbVecA.x, -orbVecA.y * 0.7, orbVecA.z).normalize();

      for (let i = 0; i < orbPts.length; i++) {
        const p = orbPts[i];
        let w = 0.22;
        let rDot = 0.017;
        if (orbState === "reasoning") {
          const d1 = p.distanceTo(orbVecA);
          const d2 = p.distanceTo(orbVecB);
          const s = Math.max(Math.exp(-(d1 * d1) / 0.18), Math.exp(-(d2 * d2) / 0.18));
          w = 0.08 + 0.92 * s;
          rDot = 0.014 + 0.025 * s;
        } else if (orbState === "searching") {
          const ang = Math.acos(THREE.MathUtils.clamp(p.dot(orbVecA), -1, 1));
          const beam = Math.exp(-(ang * ang) / 0.22);
          w = 0.08 + 0.92 * beam;
          rDot = 0.014 + 0.024 * beam;
        } else if (orbState === "working") {
          const ringBand = Math.exp(-Math.pow(p.dot(orbAxis), 2) / 0.06);
          w = 0.08 + 0.92 * ringBand;
          rDot = 0.014 + 0.024 * ringBand;
        } else if (orbState === "using" || orbState === "compacting" || orbState === "waiting" || orbState === "retrying") {
          const pulse = 0.5 + 0.5 * Math.sin(t * 3.2 - p.y * 3.4);
          w = 0.16 + 0.84 * pulse;
          rDot = 0.014 + 0.021 * pulse;
        } else {
          const wave = 0.5 + 0.5 * Math.sin(t * 1.1 + i * 0.35 + p.y * 2.2);
          w = 0.28 + 0.45 * wave;
          rDot = 0.016 + 0.008 * wave;
        }
        const rCore = 0.78;
        orbDummy.position.set(p.x * rCore * 1.05, p.y * rCore * 0.94, p.z * rCore * 0.97);
        orbDummy.scale.setScalar(rDot);
        orbDummy.updateMatrix();
        mesh.setMatrixAt(i, orbDummy.matrix);
        orbColorTmp.copy(orbColorA).lerp(orbColorB, w).multiplyScalar(0.32 + 1.45 * w);
        mesh.setColorAt(i, orbColorTmp);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    // Idle float; bouncier when happy, slow and low when sleepy; a little stretch when surprised
    if (root.current) {
      const speed = feeling === "sleepy" ? 0.7 : feeling === "happy" ? 2.4 : 1.4;
      const amount = feeling === "sleepy" ? 0.03 : feeling === "happy" ? 0.07 : 0.05;
      root.current.position.y = still || level ? 0 : Math.sin(t * speed) * amount;
      const stretch = feeling === "surprised" && !still ? 1.05 : 1;
      root.current.scale.y += (stretch - root.current.scale.y) * ease(10);
    }
  });

  return (
    <group ref={frame}>
      {level > 0 && (
        <group ref={podium}>
          {steps.map((p) => {
            const body = (
              <group position={[p.x, FLOOR + p.h / 2, 0]}>
                <mesh material={mat.podium} geometry={p.block} />
                <mesh material={mat.podiumDigit} geometry={p.digit} position={[0, -p.h * 0.06, STEP.d / 2 + 0.03]} />
              </group>
            );
            return <group key={p.n}>{body}</group>;
          })}
          {puffDirs.map((_, i) => (
            <mesh key={`puff${i}`} ref={(m) => { puffs.current[i] = m; }} material={mat.puff} visible={false}>
              <sphereGeometry args={[1, 20, 16]} />
            </mesh>
          ))}
        </group>
      )}
    <group ref={actor}>
    <group ref={root}>
      {/* Snowman body: a squashed middle snowball and a big bottom one, twig arms, coal buttons, scarf */}
      {outfit === "snowman" && twig && scarfEnds && (
      <>
      <mesh ref={snowMid} material={mat.skin} position={[0, SNOW.mid.y, 0]} scale={0.001} visible={false}>
        <sphereGeometry args={[SNOW.mid.r, 64, 48]} />
      </mesh>
      <mesh ref={snowBottom} material={mat.skin} position={[0, SNOW.bottom.y, 0]} scale={0.001} visible={false}>
        <sphereGeometry args={[SNOW.bottom.r, 64, 48]} />
      </mesh>
      {([-1, 1] as const).map((sd, i) => (
        <group key={`arm${sd}`} position={[0.5 * sd, 0.36, 0]} scale={[sd, 1, 1]}>
          <group ref={(g) => { snowArms.current[i] = g; }} scale={0.001} visible={false}>
            {twig.map((tw, k) => (
              <group key={k}>
                <mesh material={mat.twig} geometry={tw.geometry} />
                <mesh material={mat.twig} position={tw.tip}>
                  <sphereGeometry args={[tw.r1, 16, 12]} />
                </mesh>
              </group>
            ))}
          </group>
        </group>
      ))}
      {buttonSpots.map((p, i) => (
        <mesh key={`btn${i}`} ref={(m) => { snowButtons.current[i] = m; }} material={mat.coal} position={p} scale={0.001} visible={false}>
          <sphereGeometry args={[0.065, 24, 18]} />
        </mesh>
      ))}
      <group ref={snowScarf} position={[0, 0.62, 0]} scale={0.001} visible={false}>
        <mesh material={mat.scarf} rotation={[Math.PI / 2 + 0.08, 0, 0]} scale={[1, 1, 1.25]}>
          <torusGeometry args={[0.36, 0.1, 24, 72]} />
        </mesh>
        {/* The knot and two loose ends of fabric hanging over the body, with a little fringe */}
        <mesh material={mat.scarf} position={[0.17, -0.03, 0.47]} scale={[1.25, 0.95, 0.8]}>
          <sphereGeometry args={[0.1, 32, 24]} />
        </mesh>
        {scarfEnds.map((g, i) => {
          const at: [number, number, number] = i === 0 ? [0.14, -0.06, 0.5] : [0.24, -0.06, 0.46];
          const tilt = i === 0 ? 0.08 : 0.3;
          const len = i === 0 ? 0.46 : 0.32;
          const width = i === 0 ? 0.21 : 0.19;
          const sway = i === 0 ? 0.05 : 0.11;
          return (
            <group key={`end${i}`} position={at} rotation={[-0.08, 0, tilt]}>
              <mesh material={mat.scarf} geometry={g} />
              {Array.from({ length: 4 }, (_, k) => {
                const x = (k / 3 - 0.5) * width * 0.95 + sway;
                return (
                  <mesh key={k} material={mat.scarf} position={[x * 1.12, -len - 0.045, 0.09 * Math.sin(Math.PI * 0.75)]} rotation={[0, 0, (k / 3 - 0.5) * 0.3]}>
                    <capsuleGeometry args={[0.018, 0.06, 6, 12]} />
                  </mesh>
                );
              })}
            </group>
          );
        })}
      </group>
      </>
      )}

      {/* Christmas tree (grows under the star) */}
      {outfit === "tree" && tree && (
      <group ref={treeGroup} position={[0, -0.18, 0]} scale={0.001} visible={false}>
        <mesh material={mat.trunk} position={[0, -1.02, 0]}>
          <cylinderGeometry args={[0.15, 0.18, 0.26, 32]} />
        </mesh>
        {tree.tiers.map((tier, i) => (
          <mesh key={i} material={mat.pine} geometry={tier.geometry} />
        ))}
        {tree.baubles.map((b, i) => (
          <mesh key={`b${i}`} material={baubleMats[i]} position={b.pos}>
            <sphereGeometry args={[b.r, 24, 18]} />
          </mesh>
        ))}
      </group>
      )}
      <group ref={perch}>
      <group ref={head}>
        {/* Santa hat: brim, cone leaning to one side and a pompom */}
        {outfit === "santa" && hatGeometry && (
        <group ref={hat} position={[0, 0.6, -0.04]} rotation={[-0.16, 0, -0.12]} scale={0.001} visible={false}>
          <mesh material={mat.hat} geometry={hatGeometry} />
          {/* Thick fur trim, slightly uneven */}
          <mesh material={mat.fluff} rotation={[Math.PI / 2, 0, 0]} scale={[1.04, 1, 0.98]}>
            <torusGeometry args={[0.84, 0.2, 32, 96]} />
          </mesh>
          <mesh material={mat.fluff} position={[0, 0.05, 0]} rotation={[Math.PI / 2, 0, 0.6]} scale={[1.02, 1.03, 0.9]}>
            <torusGeometry args={[0.83, 0.15, 24, 96]} />
          </mesh>
          {/* Pompom hanging from the drooping tip */}
          <mesh material={mat.fluff} position={[HAT_TIP.x + 0.06, HAT_TIP.y - 0.1, HAT_TIP.z]}>
            <sphereGeometry args={[0.21, 40, 32]} />
          </mesh>
        </group>
        )}
        {/* Reindeer: antlers, little ears and a round red nose */}
        {outfit === "reindeer" && antler && (
        <group ref={reindeer} scale={0.001} visible={false}>
          {([-1, 1] as const).map((sd) => (
            <group key={`antler${sd}`} position={[0.42 * sd, 0.72, -0.1]} rotation={[-0.14, 0.15 * sd, -0.3 * sd]} scale={[0.82 * sd, 0.82, 0.82]}>
              {antler.map((a, i) => (
                <group key={i}>
                  <mesh material={mat.antler} geometry={a.geometry} />
                  {/* Round tip and a soft joint where it grows from the beam */}
                  <mesh material={mat.antler} position={a.tip}>
                    <sphereGeometry args={[a.r1, 32, 24]} />
                  </mesh>
                  <mesh material={mat.antler} position={a.base}>
                    <sphereGeometry args={[a.r0 * 1.02, 32, 24]} />
                  </mesh>
                </group>
              ))}
            </group>
          ))}
          {([-1, 1] as const).map((sd) => (
            <group key={`ear${sd}`} position={[0.9 * sd, 0.36, 0.02]} rotation={[0.25, 0.35 * sd, -1.25 * sd]}>
              <mesh material={mat.ear} scale={[0.17, 0.36, 0.08]}>
                <sphereGeometry args={[1, 32, 24]} />
              </mesh>
              <mesh material={mat.earInner} position={[0, 0.02, 0.06]} scale={[0.1, 0.25, 0.03]}>
                <sphereGeometry args={[1, 24, 16]} />
              </mesh>
            </group>
          ))}
          <mesh material={mat.nose} position={[0, -0.16, 0.985]}>
            <sphereGeometry args={[0.19, 48, 36]} />
          </mesh>
        </group>
        )}
        {/* Elf: tall curled hat with a bell, pointy ears and rosy cheeks */}
        {outfit === "elf" && elfHatGeo && elfEarGeo && (
        <group ref={elf} scale={0.001} visible={false}>
          <group ref={elfHat} position={[0, 0.6, -0.06]} rotation={[-0.22, 0, 0.1]}>
            <mesh material={mat.elfHat} geometry={elfHatGeo} />
            {/* Red band */}
            <mesh material={mat.elfBand} rotation={[Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
              <torusGeometry args={[0.83, 0.13, 28, 96]} />
            </mesh>
            {/* Points hanging from the band: little triangles with round tips */}
            {Array.from({ length: 12 }, (_, i) => {
              const a = (i / 12) * Math.PI * 2;
              return (
                <group key={`pt${i}`} position={[Math.cos(a) * 0.88, -0.1, Math.sin(a) * 0.88]} rotation={[0, -a, 0]}>
                  <mesh material={mat.elfPoint} rotation={[0, 0, Math.PI]} position={[0, -0.06, 0]}>
                    <coneGeometry args={[0.14, 0.24, 28]} />
                  </mesh>
                  <mesh material={mat.elfPoint} position={[0, -0.17, 0]}>
                    <sphereGeometry args={[0.045, 16, 12]} />
                  </mesh>
                </group>
              );
            })}
            {/* Gold bell at the curled tip */}
            <mesh material={mat.bell} position={[ELF_TIP.x + 0.08, ELF_TIP.y - 0.1, ELF_TIP.z]}>
              <sphereGeometry args={[0.16, 32, 24]} />
            </mesh>
            {/* The bell's slit, underneath */}
            <mesh material={mat.eye} position={[ELF_TIP.x + 0.08, ELF_TIP.y - 0.24, ELF_TIP.z + 0.05]} rotation={[1.2, 0, 0]} scale={[0.1, 0.018, 0.03]}>
              <sphereGeometry args={[1, 16, 12]} />
            </mesh>
          </group>
          {([-1, 1] as const).map((sd) => (
            <group key={`elfear${sd}`} position={[1.0 * sd, 0.08, 0.06]} rotation={[0.1, -0.35 * sd, -0.95 * sd]}>
              <mesh material={mat.skin} geometry={elfEarGeo} scale={[0.2, 0.48, 0.08]} />
              <mesh material={mat.elfEarInner} geometry={elfEarGeo} position={[0, -0.03, 0.05]} scale={[0.11, 0.32, 0.035]} />
            </group>
          ))}
          {([-1, 1] as const).map((sd) => (
            <mesh key={`blush${sd}`} material={mat.blush} position={[0.48 * sd, -0.2, 0.84]} rotation={[0, 0.5 * sd, 0]} scale={[0.17, 0.1, 0.04]}>
              <sphereGeometry args={[1, 24, 16]} />
            </mesh>
          ))}
        </group>
        )}
        {/* Beard and moustache */}
        {outfit === "santa" && (
        <group ref={beard} scale={0.001} visible={false}>
          <mesh material={mat.fluff} position={[0, -0.6, 0.5]} scale={[1, 0.78, 0.62]}>
            <sphereGeometry args={[0.62, 48, 32]} />
          </mesh>
          {([-1, 1] as const).map((sd) => (
            <mesh key={`side${sd}`} material={mat.fluff} position={[0.52 * sd, -0.38, 0.52]}>
              <sphereGeometry args={[0.34, 32, 24]} />
            </mesh>
          ))}
          <mesh material={mat.fluff} position={[0, -1.02, 0.42]}>
            <sphereGeometry args={[0.36, 32, 24]} />
          </mesh>
          {([-1, 1] as const).map((sd) => (
            <mesh key={`m${sd}`} material={mat.fluff} position={[0.2 * sd, -0.2, 0.93]} rotation={[0, 0, 0.35 * sd]} scale={[1.7, 0.75, 0.6]}>
              <sphereGeometry args={[0.15, 24, 16]} />
            </mesh>
          ))}
        </group>
        )}
        <mesh ref={orbBackRef} material={mat.orbBack} scale={[HEAD.scale[0] * 0.98, HEAD.scale[1] * 0.98, HEAD.scale[2] * 0.98]} visible={false}>
          <sphereGeometry args={[HEAD.r, lowPower ? 24 : 48, lowPower ? 18 : 36]} />
        </mesh>
        <group ref={orbCore} visible={false}>
          <instancedMesh ref={orbDotsRef} args={[undefined, undefined, orbPts.length]} material={mat.orbDots}>
            <sphereGeometry args={[1, 10, 10]} />
          </instancedMesh>
        </group>
        <mesh ref={sphere} material={mat.skin} scale={HEAD.scale}>
          <sphereGeometry args={[HEAD.r, lowPower ? 32 : 64, lowPower ? 24 : 48]} />
        </mesh>
        {/* Snowman: carrot nose and a black top hat */}
        {outfit === "snowman" && (
        <>
        <group ref={snowNose} position={[0.02, -0.15, 0.9]} rotation={[0.1, 0.75, 0]} scale={0.001} visible={false}>
          <group rotation={[Math.PI / 2, 0, 0]}>
            <mesh material={mat.carrot} position={[0, 0.36, 0]}>
              <coneGeometry args={[0.16, 0.78, 40]} />
            </mesh>
            {[0.12, 0.28, 0.44].map((y, i) => (
              <mesh key={`ring${i}`} material={mat.carrot} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.16 * (1 - (y + 0.03) / 0.78) + 0.004, 0.014, 8, 32]} />
              </mesh>
            ))}
          </group>
        </group>
        <group ref={snowHat} position={[0, 0.92, -0.02]} rotation={[-0.1, 0, 0.08]} scale={0.001} visible={false}>
          <mesh material={mat.topHat} position={[0, 0.03, 0]}>
            <cylinderGeometry args={[0.82, 0.82, 0.07, 64]} />
          </mesh>
          <mesh material={mat.topHat} position={[0, 0.36, 0]}>
            <cylinderGeometry args={[0.52, 0.56, 0.62, 64]} />
          </mesh>
          <mesh material={mat.scarf} position={[0, 0.14, 0]}>
            <cylinderGeometry args={[0.565, 0.57, 0.13, 64]} />
          </mesh>
        </group>
        </>
        )}
        {/* Syncro as the star of the tree */}
        {outfit === "tree" && star && <mesh ref={starMesh} material={mat.star} geometry={star} scale={0.001} visible={false} />}
        <group ref={eyes}>
          {placement.map((e, i) => (
            <group key={i} position={e.pos} quaternion={e.quat}>
              {/* Bead eye */}
              <mesh ref={(m) => { parts.current[i].bead = m; }} material={mat.eye} scale={[1, 1.08, 0.62]}>
                <sphereGeometry args={[HEAD.eyeR, 32, 24]} />
              </mesh>
              {/* Happy eye: a glossy black bridge ∩ */}
              <mesh ref={(m) => { parts.current[i].arc = m; }} material={mat.eye} position={[0, -HEAD.eyeR * 0.35, HEAD.eyeR * 0.2]} visible={false}>
                <torusGeometry args={[HEAD.eyeR * 0.95, HEAD.eyeR * 0.36, 20, 48, Math.PI]} />
              </mesh>
              {/* Brow, for angry and sad */}
              <mesh ref={(m) => { parts.current[i].brow = m; }} material={mat.eye} position={[0, HEAD.eyeR * 1.55, HEAD.eyeR * 0.2]} visible={false}>
                <capsuleGeometry args={[HEAD.eyeR * 0.2, HEAD.eyeR * 1.5, 8, 16]} />
              </mesh>
            </group>
          ))}
        </group>
      </group>
      </group>
    </group>
    </group>
    </group>
  );
}

/** Soft studio light: a big softbox above, two strips on the sides, a key light and a cool rim. */
function Studio({ lowPower = false }: { lowPower?: boolean }) {
  return (
    <>
      <ambientLight intensity={0.35} />
      <hemisphereLight args={["#ffffff", "#aeb6bf", 0.55]} />
      <directionalLight position={[3, 5, 4]} intensity={2} />
      <directionalLight position={[-4, 2.5, -3]} intensity={0.9} color="#e3ebff" />
      <Environment resolution={lowPower ? 32 : 128} frames={1}>
        <color attach="background" args={["#a3a9b0"]} />
        <Lightformer form="rect" intensity={3.2} position={[0, 6, 2]} scale={[8, 3, 1]} />
        {!lowPower && <Lightformer form="rect" intensity={2.6} position={[-5, 1.5, 3]} scale={[1.4, 6, 1]} />}
        {!lowPower && <Lightformer form="rect" intensity={1.8} position={[5, 1, 2]} scale={[1, 6, 1]} />}
        <Lightformer form="circle" intensity={2.2} position={[2.5, 3, 6]} scale={1.4} />
      </Environment>
    </>
  );
}

/** Caps WebGL frame pacing on low-power CPUs/iGPUs (Core i3 / Windows) instead of spinning 60+ FPS continuously. */
function LowPowerTicker({ active, sleepy, enabled }: { active: boolean; sleepy: boolean; enabled: boolean }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (!enabled || !active) return;
    invalidate();
    const intervalMs = sleepy ? 220 : 45;
    const id = window.setInterval(() => invalidate(), intervalMs);
    return () => window.clearInterval(id);
  }, [enabled, active, sleepy, invalidate]);
  return null;
}

/** Room around the box for outfits (35% on every side), and the camera distance that keeps the
 *  head the same size in the box as before, 15% bigger. */
const ROOM = 0.35;
const CAMERA_Z = (5 * (1 + 2 * ROOM)) / 1.15;

/**
 * Syncro's head in real 3D. Fills its parent (which sets the size). Without an `emotion` it lives on
 * its own: follows the cursor, smiles when the pointer is over it, gets startled when poked, dozes
 * off when nobody moves the mouse for a while, and shows a short mood now and then.
 */
export function SyncroMascot3D({ pose = "idle", emotion, festive = false, outfit, timeline, noSleep, onCue, follow, lookAt, orbState, gazeOverride }: { pose?: MascotPose; emotion?: MascotEmotion; festive?: boolean; outfit?: MascotOutfit; /** Freezes the tree animation at this second (previews) */ timeline?: number; /** Never dozes off (phones: no mouse to wake it, e.g. the SyncroCredit PWA) */ noSleep?: boolean; /** Podium shows: when to show a speech bubble */ onCue?: (c: PodiumCue) => void; /** An element (laid over the canvas) kept on top of Nubi's head */ follow?: React.RefObject<HTMLDivElement | null>; /** Something on the page it glances at now and then */ lookAt?: React.RefObject<HTMLElement | null>; /** Live Thinking Orbs translucent core inside Nubi */ orbState?: OrbState | null; /** Explicit 3D gaze target [-1..1] */ gazeOverride?: { x: number; y: number } | null }) {
  // `festive` is the older switch: Santa's outfit
  const wearing: MascotOutfit = outfit ?? (festive ? "santa" : "none");
  const anchor = useRef<HTMLDivElement>(null);
  const poke = useRef(0);
  const [visible, setVisible] = useState(true);
  const [docVisible, setDocVisible] = useState(() => (typeof document === "undefined" ? true : !document.hidden));
  const [still] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [lowPower] = useState(
    () =>
      typeof navigator !== "undefined" &&
      ((navigator.hardwareConcurrency || 8) <= 4 || /Windows/i.test(navigator.userAgent)),
  );

  useEffect(() => {
    trackPointer();
    const onVis = () => setDocVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVis);
    const el = anchor.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      return () => document.removeEventListener("visibilitychange", onVis);
    }
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting));
    io.observe(el);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const active = visible && docVisible;

  return (
    <div ref={anchor} className="absolute inset-0" onPointerDown={() => { poke.current = performance.now(); }}>
      {/* The canvas reaches past the box (without taking clicks there), so hats, antlers, the tree
          or the snowman show whole while the head keeps its size inside the box */}
      <div className="pointer-events-none absolute" style={{ inset: `-${ROOM * 100}%` }}>
      <Canvas
        frameloop={!active ? "never" : lowPower ? "demand" : "always"}
        dpr={lowPower ? 1 : [1, 1.5]}
        gl={{ alpha: true, antialias: !lowPower, powerPreference: "low-power" }}
        camera={{ fov: 30, position: [0, 0.15, CAMERA_Z], near: 0.1, far: 50 }}
        onCreated={({ camera }) => camera.lookAt(0, 0, 0)}
      >
        <LowPowerTicker enabled={lowPower} active={active} sleepy={emotion === "sleepy"} />
        <Studio lowPower={lowPower} />
        <Head emotion={emotion} pose={pose} still={still} anchor={anchor} poke={poke} outfit={wearing} timeline={timeline} noSleep={noSleep} onCue={onCue} follow={follow} lookAt={lookAt} orbState={orbState} gazeOverride={gazeOverride} lowPower={lowPower} />
      </Canvas>
      </div>
    </div>
  );
}
