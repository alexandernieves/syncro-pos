"use client";

import React, { Component, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  ContactShadows,
  Environment,
  Lightformer,
  useAnimations,
  useGLTF,
} from "@react-three/drei";
import {
  Bloom,
  ChromaticAberration,
  DepthOfField,
  EffectComposer,
  Noise,
  SMAA,
  SSAO,
  Vignette,
} from "@react-three/postprocessing";
import { BlendFunction } from "postprocessing";
import * as THREE from "three";
import { KTX2Loader } from "three-stdlib";
import { useSyncroTheme } from "@/components/theme-sync";
import { isThemeAllowed } from "@/lib/themes";
import { useSidebar } from "@/components/ui/sidebar";

const LION_GLB_PATH = "/models/lion-macro.glb";
const DRACO_DECODER_URL = "https://www.gstatic.com/draco/versioned/decoders/1.5.7/";
const BASIS_TRANSCODER_URL = "https://cdn.jsdelivr.net/npm/three@0.184.0/examples/jsm/libs/basis/";
const CA_OFFSET = new THREE.Vector2(0.00045, 0.00045);

let sharedKtx2Loader: KTX2Loader | null = null;

/** Passive global pointer tracker so pointer-events-none on Canvas never blocks dashboard UI. */
const mouseTarget = { x: 0, y: 0 };
let pointerBound = false;
function ensurePointerTracking() {
  if (pointerBound || typeof window === "undefined") return;
  pointerBound = true;
  window.addEventListener(
    "pointermove",
    (e) => {
      mouseTarget.x = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      mouseTarget.y = -((e.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
    },
    { passive: true },
  );
}

/** Offline-safe ErrorBoundary around <Environment preset="sunset" /> so IBL never crashes without internet. */
class SunsetEnvBoundary extends Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function ProceduralSunsetFallback() {
  return (
    <Environment environmentIntensity={0.2} resolution={128}>
      <Lightformer form="circle" intensity={3.4} color="#ffe4b5" scale={4} position={[3, 2.2, 2.5]} target={[0, 0.15, 0.5]} />
      <Lightformer form="ring" intensity={2.2} color="#f59e0b" scale={5} position={[-3, 1.4, -2]} target={[0, 0.15, 0.5]} />
      <Lightformer form="rect" intensity={1.1} color="#b45309" scale={[6, 2, 1]} position={[0, -2.5, -1.5]} target={[0, 0, 0]} />
    </Environment>
  );
}

function SafeSunsetEnvironment() {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  if (!online) return <ProceduralSunsetFallback />;
  return (
    <SunsetEnvBoundary fallback={<ProceduralSunsetFallback />}>
      <Suspense fallback={<ProceduralSunsetFallback />}>
        <Environment preset="sunset" environmentIntensity={0.2} />
      </Suspense>
    </SunsetEnvBoundary>
  );
}

/** Telephoto portrait lens (fov: 28) aimed directly at the lion's eyes/bridge of nose without wide-angle distortion. */
function MacroPortraitCamera() {
  const { camera, size } = useThree();
  useEffect(() => {
    const aspect = size.width / Math.max(1, size.height);
    // Keep macro framing centered behind the main dashboard content across ultrawide, laptop, and mobile screens
    const dist = aspect < 0.85 ? 4.45 : aspect < 1.2 ? 3.95 : 3.55;
    camera.position.set(0, 0.11, dist);
    camera.lookAt(0, 0.12, 0.52);
    camera.updateProjectionMatrix();
  }, [camera, size.width, size.height]);
  return null;
}

/** Warm chiaroscuro 3-point golden lighting rig aimed directly at the lion's face & mane. */
function ChiaroscuroLightingRig() {
  const spotRef = useRef<THREE.SpotLight>(null);
  const targetObj = useMemo(() => {
    const obj = new THREE.Object3D();
    obj.position.set(-0.08, 0.14, 0.55);
    return obj;
  }, []);

  useEffect(() => {
    if (spotRef.current) {
      spotRef.current.target = targetObj;
    }
  }, [targetObj]);

  return (
    <>
      <primitive object={targetObj} />
      <ambientLight color="#1a1026" intensity={0.22} />

      {/* Key Light: warm golden-moccasin chiaroscuro illuminating half the face from upper-right */}
      <spotLight
        ref={spotRef}
        color="#ffe4b5"
        intensity={4.0}
        angle={0.35}
        penumbra={0.9}
        decay={0.32}
        distance={16}
        position={[2.35, 1.85, 2.75]}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-bias={-0.0003}
      />

      {/* Primary Rim Light: intense amber igniting mane edges, ears, and whiskers from behind-left */}
      <directionalLight
        color="#f59e0b"
        intensity={3.2}
        position={[-2.55, 1.38, -1.55]}
      />

      {/* Secondary Rim Light: deep bronze sculpting chin & neck volume from below-behind */}
      <directionalLight
        color="#b45309"
        intensity={1.5}
        position={[0.35, -2.2, -1.2]}
      />
    </>
  );
}

/** Soft volumetric god-ray shafts crossing from the upper-right warm key light through the dark void. */
function VolumetricGodRays() {
  const rayMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color("#f9bb5a") },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vNormalView;
          varying vec3 vViewDir;
          void main() {
            vUv = uv;
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vNormalView = normalize(normalMatrix * normal);
            vViewDir = normalize(-mvPos.xyz);
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform vec3 uColor;
          varying vec2 vUv;
          varying vec3 vNormalView;
          varying vec3 vViewDir;
          void main() {
            float edgeSoft = pow(abs(dot(vNormalView, vViewDir)), 1.9);
            float lengthFade = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.45, 1.0, vUv.y));
            float shimmer = 0.88 + 0.12 * sin(uTime * 0.45 + vUv.x * 9.0);
            float alpha = edgeSoft * lengthFade * shimmer * 0.048;
            gl_FragColor = vec4(uColor, alpha);
          }
        `,
      }),
    [],
  );

  useFrame(({ clock }) => {
    rayMaterial.uniforms.uTime.value = clock.getElapsedTime();
  });

  useEffect(() => () => rayMaterial.dispose(), [rayMaterial]);

  return (
    <group position={[1.45, 1.35, 0.2]} rotation={[0.12, 0.08, 0.62]}>
      <mesh material={rayMaterial}>
        <cylinderGeometry args={[0.32, 1.55, 4.4, 24, 1, true]} />
      </mesh>
      <mesh material={rayMaterial} position={[-0.35, -0.1, -0.25]} scale={[0.72, 0.95, 0.72]}>
        <cylinderGeometry args={[0.24, 1.15, 4.1, 20, 1, true]} />
      </mesh>
    </group>
  );
}

/** Single-draw-call InstancedMesh rendering 110 golden dust motes drifting in the warm light shaft. */
function GoldenDustInstanced({ count = 110 }: { count?: number }) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const particles = useMemo(() => {
    const list: Array<{ x: number; y: number; z: number; s: number; speed: number; phase: number }> = [];
    for (let i = 0; i < count; i++) {
      // Deterministic golden-ratio sequence so SSR/hydration & frames are stable
      const f1 = ((i * 0.61803398875) % 1);
      const f2 = ((i * 0.38196601125) % 1);
      const f3 = ((i * 0.75487766624) % 1);
      list.push({
        x: (f1 - 0.5) * 3.1,
        y: (f2 - 0.5) * 2.4,
        z: 0.15 + f3 * 1.45,
        s: 0.0028 + (i % 5) * 0.0009,
        speed: 0.14 + (i % 7) * 0.025,
        phase: i * 1.37,
      });
    }
    return list;
  }, [count]);

  useFrame(({ clock }) => {
    const inst = meshRef.current;
    if (!inst) return;
    const t = clock.getElapsedTime();
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const y = ((p.y + t * p.speed * 0.12 + 1.3) % 2.6) - 1.3;
      const x = p.x + Math.sin(t * 0.35 + p.phase) * 0.06;
      const z = p.z + Math.cos(t * 0.28 + p.phase) * 0.04;
      const pulse = p.s * (0.75 + 0.25 * Math.sin(t * 1.1 + p.phase));
      dummy.position.set(x, y, z);
      dummy.scale.setScalar(pulse);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, count]} frustumCulled={false}>
      <sphereGeometry args={[1, 6, 6]} />
      <meshBasicMaterial
        color="#fde68a"
        transparent
        opacity={0.32}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </instancedMesh>
  );
}

/** Loads the PBR 3D Lion GLB (with Draco + KTX2 decoders ready), upgrades eye & fur shaders, and animates breathing. */
function LionMacroModel() {
  const { gl } = useThree();
  const groupRef = useRef<THREE.Group>(null);

  const extendKtx2 = React.useCallback(
    (loader: any) => {
      try {
        if (!sharedKtx2Loader) {
          sharedKtx2Loader = new KTX2Loader().setTranscoderPath(BASIS_TRANSCODER_URL).detectSupport(gl);
        }
        loader.setKTX2Loader(sharedKtx2Loader);
      } catch {
        // KTX2 optional when model uses standard embedded textures
      }
    },
    [gl],
  );

  const gltf = useGLTF(LION_GLB_PATH, DRACO_DECODER_URL, true, extendKtx2);

  const clonedScene = useMemo(() => gltf.scene.clone(true), [gltf.scene]);
  const { actions } = useAnimations(gltf.animations, groupRef);

  // Traverse scene: enable shadows, upgrade wet physical eyes/corneas, and apply PBR + SSS + fur Sheen
  useEffect(() => {
    const disposables: THREE.Material[] = [];

    clonedScene.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.castShadow = true;
      child.receiveShadow = true;

      // Ensure uv1 exists so Three.js aoMap samples properly
      const geom = child.geometry as THREE.BufferGeometry;
      if (geom?.attributes?.uv && !geom.attributes.uv1) {
        geom.setAttribute("uv1", geom.attributes.uv);
      }

      const lowerName = (child.name || "").toLowerCase();
      if (lowerName.includes("eye") || lowerName.includes("cornea") || lowerName.includes("lens")) {
        const eyeMat = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color("#fff8eb"),
          roughness: 0.04,
          metalness: 0.0,
          clearcoat: 1.0,
          clearcoatRoughness: 0.03,
          ior: 1.376,
          reflectivity: 0.95,
          envMapIntensity: 1.8,
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
        });
        child.material = eyeMat;
        child.renderOrder = 2;
        disposables.push(eyeMat);
        return;
      }

      const srcMat = child.material as THREE.MeshStandardMaterial | undefined;
      if (srcMat) {
        if (srcMat.map) {
          srcMat.map.colorSpace = THREE.SRGBColorSpace;
          srcMat.map.anisotropy = 8;
        }
        const furMat = new THREE.MeshPhysicalMaterial({
          map: srcMat.map ?? null,
          normalMap: srcMat.normalMap ?? null,
          normalScale: new THREE.Vector2(1.18, 1.18),
          roughnessMap: srcMat.roughnessMap ?? null,
          metalnessMap: srcMat.metalnessMap ?? null,
          aoMap: srcMat.aoMap ?? null,
          aoMapIntensity: 0.95,
          roughness: 0.88,
          metalness: 0.08,
          envMapIntensity: 1.1,
          // Velvet fur sheen + micro nose/whisker clearcoat
          sheen: 0.86,
          sheenRoughness: 0.42,
          sheenColor: new THREE.Color("#f9bb5a"),
          clearcoat: 0.06,
          clearcoatRoughness: 0.38,
          transparent: true,
          alphaTest: 0.01,
          depthWrite: true,
        });

        // Warm golden Subsurface Scattering (SSS) light-wrap approximation in fragment shader
        furMat.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <lights_fragment_end>",
            /* glsl */ `
              #include <lights_fragment_end>
              float sssRim = pow(1.0 - saturate(dot(normal, geometryViewDir)), 2.35);
              reflectedLight.directDiffuse += vec3(0.42, 0.19, 0.03) * sssRim * 0.28;
            `,
          );
        };
        furMat.customProgramCacheKey = () => "lion-fur-pbr-sss-v1";

        child.material = furMat;
        disposables.push(furMat);
      }
    });

    return () => {
      for (const m of disposables) m.dispose();
    };
  }, [clonedScene]);

  // Play embedded .glb animation at slow organic cadence (timeScale = 0.55)
  useEffect(() => {
    for (const action of Object.values(actions)) {
      if (!action) continue;
      action.reset();
      action.timeScale = 0.55;
      action.play();
    }
  }, [actions]);

  // Micro-breathing sine waves + ultra-subtle mouse tracking via lerp
  useFrame(({ clock }) => {
    const g = groupRef.current;
    if (!g) return;
    const t = clock.getElapsedTime();

    // Ensure any active mixer action maintains timeScale = 0.55
    for (const action of Object.values(actions)) {
      if (action && action.timeScale !== 0.55) action.timeScale = 0.55;
    }

    const breathY = Math.sin(t * 1.0) * 0.01;
    const breathRotX = Math.cos(t * 1.0) * 0.007;

    const targetYaw = mouseTarget.x * 0.038;
    const targetPitch = -mouseTarget.y * 0.024;

    g.position.y = THREE.MathUtils.lerp(g.position.y, breathY, 0.08);
    g.rotation.x = THREE.MathUtils.lerp(g.rotation.x, breathRotX + targetPitch, 0.04);
    g.rotation.y = THREE.MathUtils.lerp(g.rotation.y, targetYaw, 0.04);
  });

  return (
    <group ref={groupRef} position={[0, 0, 0]}>
      <primitive object={clonedScene} />
    </group>
  );
}

export function LionBackground() {
  const { theme } = useSyncroTheme();
  const { state: sidebarState, isMobile } = useSidebar();
  const [docVisible, setDocVisible] = useState(true);

  const isExclusiveMinimarketPh = theme.id === "minimarket-ph" && isThemeAllowed(theme);

  useEffect(() => {
    if (!isExclusiveMinimarketPh) return;
    ensurePointerTracking();
    const onVis = () => setDocVisible(!document.hidden);
    onVis();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [isExclusiveMinimarketPh]);

  if (!isExclusiveMinimarketPh) return null;

  // Matches sidebar width dynamically on desktop while keeping the requested fixed inset layout
  const desktopLeftOffset = !isMobile
    ? sidebarState === "collapsed"
      ? "calc(var(--sidebar-width-icon, 3rem) + 0.5rem)"
      : "var(--sidebar-width, 16rem)"
    : undefined;

  return (
    <div
      aria-hidden="true"
      style={desktopLeftOffset ? { left: desktopLeftOffset } : undefined}
      className="fixed top-0 bottom-0 right-0 left-0 md:left-64 z-0 pointer-events-none select-none overflow-hidden"
    >
      {/* Subtle edge blending veil keeping center crystal-clear so the 3D lion glows through dashboard glass */}
      <div
        className="absolute inset-0 z-10 pointer-events-none"
        style={{
          background:
            "radial-gradient(circle at 50% 45%, rgba(11, 14, 33, 0.04) 0%, rgba(11, 14, 33, 0.24) 64%, rgba(5, 7, 24, 0.84) 100%)",
        }}
      />

      <SunsetEnvBoundary fallback={null}>
        <Canvas
          frameloop={docVisible ? "always" : "never"}
          shadows="soft"
          dpr={[1, 1.6]}
          camera={{ fov: 28, position: [0, 0.11, 3.65], near: 0.1, far: 30 }}
          gl={{
            alpha: true,
            antialias: true,
            powerPreference: "high-performance",
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.05,
          }}
        >
          <MacroPortraitCamera />
          <SafeSunsetEnvironment />
          <ChiaroscuroLightingRig />
          <VolumetricGodRays />
          <GoldenDustInstanced count={110} />

          <Suspense fallback={null}>
            <LionMacroModel />
          </Suspense>

          <ContactShadows
            position={[0, -1.26, 0]}
            opacity={0.5}
            scale={5.2}
            blur={2.8}
            far={2.4}
            color="#02030d"
            frames={1}
          />

          <EffectComposer enableNormalPass multisampling={0}>
            <SMAA />
            <SSAO
              samples={11}
              rings={4}
              radius={0.12}
              intensity={9}
              luminanceInfluence={0.6}
            />
            <DepthOfField
              focusDistance={0.011}
              focalLength={0.024}
              bokehScale={1.1}
            />
            <Bloom
              intensity={0.25}
              luminanceThreshold={0.85}
              mipmapBlur
            />
            <ChromaticAberration
              offset={CA_OFFSET}
              radialModulation
              modulationOffset={0.55}
            />
            <Noise
              opacity={0.02}
              blendFunction={BlendFunction.SOFT_LIGHT}
            />
            <Vignette
              darkness={0.65}
              offset={0.25}
            />
          </EffectComposer>
        </Canvas>
      </SunsetEnvBoundary>
    </div>
  );
}

export default LionBackground;
