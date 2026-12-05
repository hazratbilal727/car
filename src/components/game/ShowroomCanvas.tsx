import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { CAR_SPECS, getCarSpec } from '../../data/cars';
import { usePlayerStore } from '../../store/playerStore';
import { useSettingsStore } from '../../store/settingsStore';
import { createProceduralCar, ProceduralCarRig } from '../../systems/procedural/ProceduralCar';
import {
  applyStudioEnvironment,
  createConfiguredRenderer,
  detectSoftwareGl,
  resolveEffectiveQuality,
  startPacedLoop,
} from '../../systems/rendering/rendererUtils';

export type SwitchDirection = 'prev' | 'next' | 'none';

interface ShowroomCanvasProps {
  mode: 'menu' | 'garage';
  previewCarId?: string;
  switchDirection?: SwitchDirection;
}

interface ExitingCarState {
  rig: ProceduralCarRig;
  dirSign: number;
  progress: number;
  startYaw: number;
  slideDistance: number;
}

function getOptimalGarageFraming(carId: string, outCamPos: THREE.Vector3, outTarget: THREE.Vector3) {
  const spec = getCarSpec(carId);
  const { width, height, length } = spec.physics.dimensions;
  const maxSpan = Math.max(length * 0.96, width * 1.65, height * 2.15, 4.2);
  const distScale = maxSpan / 4.45;
  outCamPos.set(3.65 * distScale, 1.28 + height * 0.20, 4.15 * distScale);
  outTarget.set(0, Math.max(0.46, height * 0.44), 0);
}

