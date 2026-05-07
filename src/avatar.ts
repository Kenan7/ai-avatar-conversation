import * as THREE from "three";
import type { Role } from "./roles";

export type AvatarMode = "idle" | "listening" | "thinking" | "speaking" | "offline";

type AvatarParts = {
  root: THREE.Group;
  head: THREE.Mesh;
  eyes: THREE.Mesh[];
  pupils: THREE.Mesh[];
  mouth: THREE.Mesh;
  halo: THREE.Mesh;
  chestLight: THREE.Mesh;
  rings: THREE.Mesh[];
  particles: THREE.Points;
};

const modeColors: Record<AvatarMode, string> = {
  idle: "#7dd8ff",
  listening: "#2ac6a6",
  thinking: "#f0b84f",
  speaking: "#ff6b57",
  offline: "#8a93a5",
};

export class AvatarScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  private clock = new THREE.Clock();
  private frame = 0;
  private mode: AvatarMode = "idle";
  private energy = 0.18;
  private roleAccent = new THREE.Color("#2ac6a6");
  private parts: AvatarParts;
  private resizeObserver: ResizeObserver;

  constructor(private canvas: HTMLCanvasElement, private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;

    this.camera.position.set(0, 1.2, 7.2);
    this.scene.fog = new THREE.Fog("#10141b", 8, 22);

    this.addLights();
    this.parts = this.createAvatar();
    this.scene.add(this.parts.root);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
    this.animate();
  }

  setMode(mode: AvatarMode) {
    this.mode = mode;
  }

  setEnergy(value: number) {
    this.energy = THREE.MathUtils.clamp(value, 0, 1);
  }

  setRole(role: Role) {
    this.roleAccent.set(role.accent);
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.renderer.dispose();
    this.parts.root.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const material = mesh.material;
      if (Array.isArray(material)) {
        material.forEach((item) => item.dispose());
      } else if (material) {
        material.dispose();
      }
    });
  }

  private addLights() {
    const key = new THREE.DirectionalLight("#fff1dd", 2.4);
    key.position.set(4, 5, 4);
    this.scene.add(key);

    const fill = new THREE.DirectionalLight("#8bd9ff", 1.2);
    fill.position.set(-5, 2, 3);
    this.scene.add(fill);

    const rim = new THREE.PointLight("#ff755f", 5, 9);
    rim.position.set(-3, 1.8, -2.5);
    this.scene.add(rim);

    const ambient = new THREE.HemisphereLight("#d7f7ff", "#16181d", 1.6);
    this.scene.add(ambient);
  }

  private createAvatar(): AvatarParts {
    const root = new THREE.Group();
    root.position.y = -0.55;

    const skin = new THREE.MeshPhysicalMaterial({
      color: "#dce9ef",
      roughness: 0.34,
      metalness: 0.08,
      clearcoat: 0.6,
      clearcoatRoughness: 0.28,
    });

    const graphite = new THREE.MeshStandardMaterial({
      color: "#18202b",
      roughness: 0.55,
      metalness: 0.28,
    });

    const bodyMaterial = new THREE.MeshPhysicalMaterial({
      color: "#253344",
      roughness: 0.42,
      metalness: 0.42,
      clearcoat: 0.25,
    });

    const glowMaterial = new THREE.MeshStandardMaterial({
      color: "#72e7ff",
      emissive: "#2ac6a6",
      emissiveIntensity: 1.8,
      roughness: 0.22,
    });

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.95, 1.2, 12, 28), bodyMaterial);
    body.position.y = -0.55;
    body.scale.set(1.05, 0.9, 0.72);
    root.add(body);

    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.87, 0.045, 12, 72), glowMaterial);
    collar.position.y = 0.25;
    collar.rotation.x = Math.PI / 2;
    root.add(collar);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.45, 0.55, 32), skin);
    neck.position.y = 0.52;
    root.add(neck);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.98, 48, 32), skin);
    head.position.y = 1.42;
    head.scale.set(0.92, 1.08, 0.86);
    root.add(head);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.18, 0.08), graphite);
    visor.position.set(0, 1.54, 0.78);
    visor.scale.x = 0.96;
    root.add(visor);

    const eyeMaterial = new THREE.MeshStandardMaterial({
      color: "#eaffff",
      emissive: "#7dd8ff",
      emissiveIntensity: 1.4,
      roughness: 0.1,
    });

    const pupilMaterial = new THREE.MeshStandardMaterial({
      color: "#14232e",
      emissive: "#14232e",
      emissiveIntensity: 0.3,
      roughness: 0.2,
    });

    const eyes = [-0.33, 0.33].map((x) => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 16), eyeMaterial);
      eye.position.set(x, 1.58, 0.87);
      eye.scale.set(1, 0.72, 0.25);
      root.add(eye);
      return eye;
    });

    const pupils = [-0.33, 0.33].map((x) => {
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.052, 16, 12), pupilMaterial);
      pupil.position.set(x, 1.57, 0.982);
      pupil.scale.set(1, 1, 0.22);
      root.add(pupil);
      return pupil;
    });

    const mouth = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.055, 0.06),
      new THREE.MeshStandardMaterial({
        color: "#ff8c76",
        emissive: "#ff6b57",
        emissiveIntensity: 1.5,
        roughness: 0.18,
      }),
    );
    mouth.position.set(0, 1.22, 0.86);
    root.add(mouth);

    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(1.18, 0.018, 10, 112),
      new THREE.MeshStandardMaterial({
        color: "#f0b84f",
        emissive: "#f0b84f",
        emissiveIntensity: 1,
        roughness: 0.2,
      }),
    );
    halo.position.y = 2.64;
    halo.rotation.x = Math.PI / 2.5;
    root.add(halo);

    const chestLight = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 2), glowMaterial);
    chestLight.position.set(0, -0.36, 0.62);
    root.add(chestLight);

    const rings = [1.34, 1.62, 1.9].map((radius, index) => {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(radius, 0.012, 8, 120),
        new THREE.MeshStandardMaterial({
          color: index === 1 ? "#ff6b57" : "#7dd8ff",
          emissive: index === 1 ? "#ff6b57" : "#2ac6a6",
          emissiveIntensity: 0.75,
          transparent: true,
          opacity: 0.58,
        }),
      );
      ring.rotation.x = Math.PI / 2 + index * 0.3;
      ring.rotation.y = index * 0.45;
      ring.position.y = 0.55 + index * 0.1;
      root.add(ring);
      return ring;
    });

    const particleCount = 180;
    const positions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 2.2 + Math.random() * 4.2;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = -1.4 + Math.random() * 4.4;
      positions[i * 3 + 2] = Math.sin(angle) * radius - 2.2;
    }
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const particles = new THREE.Points(
      particleGeometry,
      new THREE.PointsMaterial({
        color: "#d6f8ff",
        size: 0.032,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      }),
    );
    root.add(particles);

    return { root, head, eyes, pupils, mouth, halo, chestLight, rings, particles };
  }

  private resize() {
    const rect = this.host.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private animate = () => {
    this.frame = requestAnimationFrame(this.animate);
    const time = this.clock.getElapsedTime();
    const modeColor = new THREE.Color(modeColors[this.mode]).lerp(this.roleAccent, 0.36);
    const pulse = 0.5 + Math.sin(time * 4.5) * 0.5;
    const voicePulse = this.mode === "speaking" ? this.energy : 0;
    const listenPulse = this.mode === "listening" ? 0.2 + pulse * 0.28 : 0;

    this.parts.root.rotation.y = Math.sin(time * 0.55) * 0.12;
    this.parts.root.position.y = -0.55 + Math.sin(time * 1.2) * 0.04 + voicePulse * 0.05;
    this.parts.head.rotation.x = Math.sin(time * 0.8) * 0.035;
    this.parts.head.rotation.z = Math.sin(time * 0.42) * 0.04;

    this.parts.halo.rotation.z = time * 0.45;
    this.parts.halo.position.y = 2.62 + Math.sin(time * 1.8) * 0.04;
    this.parts.chestLight.scale.setScalar(1 + pulse * 0.08 + voicePulse * 0.32 + listenPulse);

    this.parts.rings.forEach((ring, index) => {
      ring.rotation.z = time * (0.18 + index * 0.07);
      ring.rotation.y = index * 0.45 + Math.sin(time * 0.7 + index) * 0.18;
      ring.scale.setScalar(1 + Math.sin(time * 2.1 + index) * 0.015 + voicePulse * 0.06);
      const material = ring.material as THREE.MeshStandardMaterial;
      material.emissive.copy(modeColor);
      material.color.copy(modeColor);
    });

    const blink = Math.sin(time * 2.2) > 0.988 ? 0.12 : 1;
    this.parts.eyes.forEach((eye, index) => {
      eye.scale.y = 0.72 * blink;
      const material = eye.material as THREE.MeshStandardMaterial;
      material.emissive.copy(modeColor);
      material.emissiveIntensity = this.mode === "speaking" ? 2.2 : 1.25 + listenPulse;
      this.parts.pupils[index].position.x = eye.position.x + Math.sin(time * 0.92) * 0.018;
    });

    const mouthHeight =
      this.mode === "speaking" ? 0.055 + Math.abs(Math.sin(time * 18)) * (0.18 + voicePulse * 0.18) : 0.055;
    this.parts.mouth.scale.set(1 + voicePulse * 0.4, mouthHeight / 0.055, 1);

    const glow = this.parts.chestLight.material as THREE.MeshStandardMaterial;
    glow.emissive.copy(modeColor);
    glow.color.copy(modeColor);
    glow.emissiveIntensity = 1.2 + pulse * 0.8 + voicePulse;

    this.parts.particles.rotation.y = time * 0.025;
    this.parts.particles.rotation.x = Math.sin(time * 0.12) * 0.04;

    this.camera.position.x = Math.sin(time * 0.22) * 0.18;
    this.camera.lookAt(0, 0.9, 0);
    this.renderer.render(this.scene, this.camera);
  };
}
