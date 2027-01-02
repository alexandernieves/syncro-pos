"use client";

import React, { Component, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  EffectComposer,
  Noise,
  SMAA,
  Vignette,
} from "@react-three/postprocessing";
import { BlendFunction } from "postprocessing";
import * as THREE from "three";
import { KTX2Loader } from "three-stdlib";
import { useSyncroTheme } from "@/components/theme-sync";
import { isThemeAllowed } from "@/lib/themes";

const LION_GLB_PATH = "/models/lion-macro.glb";
const DRACO_DECODER_URL = "https://www.gstatic.com/draco/versioned/decoders/1.5.7/";
const BASIS_TRANSCODER_URL = "https://cdn.jsdelivr.net/npm/three@0.184.0/examples/jsm/libs/basis/";
const CA_OFFSET = new THREE.Vector2(0.00035, 0.00035);
const NECK_PIVOT = new THREE.Vector3(0, -0.06, -0.38);

let sharedKtx2Loader: KTX2Loader | null = null;

interface PointerFocusState {
  x: number;
  y: number;
  hovering: boolean;
  lastMoveAt: number;
  pokeBlinkAt: number;
}

/** Offline-safe ErrorBoundary so WebGL / HDRI never crashes the dashboard. */
class Safe3DBoundary extends Component<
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
    <Environment environmentIntensity={0.24} resolution={128}>
      <Lightformer form="circle" intensity={3.6} color="#ffe4b5" scale={4} position={[3, 2.2, 2.5]} target={[0, 0.12, 0.5]} />
      <Lightformer form="ring" intensity={2.4} color="#f59e0b" scale={5} position={[-3, 1.4, -2]} target={[0, 0.12, 0.5]} />
      <Lightformer form="rect" intensity={1.2} color="#b45309" scale={[6, 2, 1]} position={[0, -2.5, -1.5]} target={[0, 0, 0]} />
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
    <Safe3DBoundary fallback={<ProceduralSunsetFallback />}>
      <Suspense fallback={<ProceduralSunsetFallback />}>
        <Environment preset="sunset" environmentIntensity={0.22} />
      </Suspense>
    </Safe3DBoundary>
  );
}

/** Telephoto portrait framing (fov: 28) sized cleanly inside the Guardian Card so full head & mane have room to turn. */
function GuardianPortraitCamera() {
  const { camera, size } = useThree();
  useEffect(() => {
    const aspect = size.width / Math.max(1, size.height);
    // Zoom out slightly on narrower cards so ears & mane never clip during left/right head turns
    const dist = aspect < 0.85 ? 5.55 : aspect < 1.15 ? 5.05 : 4.75;
    camera.position.set(0, 0.04, dist);
    camera.lookAt(0, 0.03, 0.35);
    camera.updateProjectionMatrix();
  }, [camera, size.width, size.height]);
  return null;
}

/** Warm chiaroscuro 3-point golden lighting rig aimed at the guardian lion. */
function ChiaroscuroLightingRig() {
  const spotRef = useRef<THREE.SpotLight>(null);
  const targetObj = useMemo(() => {
    const obj = new THREE.Object3D();
    obj.position.set(-0.05, 0.1, 0.5);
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
      <ambientLight color="#1e132b" intensity={0.28} />

      {/* Key Light: warm golden-moccasin chiaroscuro from upper-right */}
      <spotLight
        ref={spotRef}
        color="#ffe4b5"
        intensity={4.2}
        angle={0.4}
        penumbra={0.9}
        decay={0.3}
        distance={16}
        position={[2.4, 1.9, 2.9]}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-bias={-0.0003}
      />

      {/* Primary Rim Light: intense amber igniting mane edges, ears, and whiskers */}
      <directionalLight color="#f59e0b" intensity={3.2} position={[-2.55, 1.38, -1.55]} />

      {/* Secondary Rim Light: deep bronze sculpting chin & neck volume */}
      <directionalLight color="#b45309" intensity={1.55} position={[0.35, -2.2, -1.2]} />
    </>
  );
}

/** Soft volumetric god-ray beam crossing the upper-right of the Guardian stage. */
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
            float alpha = edgeSoft * lengthFade * shimmer * 0.052;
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
    <group position={[1.25, 1.25, 0.15]} rotation={[0.12, 0.08, 0.62]}>
      <mesh material={rayMaterial}>
        <cylinderGeometry args={[0.28, 1.35, 4.0, 20, 1, true]} />
      </mesh>
    </group>
  );
}

