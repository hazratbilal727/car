import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { getCarSpec } from '../../data/cars';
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

interface ShowroomCanvasProps {
  mode: 'menu' | 'garage';
  previewCarId?: string;
}

export function ShowroomCanvas({ mode, previewCarId }: ShowroomCanvasProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const selectedCarId = usePlayerStore((s) => s.selectedCarId);
  const activeCarId = previewCarId ?? selectedCarId;
  const carConfigs = usePlayerStore((s) => s.carConfigs);
  const qualitySetting = useSettingsStore((s) => s.quality);

  const sceneRefs = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    carRig: ProceduralCarRig | null;
    isSoftwareGl: boolean;
    controls: OrbitControls;
    camera: THREE.PerspectiveCamera;
  } | null>(null);

  // Initialize studio scene once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const quality = resolveEffectiveQuality(qualitySetting, isSoftwareGl);
    const renderer = createConfiguredRenderer(container, isSoftwareGl, quality);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090d14);
    scene.fog = new THREE.FogExp2(0x090d14, 0.032);

    const envTex = applyStudioEnvironment(renderer, scene, 0.58);

    const camera = new THREE.PerspectiveCamera(
      42,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.1,
      120
    );
    camera.position.set(4.6, 1.85, 5.4);

    // Three-point studio lighting + balanced RectAreaLight softbox
    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.85);
    keyLight.position.set(6, 9, 5);
    keyLight.castShadow = !isSoftwareGl && quality !== 'low';
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 26;
    const d = 5.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const hemi = new THREE.HemisphereLight(0x8bb4e8, 0x161a24, 0.65);
    scene.add(hemi);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.05);
    rimLight.position.set(-6, 4, -7);
    scene.add(rimLight);

    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const softbox = new THREE.RectAreaLight(0xffffff, 1.85, 7.5, 2.2);
      softbox.position.set(0, 5.2, 0);
      softbox.lookAt(0, 0, 0);
      scene.add(softbox);
    }

    // Showroom Floor & Turntable Podium
    const floorGeo = new THREE.PlaneGeometry(80, 80);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0c1018,
      roughness: 0.35,
      metalness: 0.45,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.receiveShadow = true;
    scene.add(floor);

    const podiumGeo = new THREE.CylinderGeometry(3.4, 3.65, 0.12, 48);
    podiumGeo.translate(0, 0.06, 0);
    const podiumMat = new THREE.MeshStandardMaterial({
      color: 0x161c28,
      roughness: 0.25,
      metalness: 0.72,
    });
    const podium = new THREE.Mesh(podiumGeo, podiumMat);
    podium.receiveShadow = true;
    scene.add(podium);

    const ringGeo = new THREE.RingGeometry(3.38, 3.46, 64);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.125;
    scene.add(ring);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.65, 0);
    controls.enablePan = false;
    controls.minDistance = 3.2;
    controls.maxDistance = 9.5;
    controls.minPolarAngle = 0.25;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;

    sceneRefs.current = {
      renderer,
      scene,
      carRig: null,
      isSoftwareGl,
      controls,
      camera,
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

    const loop = startPacedLoop(renderer, isSoftwareGl, (_dt, elapsed) => {
      const currentMode = modeRef.current;
      controls.enabled = currentMode === 'garage';
      if (currentMode === 'menu') {
        const angle = elapsed * 0.24 + 0.65;
        const radius = 5.8;
        camera.position.set(
          Math.sin(angle) * radius + 0.8,
          1.75 + Math.sin(elapsed * 0.4) * 0.14,
          Math.cos(angle) * radius
        );
        camera.lookAt(-0.55, 0.62, 0);
      } else {
        controls.update();
      }
      renderer.render(scene, camera);
    });

    return () => {
      loop.stop();
      window.removeEventListener('resize', handleResize);
      controls.dispose();
      if (sceneRefs.current?.carRig) {
        scene.remove(sceneRefs.current.carRig.root);
        sceneRefs.current.carRig.dispose();
      }
      floorGeo.dispose();
      floorMat.dispose();
      podiumGeo.dispose();
      podiumMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      envTex.dispose();
      renderer.dispose();
      sceneRefs.current = null;
    };
  }, [qualitySetting]);

  // Swap/rebuild car when activeCarId or customization changes
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;

    if (refs.carRig) {
      refs.scene.remove(refs.carRig.root);
      refs.carRig.dispose();
      refs.carRig = null;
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

    const rig = createProceduralCar(spec, cfg, {
      renderer: refs.renderer,
      isSoftwareGl: refs.isSoftwareGl,
    });
    rig.root.position.set(0, 0.12, 0);
    rig.root.rotation.y = 0.45;
    refs.scene.add(rig.root);
    refs.carRig = rig;

    if (!refs.isSoftwareGl) {
      refs.renderer.compile(refs.scene, refs.camera);
    }
  }, [activeCarId, carConfigs]);

  return (
    <div
      ref={mountRef}
      className="fixed inset-0 w-full h-full bg-[#090d14]"
      aria-label="3D Vehicle Showroom"
    />
  );
}
