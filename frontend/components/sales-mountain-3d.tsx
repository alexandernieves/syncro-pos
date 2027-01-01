"use client";

import * as React from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";

export type SalesPoint = {
  date: string;
  revenue?: number;
  orders?: number;
};

type PaletteTokens = {
  primary: string;
  success: string;
  isDark: boolean;
  fog: string;
};

function readThemePalette(): PaletteTokens {
  if (typeof window === "undefined") {
    return { primary: "#F26B3A", success: "#2FB36D", isDark: false, fog: "#F4F2ED" };
  }
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  const isDark = root.getAttribute("data-mode") === "dark";
  const primary = cs.getPropertyValue("--primary").trim() || "#F26B3A";
  const success = cs.getPropertyValue("--chart-3").trim() || "#2FB36D";
  const fog = isDark ? "#1E1C19" : "#F5F2EC";
  return { primary, success, isDark, fog };
}

/** Deterministic multi-octave terrain height so mountain ridges look natural and crisp. */
function ridgeNoise(x: number, z: number): number {
  const n1 = Math.sin(x * 0.85 + 0.4) * Math.cos(z * 0.8 - 0.3);
  const n2 = Math.sin(x * 1.9 - z * 1.4 + 1.2) * 0.5;
  const n3 = Math.cos(x * 3.6 + z * 2.9) * 0.22;
  const n4 = Math.sin(x * 6.4 - z * 5.2) * 0.08;
  // Ridge shaping (1 - |sin|) gives realistic alpine crests
  const ridge = (1 - Math.abs(Math.sin(x * 0.72 + z * 0.55))) * 0.45;
  return n1 * 0.32 + n2 * 0.26 + n3 * 0.22 + n4 + ridge;
}

/** Computes realistic mountain elevation at (x, z) with a main summit toward the upper-right crest. */
function sampleMountainHeight(x: number, z: number, dataHeights: number[]): number {
  // Normalized progress left-to-right across the mountain face (-2.6..2.6 -> 0..1)
  const t = THREE.MathUtils.clamp((x + 2.6) / 5.2, 0, 1);

  // Sample sales curve modulation along the climb so real spikes shape secondary ridges
  let dataBoost = 0;
  if (dataHeights.length > 0) {
    const idx = t * (dataHeights.length - 1);
    const i0 = Math.floor(idx);
    const i1 = Math.min(i0 + 1, dataHeights.length - 1);
    const frac = idx - i0;
    dataBoost = THREE.MathUtils.lerp(dataHeights[i0], dataHeights[i1], frac) * 0.42;
  }

  // Main peak centered near (1.55, -0.35), rising organically from a front-left base trail
  const dxPeak = x - 1.55;
  const dzPeak = z + 0.35;
  const peakDist = Math.sqrt(dxPeak * dxPeak * 0.52 + dzPeak * dzPeak * 0.85);
  const mainMass = Math.max(0, 2.35 - peakDist * 0.88);

  // Secondary shoulder peak on back-left for depth
  const dxSub = x + 1.05;
  const dzSub = z + 1.05;
  const subDist = Math.sqrt(dxSub * dxSub * 0.7 + dzSub * dzSub * 0.9);
  const subMass = Math.max(0, 1.38 - subDist * 0.82);

  // Soft perimeter falloff so edges sink cleanly into the card floor
  const edgeX = THREE.MathUtils.smoothstep(Math.abs(x), 2.1, 3.35);
  const edgeZ = THREE.MathUtils.smoothstep(Math.abs(z), 1.55, 2.55);
  const falloff = 1 - Math.max(edgeX, edgeZ);

  const detail = ridgeNoise(x, z) * (0.28 + mainMass * 0.28);
  const baseElevation = (mainMass + subMass * 0.48 + dataBoost * (1 - Math.abs(z) * 0.35)) * falloff;

  return Math.max(0.02, baseElevation + detail * falloff);
}

/** Trail path coordinates (x, z) winding up the front ridge from base (-2.15, 0.95) to summit (1.55, -0.35). */
function trailXZAt(t: number): [number, number] {
  const x = THREE.MathUtils.lerp(-2.15, 1.55, t);
  // Subtle S-curve switchbacks up the mountain face
  const switchback = Math.sin(t * Math.PI * 2.2) * 0.42 * Math.sin(t * Math.PI);
  const z = THREE.MathUtils.lerp(0.95, -0.35, t) + switchback;
  return [x, z];
}