export function ShowroomCanvas({
  mode,
  previewCarId,
  switchDirection = 'none',
}: ShowroomCanvasProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const selectedCarId = usePlayerStore((s) => s.selectedCarId);
  const activeCarId = previewCarId ?? selectedCarId;
  const carConfigs = usePlayerStore((s) => s.carConfigs);
  const qualitySetting = useSettingsStore((s) => s.quality);

  const switchDirRef = useRef<SwitchDirection>(switchDirection);
  switchDirRef.current = switchDirection;
  const prevCarIdRef = useRef<string | null>(null);

  const sceneRefs = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    carRig: ProceduralCarRig | null;
    exitingRig: ExitingCarState | null;
    turntableGroup: THREE.Group;
    isSoftwareGl: boolean;
    controls: OrbitControls;
    camera: THREE.PerspectiveCamera;
    userInteracting: boolean;
    idlePauseUntil: number;
    carYaw: number;
    enterOffsetX: number;
    enterScale: number;
    cameraBlendActive: boolean;
    desiredCamPos: THREE.Vector3;
    desiredTarget: THREE.Vector3;
    elapsed: number;
  } | null>(null);

  // Initialize studio scene once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const quality = resolveEffectiveQuality(qualitySetting, isSoftwareGl);
    const renderer = createConfiguredRenderer(container, isSoftwareGl, quality);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost, false);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070a10);
    scene.fog = new THREE.FogExp2(0x070a10, 0.028);

    const envTex = applyStudioEnvironment(renderer, scene, 0.68);

    const camera = new THREE.PerspectiveCamera(
      modeRef.current === 'garage' ? 38 : 42,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.1,
      120
    );

    const desiredCamPos = new THREE.Vector3(3.65, 1.38, 4.15);
    const desiredTarget = new THREE.Vector3(0, 0.56, 0);
    getOptimalGarageFraming(activeCarId, desiredCamPos, desiredTarget);
    camera.position.copy(desiredCamPos);

    // Three-point studio lighting + calibrated overhead pavilion softboxes
    const keyLight = new THREE.DirectionalLight(0xfff4e6, 1.95);
    keyLight.position.set(5.5, 8.5, 5.5);
    keyLight.castShadow = !isSoftwareGl && quality !== 'low';
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 30;
    const d = 7.8;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const fillLight = new THREE.HemisphereLight(0x9ec5f8, 0x151a24, 0.72);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.25);
    rimLight.position.set(-6.5, 3.8, -6.5);
    scene.add(rimLight);

    const warmRim = new THREE.DirectionalLight(0xf59e0b, 0.55);
    warmRim.position.set(6.0, 2.2, -5.5);
    scene.add(warmRim);

    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const overheadMain = new THREE.RectAreaLight(0xffffff, 2.1, 8.0, 2.4);
      overheadMain.position.set(0, 5.1, 0);
      overheadMain.lookAt(0, 0, 0);
      scene.add(overheadMain);

      const overheadSide = new THREE.RectAreaLight(0xdbeafe, 1.1, 6.5, 1.1);
      overheadSide.position.set(-4.2, 3.6, 2.8);
      overheadSide.lookAt(0, 0.7, 0);
      scene.add(overheadSide);
    }

    // Showroom Floor
    const floorGeo = new THREE.PlaneGeometry(90, 90);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x090d14,
      roughness: 0.30,
      metalness: 0.52,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.receiveShadow = true;
    scene.add(floor);

    // Outer showroom floor reflection ring & architectural light strips
    const outerRingGeo = new THREE.RingGeometry(5.65, 5.74, 72);
    outerRingGeo.rotateX(-Math.PI / 2);
    const outerRingMat = new THREE.MeshBasicMaterial({
      color: 0x1e293b,
      side: THREE.DoubleSide,
    });
    const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
    outerRing.position.y = 0.008;
    scene.add(outerRing);

    const overheadStripGeo = new THREE.BoxGeometry(7.6, 0.06, 0.28);
    const overheadStripMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
    const stripFront = new THREE.Mesh(overheadStripGeo, overheadStripMat);
    stripFront.position.set(0, 5.15, 1.35);
    scene.add(stripFront);
    const stripRear = new THREE.Mesh(overheadStripGeo, overheadStripMat);
    stripRear.position.set(0, 5.15, -1.35);
    scene.add(stripRear);

    // Subtle studio backdrop curved ribs
    const pillarGeo = new THREE.BoxGeometry(0.14, 5.2, 0.28);
    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0x131a26,
      roughness: 0.4,
      metalness: 0.7,
    });
    const pillarAccentGeo = new THREE.BoxGeometry(0.04, 4.4, 0.04);
    const pillarAccentMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const pillarsGroup = new THREE.Group();
    const pillarCount = 10;
    for (let i = 0; i < pillarCount; i++) {
      const a = (i / pillarCount) * Math.PI * 2;
      const px = Math.sin(a) * 14.5;
      const pz = Math.cos(a) * 14.5;
      const p = new THREE.Mesh(pillarGeo, pillarMat);
      p.position.set(px, 2.6, pz);
      p.lookAt(0, 2.6, 0);
      pillarsGroup.add(p);

      const accent = new THREE.Mesh(pillarAccentGeo, pillarAccentMat);
      accent.position.set(Math.sin(a) * 14.32, 2.4, Math.cos(a) * 14.32);
      accent.lookAt(0, 2.4, 0);
      pillarsGroup.add(accent);
    }
    scene.add(pillarsGroup);

    // Turntable Podium Group
    const turntableGroup = new THREE.Group();
    scene.add(turntableGroup);

    const plinthGeo = new THREE.CylinderGeometry(5.05, 5.35, 0.07, 64);
    plinthGeo.translate(0, 0.035, 0);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0x111722,
      roughness: 0.34,
      metalness: 0.72,
    });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.receiveShadow = true;
    turntableGroup.add(plinth);

    const deckGeo = new THREE.CylinderGeometry(4.70, 4.86, 0.06, 64);
    deckGeo.translate(0, 0.1, 0);
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0x182030,
      roughness: 0.22,
      metalness: 0.78,
    });
    const deck = new THREE.Mesh(deckGeo, deckMat);
    deck.receiveShadow = true;
    turntableGroup.add(deck);

    const amberRingGeo = new THREE.RingGeometry(4.68, 4.75, 72);
    amberRingGeo.rotateX(-Math.PI / 2);
    const amberRingMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      side: THREE.DoubleSide,
    });
    const amberRing = new THREE.Mesh(amberRingGeo, amberRingMat);
    amberRing.position.y = 0.132;
    turntableGroup.add(amberRing);

    const innerRingGeo = new THREE.RingGeometry(3.85, 3.89, 64);
    innerRingGeo.rotateX(-Math.PI / 2);
    const innerRingMat = new THREE.MeshBasicMaterial({
      color: 0x334155,
      side: THREE.DoubleSide,
    });
    const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
    innerRing.position.y = 0.132;
    turntableGroup.add(innerRing);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(desiredTarget);
    controls.enablePan = false;
    controls.minDistance = 3.1;
    controls.maxDistance = 15.5;
    controls.minPolarAngle = 0.22;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.065;

    const onControlsStart = () => {
      const refs = sceneRefs.current;
      if (!refs) return;
      refs.userInteracting = true;
      refs.cameraBlendActive = false;
    };
    const onControlsEnd = () => {
      const refs = sceneRefs.current;
      if (!refs) return;
      refs.userInteracting = false;
      refs.idlePauseUntil = refs.elapsed + 1.8;
    };
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('end', onControlsEnd);

    sceneRefs.current = {
      renderer,
      scene,
      carRig: null,
      exitingRig: null,
      turntableGroup,
      isSoftwareGl,
      controls,
      camera,
      userInteracting: false,
      idlePauseUntil: 0,
      carYaw: 0.48,
      enterOffsetX: 0,
      enterScale: 1,
      cameraBlendActive: false,
      desiredCamPos,
      desiredTarget,
      elapsed: 0,
    };

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    // Pre-allocated vectors for zero-GC animation loop
    const camRight = new THREE.Vector3();
    const camForward = new THREE.Vector3();
    const worldUp = new THREE.Vector3(0, 1, 0);

    const loop = startPacedLoop(renderer, isSoftwareGl, (dt, elapsed) => {
      const refs = sceneRefs.current;
      if (!refs) return;
      refs.elapsed = elapsed;
      const currentMode = modeRef.current;

      const targetFov = currentMode === 'garage' ? 38 : 42;
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
        camera.updateProjectionMatrix();
      }

      controls.enabled = currentMode === 'garage';

      if (currentMode === 'menu') {
        const angle = elapsed * 0.24 + 0.65;
        const radius = 5.8;
        camera.position.set(
          Math.sin(angle) * radius + 0.85,
          1.72 + Math.sin(elapsed * 0.4) * 0.14,
          Math.cos(angle) * radius
        );
        camera.lookAt(-0.55, 0.6, 0);
        refs.carYaw = 0.48;
      } else {
        if (refs.cameraBlendActive && !refs.userInteracting) {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, refs.desiredCamPos.x, 5.5, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, refs.desiredCamPos.y, 5.5, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, refs.desiredCamPos.z, 5.5, dt);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, refs.desiredTarget.x, 6.5, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, refs.desiredTarget.y, 6.5, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, refs.desiredTarget.z, 6.5, dt);
          if (camera.position.distanceToSquared(refs.desiredCamPos) < 0.0008) {
            refs.cameraBlendActive = false;
          }
        }
        controls.update();

        // Smooth idle turntable rotation when not actively dragging
        if (!refs.userInteracting && elapsed > refs.idlePauseUntil) {
          refs.carYaw += dt * 0.24;
        }
      }

      // Compute camera lateral axis for smooth slide-in/out stage transitions
      camera.getWorldDirection(camForward);
      camRight.crossVectors(camForward, worldUp).normalize();

      // Update active hero car transition & turntable rotation
      if (refs.carRig) {
        refs.enterOffsetX = THREE.MathUtils.damp(refs.enterOffsetX, 0, 10.5, dt);
        refs.enterScale = THREE.MathUtils.damp(refs.enterScale, 1, 11.5, dt);
        if (Math.abs(refs.enterOffsetX) < 0.002) refs.enterOffsetX = 0;
        if (Math.abs(1 - refs.enterScale) < 0.001) refs.enterScale = 1;

        refs.carRig.root.position.set(
          camRight.x * refs.enterOffsetX,
          0.13,
          camRight.z * refs.enterOffsetX
        );
        refs.carRig.root.rotation.y = refs.carYaw;
        refs.carRig.root.scale.setScalar(refs.enterScale);
      }

      // Update exiting car slide-out & dispose once cleared
      if (refs.exitingRig) {
        refs.exitingRig.progress += dt / 0.24;
        const p = Math.min(1, refs.exitingRig.progress);
        const eased = 1 - Math.pow(1 - p, 2);
        const slideDist = -refs.exitingRig.dirSign * refs.exitingRig.slideDistance * eased;
        const sc = Math.max(0.75, 1 - 0.16 * eased);

        refs.exitingRig.rig.root.position.set(
          camRight.x * slideDist,
          0.13,
          camRight.z * slideDist
        );
        refs.exitingRig.rig.root.rotation.y = refs.exitingRig.startYaw;
        refs.exitingRig.rig.root.scale.setScalar(sc);

        if (p >= 1) {
          scene.remove(refs.exitingRig.rig.root);
          refs.exitingRig.rig.dispose();
          refs.exitingRig = null;
        }
      }

      turntableGroup.rotation.y = refs.carYaw;
      renderer.render(scene, camera);
    });

    return () => {
      loop.stop();
      window.removeEventListener('resize', handleResize);
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('end', onControlsEnd);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      controls.dispose();

      if (sceneRefs.current?.exitingRig) {
        scene.remove(sceneRefs.current.exitingRig.rig.root);
        sceneRefs.current.exitingRig.rig.dispose();
      }
      if (sceneRefs.current?.carRig) {
        scene.remove(sceneRefs.current.carRig.root);
        sceneRefs.current.carRig.dispose();
      }

      floorGeo.dispose();
      floorMat.dispose();
      outerRingGeo.dispose();
      outerRingMat.dispose();
      overheadStripGeo.dispose();
      overheadStripMat.dispose();
      pillarGeo.dispose();
      pillarMat.dispose();
      pillarAccentGeo.dispose();
      pillarAccentMat.dispose();
      plinthGeo.dispose();
      plinthMat.dispose();
      deckGeo.dispose();
      deckMat.dispose();
      amberRingGeo.dispose();
      amberRingMat.dispose();
      innerRingGeo.dispose();
      innerRingMat.dispose();
      envTex.dispose();
      renderer.dispose();
      sceneRefs.current = null;
      prevCarIdRef.current = null;
    };
  }, [qualitySetting]);

  // Swap/rebuild car when activeCarId or customization changes
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;

    const prevId = prevCarIdRef.current;
    const isCarSwitch = prevId !== null && prevId !== activeCarId;
    prevCarIdRef.current = activeCarId;

    // Determine directional sign (-1 for prev, +1 for next)
    let dirSign = 0;
    if (isCarSwitch) {
      if (switchDirRef.current === 'next') dirSign = 1;
      else if (switchDirRef.current === 'prev') dirSign = -1;
      else {
        const prevIdx = CAR_SPECS.findIndex((c) => c.id === prevId);
        const nextIdx = CAR_SPECS.findIndex((c) => c.id === activeCarId);
        dirSign = nextIdx >= prevIdx ? 1 : -1;
      }
    }

    // Clear any leftover exiting rig immediately so rapid clicks never accumulate rigs
    if (refs.exitingRig) {
      refs.scene.remove(refs.exitingRig.rig.root);
      refs.exitingRig.rig.dispose();
      refs.exitingRig = null;
    }

    const spec = getCarSpec(activeCarId);
    const cfg = carConfigs[activeCarId] ?? {
      paintColor: spec.defaultColor,
      paintFinish: 'metallic' as const,
      rimStyle: spec.defaultRimStyle,
      rimColor: '#cbd5e1',
      caliperColor: '#ef4444',
      spoiler: spec.defaultSpoiler,
      upgrades: { engine: 1, handling: 1, braking: 1, nitro: 1 },
    };

    if (refs.carRig) {
      if (isCarSwitch && dirSign !== 0) {
        const prevLen = prevId ? getCarSpec(prevId).physics.dimensions.length : 4.8;
        refs.exitingRig = {
          rig: refs.carRig,
          dirSign,
          progress: 0,
          startYaw: refs.carYaw,
          slideDistance: Math.max(5.4, prevLen * 1.15, spec.physics.dimensions.length * 1.05),
        };
      } else {
        refs.scene.remove(refs.carRig.root);
        refs.carRig.dispose();
      }
      refs.carRig = null;
    }

    const rig = createProceduralCar(spec, cfg, {
      renderer: refs.renderer,
      isSoftwareGl: refs.isSoftwareGl,
    });

    // Illuminate showroom DRLs, OLED tail signature & brake optics in the studio
    rig.drlMaterial.emissiveIntensity = 1.65;
    rig.tailLightMaterial.emissiveIntensity = 1.35;
    rig.brakeLightMaterial.emissiveIntensity = 2.25;
    rig.reverseLightMaterial.emissiveIntensity = 0.25;

    if (isCarSwitch && dirSign !== 0) {
      refs.enterOffsetX = dirSign * Math.max(4.8, spec.physics.dimensions.length * 1.08);
      refs.enterScale = 0.88;
      refs.carYaw = 0.48 - dirSign * 0.28;
      refs.idlePauseUntil = refs.elapsed + 0.8;
      getOptimalGarageFraming(activeCarId, refs.desiredCamPos, refs.desiredTarget);
      if (modeRef.current === 'garage' && !refs.userInteracting) {
        refs.cameraBlendActive = true;
      }
    } else {
      refs.enterOffsetX = 0;
      refs.enterScale = 1;
    }

    rig.root.position.set(0, 0.13, 0);
    rig.root.rotation.y = refs.carYaw;
    rig.root.scale.setScalar(refs.enterScale);
    refs.scene.add(rig.root);
    refs.carRig = rig;

    if (!refs.isSoftwareGl) {
      refs.renderer.compile(refs.scene, refs.camera);
    }
  }, [activeCarId, carConfigs]);

  // Smoothly transition into hero showroom framing when entering garage mode
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs || mode !== 'garage') return;
    getOptimalGarageFraming(activeCarId, refs.desiredCamPos, refs.desiredTarget);
    refs.cameraBlendActive = true;
    refs.carYaw = 0.48;
    refs.idlePauseUntil = refs.elapsed + 0.6;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  return (
    <div
      ref={mountRef}
      className="fixed inset-0 w-full h-full bg-[#070a10]"
      aria-label="3D Vehicle Showroom"
    />
  );
}