/** Single-draw-call InstancedMesh rendering floating golden dust motes around the guardian lion. */
function GoldenDustInstanced({ count = 65 }: { count?: number }) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const particles = useMemo(() => {
    const list: Array<{ x: number; y: number; z: number; s: number; speed: number; phase: number }> = [];
    for (let i = 0; i < count; i++) {
      const f1 = (i * 0.61803398875) % 1;
      const f2 = (i * 0.38196601125) % 1;
      const f3 = (i * 0.75487766624) % 1;
      list.push({
        x: (f1 - 0.5) * 2.5,
        y: (f2 - 0.5) * 2.3,
        z: 0.15 + f3 * 1.35,
        s: 0.0032 + (i % 4) * 0.001,
        speed: 0.15 + (i % 6) * 0.025,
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
      const y = ((p.y + t * p.speed * 0.11 + 1.25) % 2.5) - 1.25;
      const x = p.x + Math.sin(t * 0.38 + p.phase) * 0.05;
      const z = p.z + Math.cos(t * 0.3 + p.phase) * 0.04;
      const pulse = p.s * (0.72 + 0.28 * Math.sin(t * 1.2 + p.phase));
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
        opacity={0.34}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </instancedMesh>
  );
}

/** Matches GLSL lionCranialWeight(uv) exactly so wet 3D cornea domes lock 1:1 to the turning head. */
function jsCranialWeight(u: number, v: number) {
  const ex = (u - 0.5) / 0.37;
  const ey = (v - 0.43) / 0.39;
  const d = Math.hypot(ex, ey);
  const t1 = Math.max(0, Math.min(1, (d - 0.62) / (1.22 - 0.62)));
  const w = 1 - t1 * t1 * (3 - 2 * t1);
  const t2 = Math.max(0, Math.min(1, (v - 0.7) / (0.96 - 0.7)));
  const chestAnchor = 1 - t2 * t2 * (3 - 2 * t2);
  return w * chestAnchor;
}

const EYE_CRANIAL_WEIGHT = jsCranialWeight(0.389, 0.4076);

/**
 * Living Guardian Lion 3D Model:
 * - Anatomically weighted 3D cranial head turning around the cervical neck pivot (left/right vigilant patrol)
 * - Photorealistic feline upper/lower eyelid blinking (warping real upper-lid fur + lash crease + iris saccades)
 * - Wet physical 3D corneas synchronized with head rotation and eyelid closure
 * - Organic chest/mane breathing
 */
function LivingGuardianLionModel({ pointerRef }: { pointerRef: React.MutableRefObject<PointerFocusState> }) {
  const { gl } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const coreRef = useRef<THREE.Mesh>(null);
  const corneaMeshesRef = useRef<Array<{ mesh: THREE.Mesh; mat: THREE.MeshPhysicalMaterial }>>([]);

  // Shared GLSL uniforms mutated smoothly at 60-120fps in useFrame without React re-renders
  const liveUniforms = useMemo(
    () => ({
      uHeadYaw: { value: 0 },
      uHeadPitch: { value: 0 },
      uHeadRoll: { value: 0 },
      uBreath: { value: 0 },
      uBlink: { value: 0 },
      uGaze: { value: new THREE.Vector2(0, 0) },
    }),
    [],
  );

  // Autonomous patrol & mammalian blink state machine
  const patrolRef = useRef({
    targetYaw: 0,
    targetPitch: -0.02,
    targetRoll: 0,
    velYaw: 0,
    velPitch: 0,
    velRoll: 0,
    curYaw: 0,
    curPitch: -0.02,
    curRoll: 0,
    nextPatrolAt: 1.4,
    patrolStep: 0,
    // Blink state
    blinkStartAt: -10,
    blinkDuration: 0.25,
    nextBlinkAt: 2.1,
    queuedSecondBlinkAt: 0,
    lastHandledPokeAt: 0,
  });

  const extendKtx2 = useCallback(
    (loader: any) => {
      try {
        if (!sharedKtx2Loader) {
          sharedKtx2Loader = new KTX2Loader().setTranscoderPath(BASIS_TRANSCODER_URL).detectSupport(gl);
        }
        loader.setKTX2Loader(sharedKtx2Loader);
      } catch {}
    },
    [gl],
  );

  const gltf = useGLTF(LION_GLB_PATH, DRACO_DECODER_URL, true, extendKtx2);
  const clonedScene = useMemo(() => gltf.scene.clone(true), [gltf.scene]);
  const { actions } = useAnimations(gltf.animations, groupRef);

  const corneaRotMatrix = useMemo(() => new THREE.Matrix4(), []);
  const corneaEuler = useMemo(() => new THREE.Euler(0, 0, 0, "YXZ"), []);
  const corneaPivotToOrigin = useMemo(() => new THREE.Matrix4().makeTranslation(-NECK_PIVOT.x, -NECK_PIVOT.y, -NECK_PIVOT.z), []);
  const corneaOriginToPivot = useMemo(() => new THREE.Matrix4().makeTranslation(NECK_PIVOT.x, NECK_PIVOT.y, NECK_PIVOT.z), []);

  useEffect(() => {
    const disposables: THREE.Material[] = [];
    const corneas: Array<{ mesh: THREE.Mesh; mat: THREE.MeshPhysicalMaterial }> = [];

    clonedScene.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.castShadow = true;
      child.receiveShadow = true;

      const geom = child.geometry as THREE.BufferGeometry;
      if (geom?.attributes?.uv && !geom.attributes.uv1) {
        geom.setAttribute("uv1", geom.attributes.uv);
      }

      const lowerName = (child.name || "").toLowerCase();
      if (lowerName.includes("eye") || lowerName.includes("cornea") || lowerName.includes("lens")) {
        // Pure clearcoat/specular wet lens: black diffuse + AdditiveBlending eliminates milky haze over the pupil
        const eyeMat = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color("#000000"),
          emissive: new THREE.Color("#000000"),
          roughness: 0.02,
          metalness: 0.0,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          ior: 1.4,
          reflectivity: 1.0,
          envMapIntensity: 1.35,
          transparent: true,
          opacity: 0.62,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        child.material = eyeMat;
        child.matrixAutoUpdate = false;
        child.renderOrder = 2;
        corneas.push({ mesh: child, mat: eyeMat });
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
          envMapIntensity: 1.12,
          sheen: 0.88,
          sheenRoughness: 0.42,
          sheenColor: new THREE.Color("#f9bb5a"),
          clearcoat: 0.06,
          clearcoatRoughness: 0.38,
          transparent: true,
          alphaTest: 0.01,
          depthWrite: true,
          side: THREE.DoubleSide,
        });

        furMat.onBeforeCompile = (shader) => {
          shader.uniforms.uHeadYaw = liveUniforms.uHeadYaw;
          shader.uniforms.uHeadPitch = liveUniforms.uHeadPitch;
          shader.uniforms.uHeadRoll = liveUniforms.uHeadRoll;
          shader.uniforms.uBreath = liveUniforms.uBreath;
          shader.uniforms.uBlink = liveUniforms.uBlink;
          shader.uniforms.uGaze = liveUniforms.uGaze;

          // 1) Vertex shader: anatomical 3D cranial head turning, 3D eyelid skin blink deformation, and chest breathing
          shader.vertexShader = shader.vertexShader.replace(
            "#include <common>",
            /* glsl */ `
              #include <common>
              uniform float uHeadYaw;
              uniform float uHeadPitch;
              uniform float uHeadRoll;
              uniform float uBreath;
              uniform float uBlink;

              mat3 lionEulerYXZ(float yaw, float pitch, float roll) {
                float cy = cos(yaw), sy = sin(yaw);
                float cx = cos(pitch), sx = sin(pitch);
                float cz = cos(roll), sz = sin(roll);
                mat3 ry = mat3(cy, 0.0, -sy,  0.0, 1.0, 0.0,  sy, 0.0, cy);
                mat3 rx = mat3(1.0, 0.0, 0.0,  0.0, cx, sx,  0.0, -sx, cx);
                mat3 rz = mat3(cz, sz, 0.0,  -sz, cz, 0.0,  0.0, 0.0, 1.0);
                return ry * rx * rz;
              }

              float lionCranialWeight(vec2 uvCoord) {
                vec2 ell = (uvCoord - vec2(0.5, 0.43)) / vec2(0.37, 0.39);
                float d = length(ell);
                float w = 1.0 - smoothstep(0.62, 1.22, d);
                float chestAnchor = 1.0 - smoothstep(0.70, 0.96, uvCoord.y);
                return w * chestAnchor;
              }

              void lionEyelidSkinWeights(vec2 uvCoord, out float upperLidW, out float lowerLidW, out float browW) {
                vec2 cL = vec2(0.3890, 0.4076);
                vec2 cR = vec2(0.6110, 0.4076);
                vec2 c = uvCoord.x < 0.5 ? cL : cR;

                // Upper eyelid & supraorbital skin fold above the eye
                vec2 dUpper = (uvCoord - vec2(c.x, c.y - 0.018)) / vec2(0.056, 0.038);
                upperLidW = 1.0 - smoothstep(0.25, 1.0, length(dUpper));

                // Lower eyelid & upper cheek lift
                vec2 dLower = (uvCoord - vec2(c.x, c.y + 0.024)) / vec2(0.052, 0.028);
                lowerLidW = 1.0 - smoothstep(0.25, 1.0, length(dLower));

                // Subtle brow skin pull above the upper lid
                vec2 dBrow = (uvCoord - vec2(c.x, c.y - 0.052)) / vec2(0.072, 0.042);
                browW = 1.0 - smoothstep(0.20, 1.0, length(dBrow));
              }
            `,
          );

          shader.vertexShader = shader.vertexShader.replace(
            "#include <beginnormal_vertex>",
            /* glsl */ `
              #include <beginnormal_vertex>
              float lionHeadW = lionCranialWeight(uv);
              mat3 lionHeadRot = lionEulerYXZ(
                uHeadYaw * lionHeadW,
                uHeadPitch * lionHeadW,
                uHeadRoll * lionHeadW
              );
              float lionUpperLidW = 0.0;
              float lionLowerLidW = 0.0;
              float lionBrowW = 0.0;
              lionEyelidSkinWeights(uv, lionUpperLidW, lionLowerLidW, lionBrowW);
              objectNormal.y += (lionUpperLidW * 0.22 - lionLowerLidW * 0.14) * uBlink;
              objectNormal = normalize(lionHeadRot * normalize(objectNormal));
            `,
          );

          shader.vertexShader = shader.vertexShader.replace(
            "#include <begin_vertex>",
            /* glsl */ `
              #include <begin_vertex>
              // Physical 3D skin deformation for eyelids & brow during blink
              transformed.y -= uBlink * (lionUpperLidW * 0.072 + lionBrowW * 0.018);
              transformed.z += uBlink * (lionUpperLidW * 0.020 + lionLowerLidW * 0.008);
              transformed.y += uBlink * (lionLowerLidW * 0.026);

              vec3 lionNeckPivot = vec3(0.0, -0.06, -0.38);
              transformed = lionNeckPivot + lionHeadRot * (transformed - lionNeckPivot);
              float chestHeave = smoothstep(0.46, 0.86, uv.y) * (1.0 - smoothstep(0.86, 0.99, uv.y));
              transformed.z += uBreath * 0.036 * chestHeave;
              transformed.y += uBreath * 0.014 * (0.35 + 0.65 * lionHeadW);
            `,
          );

          // 2) Fragment shader: photorealistic feline upper/lower eyelid blink + living iris gaze saccades + SSS
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <common>",
            /* glsl */ `
              #include <common>
              uniform float uBlink;
              uniform vec2 uGaze;

              vec2 computeLionEyeUv(vec2 rawUv, out float lashDarken, out float lidShadow) {
                lashDarken = 0.0;
                lidShadow = 0.0;
                bool isLeft = rawUv.x < 0.5;
                vec2 center = isLeft ? vec2(0.3890, 0.4076) : vec2(0.6110, 0.4076);
                float tilt = isLeft ? 0.14 : -0.14;
                vec2 radii = vec2(0.0325, 0.0248);

                vec2 d = rawUv - center;
                if (abs(d.x) > 0.048 || abs(d.y) > 0.042) return rawUv;

                float ct = cos(tilt), st = sin(tilt);
                vec2 dr = vec2(d.x * ct - d.y * st, d.x * st + d.y * ct);
                vec2 p = dr / radii;
                if (abs(p.x) >= 1.05) return rawUv;

                float halfH = sqrt(max(0.0, 1.0 - p.x * p.x * 0.88));
                if (abs(p.y) >= halfH * 1.05) return rawUv;

                float closeAmt = clamp(uBlink, 0.0, 1.0);
                float meetY = 0.36 * halfH;
                float upperEdge = mix(-halfH * 1.03, meetY, closeAmt);
                float lowerEdge = mix(halfH * 1.03, meetY, closeAmt);

                if (p.y < upperEdge) {
                  // Upper furry eyelid sweeps smoothly downward over the eyeball
                  float distFromMargin = upperEdge - p.y;
                  lashDarken = smoothstep(0.22, 0.0, distFromMargin) * (0.42 + 0.48 * closeAmt);
                  float srcV = center.y - radii.y * (1.28 + distFromMargin * 0.38);
                  return vec2(rawUv.x, srcV);
                }
                if (p.y > lowerEdge) {
                  // Lower eyelid rises gently to meet upper lid
                  float distFromMargin = p.y - lowerEdge;
                  lashDarken = smoothstep(0.20, 0.0, distFromMargin) * (0.35 + 0.45 * closeAmt);
                  float srcV = center.y + radii.y * (1.22 + distFromMargin * 0.34);
                  return vec2(rawUv.x, srcV);
                }

                // Open eye slit: soft upper-lash shadow + living iris/pupil gaze shift
                lidShadow = smoothstep(0.32, 0.0, p.y - upperEdge) * (0.14 + 0.48 * closeAmt);
                float irisMask = 1.0 - smoothstep(0.38, 0.84, length(p));
                return rawUv - uGaze * irisMask * vec2(0.0082, 0.0056);
              }
            `,
          );

          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <map_fragment>",
            /* glsl */ `
              #ifdef USE_MAP
                float lionLashDarken = 0.0;
                float lionLidShadow = 0.0;
                vec2 lionWarpedMapUv = computeLionEyeUv(vMapUv, lionLashDarken, lionLidShadow);
                vec4 sampledDiffuseColor = texture2D( map, lionWarpedMapUv );
                sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, vec3(0.025, 0.016, 0.012), clamp(lionLashDarken, 0.0, 0.92));
                sampledDiffuseColor.rgb *= (1.0 - clamp(lionLidShadow, 0.0, 0.65));
                diffuseColor *= sampledDiffuseColor;
              #endif
            `,
          );

          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <normal_fragment_maps>",
            shader.fragmentShader.includes("vNormalMapUv")
              ? /* glsl */ `
                float dummyLashN = 0.0;
                float dummyShadowN = 0.0;
                vec2 lionWarpedNormalUv = computeLionEyeUv(vNormalMapUv, dummyLashN, dummyShadowN);
                #ifdef USE_NORMALMAP_TANGENTSPACE
                  vec3 mapN = texture2D( normalMap, lionWarpedNormalUv ).xyz * 2.0 - 1.0;
                  mapN.xy *= normalScale;
                  normal = normalize( tbn * mapN );
                #endif
              `
              : "#include <normal_fragment_maps>",
          );

          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <lights_fragment_end>",
            /* glsl */ `
              #include <lights_fragment_end>
              float sssRim = pow(1.0 - saturate(dot(normal, geometryViewDir)), 2.35);
              reflectedLight.directDiffuse += vec3(0.44, 0.20, 0.03) * sssRim * 0.28;
            `,
          );
        };

        furMat.customProgramCacheKey = () => "lion-guardian-pbr-turn-blink-v3";
        child.material = furMat;
        disposables.push(furMat);
      }
    });

    corneaMeshesRef.current = corneas;
    return () => {
      for (const m of disposables) m.dispose();
    };
  }, [clonedScene, liveUniforms]);

  // Play embedded .glb idle clip slowly
  useEffect(() => {
    for (const action of Object.values(actions)) {
      if (!action) continue;
      action.reset();
      action.timeScale = 0.55;
      action.play();
    }
  }, [actions]);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(0.05, rawDelta);
    const t = clock.getElapsedTime();
    const st = patrolRef.current;
    const ptr = pointerRef.current;

    // 1) Trigger immediate natural blink if user clicked/tapped the Guardian Card
    if (ptr.pokeBlinkAt > st.lastHandledPokeAt) {
      st.lastHandledPokeAt = ptr.pokeBlinkAt;
      st.blinkStartAt = t;
      st.blinkDuration = 0.34; // calm protective acknowledgment blink
      st.nextBlinkAt = t + 3.2 + Math.random() * 2.4;
    }

    // 2) Autonomous Guardian Patrol vs Interactive Pointer Attention
    const pointerRecentlyActive = ptr.hovering || performance.now() - ptr.lastMoveAt < 1800;
    if (pointerRecentlyActive) {
      st.targetYaw = THREE.MathUtils.clamp(ptr.x * 0.25, -0.26, 0.26);
      st.targetPitch = THREE.MathUtils.clamp(-ptr.y * 0.1 - 0.02, -0.12, 0.09);
      st.targetRoll = THREE.MathUtils.clamp(-ptr.x * 0.045, -0.05, 0.05);
    } else if (t >= st.nextPatrolAt) {
      // Cycle through lifelike guardian patrol poses: left watch -> direct -> right watch -> alert scan
      const poses = [
        { yaw: -0.23, pitch: -0.02, roll: -0.032 }, // Watching left (sidebar / entrance)
        { yaw: 0.02, pitch: -0.045, roll: 0.0 },    // Regal direct gaze at owner
        { yaw: 0.24, pitch: -0.025, roll: 0.032 },  // Watching right (sales chart & metrics)
        { yaw: -0.12, pitch: 0.03, roll: -0.018 },  // Checking lower ledger / transactions
        { yaw: 0.16, pitch: -0.06, roll: 0.022 },   // Alert proud chin-lift scan
      ];
      const prevYaw = st.targetYaw;
      st.patrolStep = (st.patrolStep + 1 + Math.floor(Math.random() * 2)) % poses.length;
      const chosen = poses[st.patrolStep];
      st.targetYaw = chosen.yaw + (Math.random() - 0.5) * 0.04;
      st.targetPitch = chosen.pitch + (Math.random() - 0.5) * 0.02;
      st.targetRoll = chosen.roll;
      st.nextPatrolAt = t + 2.7 + Math.random() * 2.3;

      // Real lions frequently blink right as they begin a larger head sweep
      if (Math.abs(st.targetYaw - prevYaw) > 0.18 && t - st.blinkStartAt > 1.3 && Math.random() < 0.55) {
        st.blinkStartAt = t + 0.04;
        st.blinkDuration = 0.23;
        st.nextBlinkAt = t + 3.0 + Math.random() * 2.8;
      }
    }

    // 3) Mammalian Blink Scheduler (single blink, occasional double blink, occasional slow calm blink)
    if (st.queuedSecondBlinkAt > 0 && t >= st.queuedSecondBlinkAt) {
      st.blinkStartAt = t;
      st.blinkDuration = 0.21;
      st.queuedSecondBlinkAt = 0;
    } else if (t >= st.nextBlinkAt) {
      st.blinkStartAt = t;
      const roll = Math.random();
      if (roll < 0.18) {
        // Double blink
        st.blinkDuration = 0.2;
        st.queuedSecondBlinkAt = t + 0.29;
        st.nextBlinkAt = t + 3.8 + Math.random() * 3.0;
      } else if (roll < 0.38) {
        // Slow regal protective blink
        st.blinkDuration = 0.44;
        st.nextBlinkAt = t + 4.0 + Math.random() * 2.8;
      } else {
        // Normal crisp blink
        st.blinkDuration = 0.24;
        st.nextBlinkAt = t + 2.9 + Math.random() * 3.1;
      }
    }

    // Compute asymmetric mammalian blink curve: fast close (32% of duration), brief hold, smooth open (68%)
    let blinkVal = 0;
    const elapsedBlink = t - st.blinkStartAt;
    if (elapsedBlink >= 0 && elapsedBlink <= st.blinkDuration) {
      const p = elapsedBlink / st.blinkDuration;
      if (p < 0.34) {
        const k = p / 0.34;
        blinkVal = k * k * (3 - 2 * k);
      } else if (p < 0.44) {
        blinkVal = 1.0;
      } else {
        const k = (p - 0.44) / 0.56;
        blinkVal = 1.0 - (1.0 - Math.pow(1.0 - k, 2.2));
      }
    }
    liveUniforms.uBlink.value = blinkVal;

    // 4) Saccadic Eye-Lead: eyes dart quickly toward target BEFORE heavy head finishes turning
    const desiredGazeX = THREE.MathUtils.clamp((st.targetYaw - st.curYaw * 0.35) * 3.4, -1.0, 1.0);
    const desiredGazeY = THREE.MathUtils.clamp((st.targetPitch - st.curPitch * 0.35) * 3.2, -0.85, 0.85);
    liveUniforms.uGaze.value.x = THREE.MathUtils.lerp(liveUniforms.uGaze.value.x, desiredGazeX, 1 - Math.exp(-dt * 14));
    liveUniforms.uGaze.value.y = THREE.MathUtils.lerp(liveUniforms.uGaze.value.y, desiredGazeY, 1 - Math.exp(-dt * 14));

    // 5) Critically-damped heavy feline head inertia (smooth natural acceleration & deceleration)
    const stiffness = 6.5;
    const damping = 4.6;
    const accYaw = (st.targetYaw - st.curYaw) * stiffness - st.velYaw * damping;
    const accPitch = (st.targetPitch - st.curPitch) * stiffness - st.velPitch * damping;
    const accRoll = (st.targetRoll - st.curRoll) * stiffness - st.velRoll * damping;

    st.velYaw += accYaw * dt;
    st.velPitch += accPitch * dt;
    st.velRoll += accRoll * dt;

    st.curYaw += st.velYaw * dt;
    st.curPitch += st.velPitch * dt;
    st.curRoll += st.velRoll * dt;

    // Organic breathing wave
    const breathPhase = Math.sin(t * 1.15);
    const breathNorm = breathPhase * 0.5 + 0.5;

    liveUniforms.uHeadYaw.value = st.curYaw;
    liveUniforms.uHeadPitch.value = st.curPitch + Math.cos(t * 1.15) * 0.008;
    liveUniforms.uHeadRoll.value = st.curRoll;
    liveUniforms.uBreath.value = breathNorm;

    // 6) Sync 3D wet physical corneas with cranial rotation & hide reflection smoothly behind closed eyelids
    corneaEuler.set(
      liveUniforms.uHeadPitch.value * EYE_CRANIAL_WEIGHT,
      liveUniforms.uHeadYaw.value * EYE_CRANIAL_WEIGHT,
      liveUniforms.uHeadRoll.value * EYE_CRANIAL_WEIGHT,
      "YXZ",
    );
    corneaRotMatrix.makeRotationFromEuler(corneaEuler);
    corneaRotMatrix.premultiply(corneaOriginToPivot);
    corneaRotMatrix.multiply(corneaPivotToOrigin);

    const lidCover = THREE.MathUtils.smoothstep(blinkVal, 0.12, 0.58);
    for (const { mesh, mat } of corneaMeshesRef.current) {
      mesh.matrix.copy(corneaRotMatrix);
      mesh.matrix.elements[13] += breathNorm * 0.014 * (0.35 + 0.65 * EYE_CRANIAL_WEIGHT);
      mesh.matrixWorldNeedsUpdate = true;
      mat.opacity = 0.62 * (1 - lidCover);
    }

    // Sync solid matte-black inner cranium/neck core with the turning head so no hollow gap ever appears
    if (coreRef.current) {
      coreRef.current.rotation.set(
        liveUniforms.uHeadPitch.value * 0.72,
        liveUniforms.uHeadYaw.value * 0.72,
        liveUniforms.uHeadRoll.value * 0.72,
        "YXZ",
      );
    }

    // Subtle whole-bust micro-sway
    if (groupRef.current) {
      groupRef.current.position.y = Math.sin(t * 1.15) * 0.008;
    }
  });

  return (
    <group ref={groupRef} position={[0, 0.02, 0]}>
      <primitive object={clonedScene} />
      {/* Solid matte-black inner cranium/neck core blocking any backface or silhouette gaps during head turns */}
      <mesh ref={coreRef} position={[0, -0.04, -0.18]} scale={[0.84, 0.92, 0.36]}>
        <sphereGeometry args={[1, 28, 28]} />
        <meshStandardMaterial color="#050505" roughness={1} metalness={0} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

/**
 * Dedicated Guardian Lion 3D Card exclusively for Pahola Maza's Minimarket PH dashboard.
 * Renders the hyperrealistic breathing, head-turning, blinking 3D golden lion inside its own glazed stage card.
 */
export function LionGuardianCard({ className = "" }: { className?: string }) {
  const { theme } = useSyncroTheme();
  const cardRef = useRef<HTMLDivElement>(null);
  const [docVisible, setDocVisible] = useState(true);
  const [inView, setInView] = useState(true);

  const pointerRef = useRef<PointerFocusState>({
    x: 0,
    y: 0,
    hovering: false,
    lastMoveAt: 0,
    pokeBlinkAt: 0,
  });

  const isExclusiveMinimarketPh = theme.id === "minimarket-ph" && isThemeAllowed(theme);

  useEffect(() => {
    if (!isExclusiveMinimarketPh) return;
    const onVis = () => setDocVisible(!document.hidden);
    onVis();
    document.addEventListener("visibilitychange", onVis);

    const el = cardRef.current;
    let io: IntersectionObserver | null = null;
    if (el && typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.05 });
      io.observe(el);
    }
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      io?.disconnect();
    };
  }, [isExclusiveMinimarketPh]);

  if (!isExclusiveMinimarketPh) return null;

  const active = docVisible && inView;

  return (
    <div
      ref={cardRef}
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        pointerRef.current.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointerRef.current.y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
        pointerRef.current.hovering = true;
        pointerRef.current.lastMoveAt = performance.now();
      }}
      onPointerLeave={() => {
        pointerRef.current.hovering = false;
      }}
      onPointerDown={() => {
        pointerRef.current.pokeBlinkAt = performance.now();
      }}
      style={{
        background:
          "radial-gradient(120% 120% at 50% 35%, #131836 0%, #090C1E 62%, #050714 100%)",
        boxShadow:
          "inset 0 0 0 1px rgba(246, 214, 115, 0.16), inset 0 2px 3px rgba(248, 237, 195, 0.08), 0 16px 36px -12px rgba(0, 4, 36, 0.72)",
      }}
      className={`group relative flex min-h-[340px] h-full w-full flex-col justify-between overflow-hidden rounded-[22px] select-none cursor-pointer ${className}`}
    >
      {/* Top glazed porcelain specular highlight */}
      <span className="pointer-events-none absolute left-6 top-1.5 z-20 h-1.5 w-24 rounded-full bg-white/15 blur-[1.5px]" />

      {/* 3D Living Lion Stage (clean card without text overlays) */}
      <div className="absolute inset-0 z-10">
        <Safe3DBoundary fallback={null}>
          <Canvas
            frameloop={active ? "always" : "never"}
            shadows="soft"
            dpr={[1, 1.75]}
            camera={{ fov: 28, position: [0, 0.04, 4.95], near: 0.1, far: 30 }}
            gl={{
              alpha: true,
              antialias: true,
              powerPreference: "high-performance",
              toneMapping: THREE.ACESFilmicToneMapping,
              toneMappingExposure: 1.08,
            }}
          >
            <GuardianPortraitCamera />
            <SafeSunsetEnvironment />
            <ChiaroscuroLightingRig />
            <VolumetricGodRays />
            <GoldenDustInstanced count={65} />

            <Suspense fallback={null}>
              <LivingGuardianLionModel pointerRef={pointerRef} />
            </Suspense>

            <ContactShadows
              position={[0, -1.28, 0]}
              opacity={0.5}
              scale={4.8}
              blur={2.6}
              far={2.4}
              color="#02030d"
              frames={1}
            />

            <EffectComposer multisampling={0}>
              <SMAA />
              <Bloom intensity={0.24} luminanceThreshold={0.84} mipmapBlur />
              <ChromaticAberration offset={CA_OFFSET} radialModulation modulationOffset={0.55} />
              <Noise opacity={0.018} blendFunction={BlendFunction.SOFT_LIGHT} />
              <Vignette darkness={0.62} offset={0.24} />
            </EffectComposer>
          </Canvas>
        </Safe3DBoundary>
      </div>

      {/* Subtle bottom vignette blending */}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-16"
        style={{
          background: "linear-gradient(to top, rgba(5, 7, 20, 0.72) 0%, transparent 100%)",
        }}
      />
    </div>
  );
}

export const LionBackground = LionGuardianCard;
export default LionGuardianCard;