function MountainScene({
  dataHeights,
  progress,
  palette,
}: {
  dataHeights: number[];
  progress: number;
  palette: PaletteTokens;
}) {
  const groupRef = React.useRef<THREE.Group>(null);
  const beaconGroupRef = React.useRef<THREE.Group>(null);
  const trailTipRef = React.useRef<THREE.Mesh>(null);
  const pulseRingRef = React.useRef<THREE.Mesh>(null);
  const animatedProgressRef = React.useRef(0.02);

  // Build vertex-colored mountain terrain geometry once per data/theme update
  const terrainGeometry = React.useMemo(() => {
    const width = 6.6;
    const depth = 4.9;
    const segX = 64;
    const segZ = 48;
    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    const cValley = new THREE.Color(palette.isDark ? "#23211E" : "#D6CFC3");
    const cRock = new THREE.Color(palette.isDark ? "#3B3732" : "#9E9587");
    const cAlpine = new THREE.Color(palette.isDark ? "#5A544B" : "#B8B0A3");
    const cSnow = new THREE.Color(palette.isDark ? "#EBE6DC" : "#FCFBF8");
    const tmp = new THREE.Color();

    let maxH = 0.01;
    const heights = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const h = sampleMountainHeight(x, z, dataHeights);
      heights[i] = h;
      pos.setY(i, h);
      if (h > maxH) maxH = h;
    }

    for (let i = 0; i < pos.count; i++) {
      const hNorm = heights[i] / maxH;
      if (hNorm < 0.24) {
        tmp.lerpColors(cValley, cRock, hNorm / 0.24);
      } else if (hNorm < 0.68) {
        tmp.lerpColors(cRock, cAlpine, (hNorm - 0.24) / 0.44);
      } else {
        // Realistic snow-line transition near the summit
        const snowMix = THREE.MathUtils.smoothstep(hNorm, 0.68, 0.88);
        tmp.lerpColors(cAlpine, cSnow, snowMix);
      }
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }, [dataHeights, palette.isDark]);

  React.useEffect(() => {
    return () => terrainGeometry.dispose();
  }, [terrainGeometry]);

  // Smooth curve draped directly onto the terrain surface
  const trailCurve = React.useMemo(() => {
    const pts: THREE.Vector3[] = [];
    const steps = 48;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const [x, z] = trailXZAt(t);
      const y = sampleMountainHeight(x, z, dataHeights) + 0.055;
      pts.push(new THREE.Vector3(x, y, z));
    }
    return new THREE.CatmullRomCurve3(pts);
  }, [dataHeights]);

  const TUBULAR_SEGS = 72;
  const RADIAL_SEGS = 8;

  // Full guide curve (base to summit)
  const guideGeometry = React.useMemo(() => {
    return new THREE.TubeGeometry(trailCurve, TUBULAR_SEGS, 0.022, 6, false);
  }, [trailCurve]);

  React.useEffect(() => {
    return () => guideGeometry.dispose();
  }, [guideGeometry]);

  // Active glowing climb tube (drawn progressively via setDrawRange with 0 per-frame allocations)
  const activeTrailGeometry = React.useMemo(() => {
    const geo = new THREE.TubeGeometry(trailCurve, TUBULAR_SEGS, 0.046, RADIAL_SEGS, false);
    geo.setDrawRange(0, 0);
    return geo;
  }, [trailCurve]);

  React.useEffect(() => {
    return () => activeTrailGeometry.dispose();
  }, [activeTrailGeometry]);

  const summitPoint = React.useMemo(() => trailCurve.getPointAt(1), [trailCurve]);
  const scratchPoint = React.useMemo(() => new THREE.Vector3(), []);

  // Reset climb animation smoothly whenever data/target progress changes
  React.useEffect(() => {
    animatedProgressRef.current = 0.02;
  }, [progress, dataHeights]);

  useFrame((state, delta) => {
    // Animate climb progress along the ridge toward the target with zero React re-renders
    if (Math.abs(animatedProgressRef.current - progress) > 0.002) {
      animatedProgressRef.current = THREE.MathUtils.lerp(
        animatedProgressRef.current,
        progress,
        Math.min(1, delta * 2.5),
      );
    } else {
      animatedProgressRef.current = progress;
    }

    const t = THREE.MathUtils.clamp(animatedProgressRef.current, 0.02, 1);
    const activeSegments = Math.max(1, Math.round(t * TUBULAR_SEGS));
    activeTrailGeometry.setDrawRange(0, activeSegments * RADIAL_SEGS * 6);

    if (beaconGroupRef.current) {
      trailCurve.getPointAt(t, scratchPoint);
      beaconGroupRef.current.position.set(scratchPoint.x, scratchPoint.y + 0.04, scratchPoint.z);
    }

    // Gentle living idle sway on the mountain group
    if (groupRef.current) {
      groupRef.current.rotation.y = Math.sin(state.clock.elapsedTime * 0.32) * 0.07 - 0.12;
    }

    // Subtle beacon pulse at current trail position
    if (trailTipRef.current) {
      const s = 1 + Math.sin(state.clock.elapsedTime * 3.5) * 0.14;
      trailTipRef.current.scale.setScalar(s);
    }
    if (pulseRingRef.current) {
      const phase = (state.clock.elapsedTime * 0.85) % 1;
      const ringScale = 0.8 + phase * 1.9;
      pulseRingRef.current.scale.set(ringScale, ringScale, 1);
      const mat = pulseRingRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - phase) * 0.55;
    }
  });

  const trailColor = progress >= 0.99 ? palette.success : palette.primary;

  return (
    <>
      <fog attach="fog" args={[palette.fog, 5.2, 10.5]} />
      <ambientLight intensity={palette.isDark ? 0.65 : 0.95} />
      <hemisphereLight
        args={[
          palette.isDark ? "#FFF2E2" : "#FFFFFF",
          palette.isDark ? "#181614" : "#CFC6B8",
          palette.isDark ? 0.55 : 0.65,
        ]}
      />
      <directionalLight
        position={[4.5, 6.2, 3.8]}
        intensity={palette.isDark ? 1.85 : 1.55}
        color="#FFF5E8"
      />
      <directionalLight
        position={[-4.0, 2.5, -2.5]}
        intensity={0.45}
        color={palette.primary}
      />

      <group ref={groupRef} position={[0, -0.82, 0]}>
        {/* Mountain mesh with alpine facets & vertex color elevation */}
        <mesh geometry={terrainGeometry} receiveShadow>
          <meshStandardMaterial
            vertexColors
            roughness={0.84}
            metalness={0.05}
            flatShading
          />
        </mesh>

        {/* Remaining guide route up to the summit */}
        <mesh geometry={guideGeometry}>
          <meshBasicMaterial
            color={palette.isDark ? "#ffffff" : "#4a463f"}
            transparent
            opacity={palette.isDark ? 0.16 : 0.18}
          />
        </mesh>

        {/* Completed live climb path */}
        <mesh geometry={activeTrailGeometry}>
          <meshStandardMaterial
            color={trailColor}
            emissive={trailColor}
            emissiveIntensity={palette.isDark ? 0.75 : 0.35}
            roughness={0.25}
          />
        </mesh>

        {/* Current progress beacon + expanding halo ring */}
        <group ref={beaconGroupRef} position={[summitPoint.x, summitPoint.y + 0.04, summitPoint.z]}>
          <mesh ref={trailTipRef}>
            <sphereGeometry args={[0.095, 16, 16]} />
            <meshStandardMaterial
              color="#FFFFFF"
              emissive={trailColor}
              emissiveIntensity={1.1}
              roughness={0.15}
            />
          </mesh>
          <mesh ref={pulseRingRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
            <ringGeometry args={[0.11, 0.155, 24]} />
            <meshBasicMaterial color={trailColor} transparent opacity={0.45} side={THREE.DoubleSide} />
          </mesh>
        </group>

        {/* Summit flagpole marking the target / peak */}
        <group position={[summitPoint.x, summitPoint.y - 0.03, summitPoint.z]}>
          <mesh position={[0, 0.22, 0]}>
            <cylinderGeometry args={[0.014, 0.018, 0.44, 8]} />
            <meshStandardMaterial color={palette.isDark ? "#EAE4DA" : "#2D2A26"} roughness={0.4} />
          </mesh>
          <mesh position={[0.11, 0.36, 0]}>
            <boxGeometry args={[0.22, 0.12, 0.018]} />
            <meshStandardMaterial
              color={progress >= 0.99 ? palette.success : palette.primary}
              emissive={progress >= 0.99 ? palette.success : palette.primary}
              emissiveIntensity={0.25}
              roughness={0.3}
            />
          </mesh>
        </group>
      </group>

      <OrbitControls
        enableZoom={false}
        enablePan={false}
        rotateSpeed={0.55}
        minPolarAngle={Math.PI / 4.2}
        maxPolarAngle={Math.PI / 2.25}
        minAzimuthAngle={-Math.PI / 3}
        maxAzimuthAngle={Math.PI / 3}
      />
    </>
  );
}

class WebGLErrorBoundary extends React.Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

export function SalesMountain3D({
  data = [],
  goal,
}: {
  data?: SalesPoint[];
  goal?: number;
}) {
  const [palette, setPalette] = React.useState<PaletteTokens>(readThemePalette);

  React.useEffect(() => {
    const sync = () => setPalette(readThemePalette());
    sync();
    window.addEventListener("syncro-theme-change", sync);
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-syncro-theme", "data-mode"],
    });
    return () => {
      window.removeEventListener("syncro-theme-change", sync);
      obs.disconnect();
    };
  }, []);

  const { dataHeights, totalRevenue, peakRevenue, progress, targetLabel } = React.useMemo(() => {
    const revs = data.map((d) => Math.max(0, Number(d.revenue || 0)));
    const total = revs.reduce((a, b) => a + b, 0);
    const peak = revs.length ? Math.max(...revs) : 0;

    // Normalize daily revenues to 0..1 ridge modulation
    const maxVal = Math.max(peak, 1);
    const normalized = revs.length > 0 ? revs.map((v) => v / maxVal) : [0.2, 0.35, 0.5, 0.72, 0.9];

    // If business has a configured sales goal, measure directly against it;
    // otherwise measure cumulative momentum against the best projected run-rate for the window.
    let ratio = 0.08;
    let label = "Meta del período";
    if (goal && goal > 0) {
      ratio = total / goal;
      label = `Meta $${goal.toLocaleString("es-VE", { maximumFractionDigits: 0 })}`;
    } else if (revs.length > 0 && total > 0) {
      const projectedPeak = peak * Math.max(revs.length * 0.58, 1);
      ratio = projectedPeak > 0 ? total / projectedPeak : 0.5;
      label = `Ritmo del tramo (${revs.length}d)`;
    }

    return {
      dataHeights: normalized,
      totalRevenue: total,
      peakRevenue: peak,
      progress: THREE.MathUtils.clamp(ratio, 0.06, 1),
      targetLabel: label,
    };
  }, [data, goal]);

  const pct = Math.round(progress * 100);

  return (
    <div className="relative h-[250px] w-full overflow-hidden rounded-xl border border-border/70 bg-gradient-to-b from-muted/30 via-muted/15 to-primary/5">
      {/* Top HUD overlay reading live sales progress */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 z-10 flex items-start justify-between gap-2">
        <div className="rounded-lg border border-border/60 bg-card/85 px-2.5 py-1.5 backdrop-blur-sm">
          <p className="text-xs font-medium text-muted-foreground leading-none">{targetLabel}</p>
          <p className="mt-1 text-lg font-bold tabular-nums leading-none text-foreground">
            {pct}%{" "}
            <span className="text-xs font-semibold text-primary">
              · ${totalRevenue.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </p>
        </div>
        {peakRevenue > 0 && (
          <div className="rounded-lg border border-border/60 bg-card/85 px-2.5 py-1.5 text-right backdrop-blur-sm">
            <p className="text-xs font-medium text-muted-foreground leading-none">Día pico</p>
            <p className="mt-1 text-xs font-bold tabular-nums text-foreground leading-none">
              ${peakRevenue.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
          </div>
        )}
      </div>

      {/* Bottom hint */}
      <div className="pointer-events-none absolute bottom-2.5 left-3 right-3 z-10 flex items-center justify-between">
        <span className="rounded-md bg-card/80 px-2 py-0.5 text-xs font-medium text-muted-foreground backdrop-blur-xs">
          {progress >= 0.99 ? "Cima alcanzada" : "Recorrido a la cima"}
        </span>
        <span className="rounded-md bg-card/80 px-2 py-0.5 text-xs text-muted-foreground backdrop-blur-xs">
          Arrastra para girar 3D
        </span>
      </div>

      <WebGLErrorBoundary
        fallback={
          <div className="flex h-full items-center justify-center p-4 text-center text-xs text-muted-foreground">
            Vista 3D no disponible en este navegador ({pct}% del recorrido).
          </div>
        }
      >
        <Canvas
          dpr={[1, 1.5]}
          camera={{ position: [0.4, 2.35, 4.45], fov: 36, near: 0.1, far: 30 }}
          gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
          className="cursor-grab active:cursor-grabbing"
        >
          <MountainScene dataHeights={dataHeights} progress={progress} palette={palette} />
        </Canvas>
      </WebGLErrorBoundary>
    </div>
  );
}
