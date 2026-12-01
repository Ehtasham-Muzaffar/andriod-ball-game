import * as THREE from 'three';
import { BlendedBiomeState } from './Biomes';
import {
  chooseReachableOpenLane,
  getMaxBlockedLanes,
  getMinObstacleSegmentGap,
  getMovingBarrierSpeed,
  getTimeDifficulty,
  LANE_WIDTH,
  LANE_X,
  SEGMENT_COUNT,
  SEGMENT_LENGTH,
} from './GameplayBalance';
import { OrbSkin } from './Skins';

export { LANE_WIDTH, LANE_X, SEGMENT_COUNT, SEGMENT_LENGTH };

export interface TrackSegment {
  group: THREE.Group;
  z: number;
  hasRamp: boolean;
  rampLane: number;
  rampMesh: THREE.Mesh;
  hasBoost: boolean;
  boostLane: number;
  boostMesh: THREE.Mesh;
  boostConsumed: boolean;
}

export type ObstacleKind = 'wall' | 'hurdle' | 'moving';

export interface ObstacleItem {
  group: THREE.Group;
  active: boolean;
  kind: ObstacleKind;
  lane: number;
  x: number;
  z: number;
  width: number;
  height: number;
  movePhase: number;
  moveSpeed: number;
  moveRange: number;
  baseX: number;
}

export interface PrismItem {
  group: THREE.Group;
  active: boolean;
  lane: number;
  x: number;
  y: number;
  z: number;
  phase: number;
}

interface ShardItem {
  mesh: THREE.Mesh;
  active: boolean;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  life: number;
  maxLife: number;
}

interface ShockwaveItem {
  mesh: THREE.Mesh;
  active: boolean;
  life: number;
  maxLife: number;
}

interface MonolithItem {
  group: THREE.Group;
  x: number;
  z: number;
  side: -1 | 1;
}

interface CloudItem {
  mesh: THREE.Mesh;
  baseX: number;
  y: number;
  z: number;
  driftSpeed: number;
  phase: number;
}

const TRAIL_SEGMENTS = 26;

export class WorldGenerator {
  public readonly scene: THREE.Scene;

  // Lighting & Sky
  public readonly fog: THREE.FogExp2;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly skyMesh: THREE.Mesh;
  private readonly skyUniforms: {
    uTopColor: { value: THREE.Color };
    uMidColor: { value: THREE.Color };
    uBottomColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
  };

  // Shared materials (updated in-place per biome)
  private readonly railMat: THREE.MeshStandardMaterial;
  private readonly crystalMat: THREE.MeshStandardMaterial;
  private readonly monolithMat: THREE.MeshStandardMaterial;
  private readonly monolithTrimMat: THREE.MeshBasicMaterial;
  private readonly cloudMat: THREE.MeshBasicMaterial;
  private readonly shardMat: THREE.MeshStandardMaterial;
  private readonly prismMat: THREE.MeshStandardMaterial;
  private readonly boostMat: THREE.MeshBasicMaterial;
  private readonly rampMat: THREE.MeshStandardMaterial;

  // Player visuals
  public readonly playerGroup: THREE.Group;
  public readonly orbVisualGroup: THREE.Group;
  private readonly orbShellMat: THREE.MeshStandardMaterial;
  private readonly orbCoreMat: THREE.MeshBasicMaterial;
  private readonly overdriveRingMesh: THREE.Mesh;
  private readonly overdriveRingMat: THREE.MeshBasicMaterial;
  private readonly orbLight: THREE.PointLight;
  private readonly trailMesh: THREE.Mesh;
  private readonly trailPositions: Float32Array;
  private readonly trailHistory: THREE.Vector3[] = [];
  private readonly trailMat: THREE.MeshBasicMaterial;

  // Pools
  public readonly segments: TrackSegment[] = [];
  public readonly obstacles: ObstacleItem[] = [];
  public readonly prisms: PrismItem[] = [];
  private readonly shards: ShardItem[] = [];
  private readonly shockwaves: ShockwaveItem[] = [];
  private readonly monoliths: MonolithItem[] = [];
  private readonly clouds: CloudItem[] = [];

  // Reusable scratch color to avoid allocations
  private readonly tmpColor = new THREE.Color();
  private furthestSegmentZ = 0;
  private spawnCounter = 0;
  private segmentsSinceObstacle = 0;
  private lastOpenLane = 1;

  constructor(scene: THREE.Scene, initialSkin: OrbSkin) {
    this.scene = scene;

    // 1. Fog & Lights
    this.fog = new THREE.FogExp2(0xe89a3c, 0.0085);
    this.scene.fog = this.fog;

    this.hemiLight = new THREE.HemisphereLight(0xfef3c7, 0x7c2d12, 1.15);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff3d1, 2.1);
    this.sunLight.position.set(18, 34, -40);
    this.scene.add(this.sunLight);

    // 2. Procedural Gradient Sky Dome with Sun Disc
    this.skyUniforms = {
      uTopColor: { value: new THREE.Color('#7C2D12') },
      uMidColor: { value: new THREE.Color('#F59E0B') },
      uBottomColor: { value: new THREE.Color('#FEF3C7') },
      uSunDir: { value: new THREE.Vector3(0.18, 0.24, -0.95).normalize() },
      uSunColor: { value: new THREE.Color('#FFF8E7') },
    };

    const skyGeo = new THREE.SphereGeometry(340, 24, 18);
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uMidColor;
        uniform vec3 uBottomColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        varying vec3 vWorldDir;
        void main() {
          float h = clamp(vWorldDir.y, -0.25, 1.0);
          vec3 col = mix(uBottomColor, uMidColor, smoothstep(-0.08, 0.26, h));
          col = mix(col, uTopColor, smoothstep(0.22, 0.78, h));
          float sunDot = max(dot(normalize(vWorldDir), uSunDir), 0.0);
          float sunHalo = pow(sunDot, 16.0) * 0.42;
          float sunDisc = smoothstep(0.9965, 0.9985, sunDot) * 1.1;
          col += uSunColor * (sunHalo + sunDisc);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.skyMesh);

    // 3. Shared Procedural Materials
    this.railMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.4,
      roughness: 0.2,
      metalness: 0.8,
    });

    this.crystalMat = new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.45,
      roughness: 0.08,
      metalness: 0.35,
      transparent: true,
      opacity: 0.9,
      flatShading: true,
    });

    this.shardMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x22d3ee,
      emissiveIntensity: 0.8,
      roughness: 0.1,
      metalness: 0.5,
      flatShading: true,
    });

    this.prismMat = new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.35,
      roughness: 0.1,
      metalness: 0.65,
      flatShading: true,
    });

    this.monolithMat = new THREE.MeshStandardMaterial({
      color: 0x5c2412,
      roughness: 0.85,
      metalness: 0.15,
    });

    this.monolithTrimMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.65,
    });

    this.cloudMat = new THREE.MeshBasicMaterial({
      color: 0xfef3c7,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    });

    this.boostMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.85,
    });

    this.rampMat = new THREE.MeshStandardMaterial({
      color: 0xd4af37,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.55,
      roughness: 0.25,
      metalness: 0.85,
    });

    // 4. Player Orb & Ribbon Trail
    this.playerGroup = new THREE.Group();
    this.orbVisualGroup = new THREE.Group();
    this.playerGroup.add(this.orbVisualGroup);

    this.orbShellMat = new THREE.MeshStandardMaterial({
      color: initialSkin.shellColor,
      emissive: initialSkin.emissiveColor,
      emissiveIntensity: 0.45,
      metalness: initialSkin.metalness,
      roughness: initialSkin.roughness,
    });

    const outerOrb = new THREE.Mesh(new THREE.SphereGeometry(0.6, 28, 22), this.orbShellMat);
    this.orbVisualGroup.add(outerOrb);

    this.orbCoreMat = new THREE.MeshBasicMaterial({
      color: initialSkin.coreColor,
    });
    const innerCore = new THREE.Mesh(new THREE.SphereGeometry(0.34, 16, 16), this.orbCoreMat);
    this.orbVisualGroup.add(innerCore);

    // Subtle metallic equator ring + Overdrive armor halo
    const equatorGeo = new THREE.TorusGeometry(0.76, 0.045, 10, 36);
    this.overdriveRingMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.32,
    });
    this.overdriveRingMesh = new THREE.Mesh(equatorGeo, this.overdriveRingMat);
    this.overdriveRingMesh.rotation.x = Math.PI * 0.42;
    this.orbVisualGroup.add(this.overdriveRingMesh);

    this.orbLight = new THREE.PointLight(initialSkin.trailColor, 3.2, 14, 1.5);
    this.orbLight.position.set(0, 0.35, 0);
    this.playerGroup.add(this.orbLight);
    this.scene.add(this.playerGroup);

    // Dynamic Ribbon Trail Mesh
    const trailGeo = new THREE.BufferGeometry();
    this.trailPositions = new Float32Array(TRAIL_SEGMENTS * 2 * 3);
    const indices: number[] = [];
    for (let i = 0; i < TRAIL_SEGMENTS - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPositions, 3));
    trailGeo.setIndex(indices);

    this.trailMat = new THREE.MeshBasicMaterial({
      color: initialSkin.trailColor,
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.trailMesh = new THREE.Mesh(trailGeo, this.trailMat);
    this.trailMesh.frustumCulled = false;
    this.scene.add(this.trailMesh);

    for (let i = 0; i < TRAIL_SEGMENTS; i++) {
      this.trailHistory.push(new THREE.Vector3(0, 0.72, i * 0.4));
    }

    // 5. Initialize Object Pools
    this.initTrackPool();
    this.initObstaclePool();
    this.initPrismPool();
    this.initShardPool();
    this.initShockwavePool();
    this.initMonoliths();
    this.initClouds();
  }

  private initTrackPool(): void {
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0x1e2433,
      roughness: 0.42,
      metalness: 0.38,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xd4af37,
      roughness: 0.25,
      metalness: 0.88,
    });
    const grooveMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.14,
    });

    const deckGeo = new THREE.BoxGeometry(9.2, 0.7, SEGMENT_LENGTH - 0.14);
    const undersideGeo = new THREE.BoxGeometry(6.8, 1.3, 1.4);
    const goldEdgeGeo = new THREE.BoxGeometry(0.28, 0.84, SEGMENT_LENGTH - 0.14);
    const railGeo = new THREE.BoxGeometry(0.11, 0.16, SEGMENT_LENGTH - 0.14);
    const grooveGeo = new THREE.PlaneGeometry(0.07, SEGMENT_LENGTH - 0.4);
    const rampGeo = new THREE.BoxGeometry(2.1, 0.24, 4.6);
    const boostGeo = new THREE.PlaneGeometry(1.9, 5.2);

    for (let i = 0; i < SEGMENT_COUNT; i++) {
      const group = new THREE.Group();

      const deck = new THREE.Mesh(deckGeo, deckMat);
      deck.position.y = -0.35;
      group.add(deck);

      // Architectural underside support ribs
      const rib = new THREE.Mesh(undersideGeo, deckMat);
      rib.position.set(0, -1.2, 0);
      group.add(rib);

      // Brushed-gold side trims + glowing rails
      for (const side of [-1, 1] as const) {
        const edge = new THREE.Mesh(goldEdgeGeo, trimMat);
        edge.position.set(side * 4.72, -0.3, 0);
        group.add(edge);

        const rail = new THREE.Mesh(railGeo, this.railMat);
        rail.position.set(side * 4.72, 0.2, 0);
        group.add(rail);
      }

      // Subtle architectural lane dividers
      for (const dividerX of [-LANE_WIDTH * 0.5, LANE_WIDTH * 0.5]) {
        const groove = new THREE.Mesh(grooveGeo, grooveMat);
        groove.rotation.x = -Math.PI / 2;
        groove.position.set(dividerX, 0.012, 0);
        group.add(groove);
      }

      // Optional Jump Ramp (hidden by default)
      const rampMesh = new THREE.Mesh(rampGeo, this.rampMat);
      rampMesh.rotation.x = 0.28;
      rampMesh.position.set(0, 0.55, 0);
      rampMesh.visible = false;
      group.add(rampMesh);

      // Optional Boost Pad (hidden by default)
      const boostMesh = new THREE.Mesh(boostGeo, this.boostMat);
      boostMesh.rotation.x = -Math.PI / 2;
      boostMesh.position.set(0, 0.025, 0);
      boostMesh.visible = false;
      group.add(boostMesh);

      const z = 16 - i * SEGMENT_LENGTH;
      group.position.z = z;
      this.scene.add(group);

      this.segments.push({
        group,
        z,
        hasRamp: false,
        rampLane: 1,
        rampMesh,
        hasBoost: false,
        boostLane: 1,
        boostMesh,
        boostConsumed: false,
      });
      this.furthestSegmentZ = z;
    }
  }

  private initObstaclePool(): void {
    const mainShardGeo = new THREE.OctahedronGeometry(0.95, 0);
    const sideShardGeo = new THREE.OctahedronGeometry(0.58, 0);
    const basePlinthGeo = new THREE.BoxGeometry(2.05, 0.22, 0.9);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.4,
      metalness: 0.7,
    });

    for (let i = 0; i < 26; i++) {
      const group = new THREE.Group();
      group.visible = false;

      const plinth = new THREE.Mesh(basePlinthGeo, plinthMat);
      plinth.position.y = 0.11;
      group.add(plinth);

      const centerCrystal = new THREE.Mesh(mainShardGeo, this.crystalMat);
      centerCrystal.scale.set(0.85, 1.55, 0.55);
      centerCrystal.position.set(0, 1.35, 0);
      group.add(centerCrystal);

      const leftCrystal = new THREE.Mesh(sideShardGeo, this.crystalMat);
      leftCrystal.scale.set(0.75, 1.3, 0.6);
      leftCrystal.position.set(-0.68, 0.85, 0.08);
      leftCrystal.rotation.z = 0.24;
      group.add(leftCrystal);

      const rightCrystal = new THREE.Mesh(sideShardGeo, this.crystalMat);
      rightCrystal.scale.set(0.75, 1.3, 0.6);
      rightCrystal.position.set(0.68, 0.85, -0.06);
      rightCrystal.rotation.z = -0.24;
      group.add(rightCrystal);

      this.scene.add(group);
      this.obstacles.push({
        group,
        active: false,
        kind: 'wall',
        lane: 1,
        x: 0,
        z: 999,
        width: 1.9,
        height: 2.4,
        movePhase: 0,
        moveSpeed: 0,
        moveRange: 0,
        baseX: 0,
      });
    }
  }

  private initPrismPool(): void {
    const prismGeo = new THREE.OctahedronGeometry(0.42, 0);
    const haloGeo = new THREE.TorusGeometry(0.56, 0.032, 8, 20);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xfef3c7,
      transparent: true,
      opacity: 0.55,
    });

    for (let i = 0; i < 42; i++) {
      const group = new THREE.Group();
      group.visible = false;

      const core = new THREE.Mesh(prismGeo, this.prismMat);
      core.scale.set(0.78, 1.25, 0.78);
      group.add(core);

      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.rotation.x = Math.PI * 0.35;
      group.add(halo);

      this.scene.add(group);
      this.prisms.push({
        group,
        active: false,
        lane: 1,
        x: 0,
        y: 1.1,
        z: 999,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  private initShardPool(): void {
    const geo = new THREE.OctahedronGeometry(0.28, 0);
    for (let i = 0; i < 80; i++) {
      const mesh = new THREE.Mesh(geo, this.shardMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.shards.push({
        mesh,
        active: false,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        life: 0,
        maxLife: 0.9,
      });
    }
  }

  private initShockwavePool(): void {
    const geo = new THREE.RingGeometry(0.55, 0.92, 32);
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.scene.add(mesh);
      this.shockwaves.push({
        mesh,
        active: false,
        life: 0,
        maxLife: 0.45,
      });
    }
  }

  private initMonoliths(): void {
    const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
    const bandGeo = new THREE.BoxGeometry(1.04, 0.04, 1.04);

    for (let i = 0; i < 24; i++) {
      const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
      const group = new THREE.Group();

      const w = 4.5 + Math.random() * 8.5;
      const h = 28 + Math.random() * 68;
      const d = 4.5 + Math.random() * 9;

      const pillar = new THREE.Mesh(bodyGeo, this.monolithMat);
      pillar.scale.set(w, h, d);
      pillar.position.y = h * 0.5 - 38;
      group.add(pillar);

      // Minimalist glowing architectural band near crown
      const band = new THREE.Mesh(bandGeo, this.monolithTrimMat);
      band.scale.set(w, h, d);
      band.position.y = h - 42;
      group.add(band);

      const x = side * (17 + Math.random() * 44);
      const z = 20 - i * 14 - Math.random() * 8;
      group.position.set(x, 0, z);
      this.scene.add(group);

      this.monoliths.push({ group, x, z, side });
    }
  }

  private initClouds(): void {
    const cloudGeo = new THREE.PlaneGeometry(36, 18);
    for (let i = 0; i < 26; i++) {
      const mesh = new THREE.Mesh(cloudGeo, this.cloudMat);
      mesh.rotation.x = -Math.PI / 2;
      const baseX = (Math.random() - 0.5) * 140;
      const y = -10 - Math.random() * 14;
      const z = 30 - i * 12;
      const s = 0.8 + Math.random() * 2.1;
      mesh.scale.set(s, s * 0.75, 1);
      mesh.position.set(baseX, y, z);
      this.scene.add(mesh);

      this.clouds.push({
        mesh,
        baseX,
        y,
        z,
        driftSpeed: 0.4 + Math.random() * 0.7,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  public applySkin(skin: OrbSkin): void {
    this.orbShellMat.color.setHex(skin.shellColor);
    this.orbShellMat.emissive.setHex(skin.emissiveColor);
    this.orbShellMat.metalness = skin.metalness;
    this.orbShellMat.roughness = skin.roughness;
    this.orbCoreMat.color.setHex(skin.coreColor);
    this.trailMat.color.setHex(skin.trailColor);
    this.orbLight.color.setHex(skin.trailColor);
  }

  public applyBiome(biome: BlendedBiomeState): void {
    this.skyUniforms.uTopColor.value.copy(biome.skyTop);
    this.skyUniforms.uMidColor.value.copy(biome.skyMid);
    this.skyUniforms.uBottomColor.value.copy(biome.skyBottom);
    this.skyUniforms.uSunColor.value.copy(biome.sunColor);

    this.fog.color.copy(biome.fogColor);
    this.sunLight.color.copy(biome.sunColor);
    this.hemiLight.color.copy(biome.hemiSky);
    this.hemiLight.groundColor.copy(biome.hemiGround);

    this.railMat.color.copy(biome.railAccent);
    this.railMat.emissive.copy(biome.railAccent);
    this.crystalMat.color.copy(biome.crystalColor);
    this.crystalMat.emissive.copy(biome.railAccent);
    this.monolithMat.color.copy(biome.monolithColor);
    this.monolithTrimMat.color.copy(biome.railAccent);
    this.cloudMat.color.copy(biome.cloudColor);
  }

  public resetWorld(spawnHazards: boolean): void {
    this.spawnCounter = 0;
    this.segmentsSinceObstacle = 0;
    this.lastOpenLane = 1;

    for (const o of this.obstacles) {
      o.active = false;
      o.group.visible = false;
    }
    for (const p of this.prisms) {
      p.active = false;
      p.group.visible = false;
    }
    for (const s of this.shards) {
      s.active = false;
      s.mesh.visible = false;
    }
    for (const sw of this.shockwaves) {
      sw.active = false;
      sw.mesh.visible = false;
    }

    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i];
      seg.z = 16 - i * SEGMENT_LENGTH;
      seg.group.position.z = seg.z;
      seg.hasRamp = false;
      seg.rampMesh.visible = false;
      seg.hasBoost = false;
      seg.boostMesh.visible = false;
      seg.boostConsumed = false;
      this.furthestSegmentZ = seg.z;

      if (spawnHazards && i >= 5) {
        this.populateSegment(seg, 0);
      }
    }

    // Reset trail behind player
    for (let i = 0; i < TRAIL_SEGMENTS; i++) {
      this.trailHistory[i].set(0, 0.72, i * 0.4);
    }
  }

  public clearObstaclesNearPlayer(playerZ: number, safeDistance = 58): void {
    for (const o of this.obstacles) {
      if (o.active && o.z < playerZ + 6 && o.z > playerZ - safeDistance) {
        o.active = false;
        o.group.visible = false;
      }
    }
  }

  public updateWorld(
    dt: number,
    time: number,
    playerZ: number,
    playerPos: THREE.Vector3,
    runTimeSeconds: number,
    spawnHazards: boolean,
    isOverdrive: boolean,
    comboStreak: number,
    skin: OrbSkin
  ): void {
    // Keep sky dome centered on player
    this.skyMesh.position.set(0, 0, playerZ);

    // 1. Recycle track segments ahead of player
    for (const seg of this.segments) {
      if (seg.z > playerZ + SEGMENT_LENGTH * 1.4) {
        this.furthestSegmentZ -= SEGMENT_LENGTH;
        seg.z = this.furthestSegmentZ;
        seg.group.position.z = seg.z;
        seg.hasRamp = false;
        seg.rampMesh.visible = false;
        seg.hasBoost = false;
        seg.boostMesh.visible = false;
        seg.boostConsumed = false;

        if (spawnHazards) {
          this.populateSegment(seg, runTimeSeconds);
        }
      }
    }

    // 2. Update active obstacles (moving barriers + culling)
    for (const o of this.obstacles) {
      if (!o.active) continue;
      if (o.z > playerZ + 14) {
        o.active = false;
        o.group.visible = false;
        continue;
      }
      if (o.kind === 'moving') {
        o.x = o.baseX + Math.sin(time * o.moveSpeed + o.movePhase) * o.moveRange;
        o.group.position.x = o.x;
      }
    }

    // 3. Animate & cull prisms
    for (const p of this.prisms) {
      if (!p.active) continue;
      if (p.z > playerZ + 12) {
        p.active = false;
        p.group.visible = false;
        continue;
      }
      p.group.rotation.y = time * 2.4 + p.phase;
      p.group.position.y = p.y + Math.sin(time * 3.8 + p.phase) * 0.16;
    }

    // 4. Update 3D shatter shards
    for (const s of this.shards) {
      if (!s.active) continue;
      s.life += dt;
      if (s.life >= s.maxLife) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      s.vy -= 28 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.mesh.rotation.x += s.rx * dt;
      s.mesh.rotation.y += s.ry * dt;
      s.mesh.rotation.z += s.rz * dt;

      const scale = Math.max(0.01, 1 - s.life / s.maxLife);
      s.mesh.scale.setScalar(scale);
    }

    // 5. Update gravity-slam shockwaves
    for (const sw of this.shockwaves) {
      if (!sw.active) continue;
      sw.life += dt;
      if (sw.life >= sw.maxLife) {
        sw.active = false;
        sw.mesh.visible = false;
        continue;
      }
      const p = sw.life / sw.maxLife;
      const radius = 1 + p * 6.8;
      sw.mesh.scale.setScalar(radius);
      (sw.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.85;
    }

    // 6. Recycle parallax monoliths
    for (const m of this.monoliths) {
      if (m.z > playerZ + 32) {
        m.z -= 336;
        m.x = m.side * (17 + Math.random() * 44);
        m.group.position.set(m.x, 0, m.z);
      }
    }

    // 7. Recycle & gently drift cloud sea
    for (const c of this.clouds) {
      if (c.z > playerZ + 36) {
        c.z -= 312;
      }
      c.mesh.position.set(
        c.baseX + Math.sin(time * 0.25 * c.driftSpeed + c.phase) * 4.5,
        c.y,
        c.z
      );
    }

    // 8. Update Player Orb Overdrive & Prismatic effects + Ribbon Trail
    this.overdriveRingMesh.rotation.z = time * (isOverdrive ? 5.2 : 1.5);
    if (isOverdrive) {
      const pulse = 1.18 + Math.sin(time * 18) * 0.1;
      this.overdriveRingMesh.scale.setScalar(pulse);
      this.overdriveRingMat.opacity = 0.92;
      this.overdriveRingMat.color.setHex(0x22d3ee);
      this.orbShellMat.emissive.setHex(0x22d3ee);
      this.orbShellMat.emissiveIntensity = 1.4;
      this.orbLight.color.setHex(0x22d3ee);
      this.orbLight.intensity = 6.2;
      this.trailMat.color.setHex(0x22d3ee);
      this.trailMat.opacity = 0.88;
    } else {
      this.overdriveRingMesh.scale.setScalar(1.0);
      this.overdriveRingMat.opacity = 0.28;
      this.orbLight.intensity = 3.2;
      this.trailMat.opacity = 0.56;

      if (skin.prismatic) {
        this.tmpColor.setHSL((time * 0.25) % 1, 0.85, 0.62);
        this.orbShellMat.emissive.copy(this.tmpColor);
        this.orbShellMat.emissiveIntensity = 0.72;
        this.trailMat.color.copy(this.tmpColor);
        this.orbLight.color.copy(this.tmpColor);
        this.overdriveRingMat.color.copy(this.tmpColor);
      } else {
        this.orbShellMat.emissive.setHex(skin.emissiveColor);
        this.orbShellMat.emissiveIntensity = 0.45 + Math.min(comboStreak * 0.06, 0.45);
        // Shift trail subtly warmer/brighter with combo streak
        this.tmpColor.setHex(skin.trailColor);
        if (comboStreak >= 3) {
          this.tmpColor.lerp(new THREE.Color(0x22d3ee), Math.min((comboStreak - 2) * 0.14, 0.65));
        }
        this.trailMat.color.copy(this.tmpColor);
        this.orbLight.color.copy(this.tmpColor);
        this.overdriveRingMat.color.copy(this.tmpColor);
      }
    }

    this.updateRibbonTrail(playerPos, isOverdrive);
  }

  private updateRibbonTrail(playerPos: THREE.Vector3, isOverdrive: boolean): void {
    // Shift history back
    for (let i = TRAIL_SEGMENTS - 1; i > 0; i--) {
      this.trailHistory[i].copy(this.trailHistory[i - 1]);
    }
    this.trailHistory[0].set(playerPos.x, playerPos.y, playerPos.z + 0.45);

    const baseHalfWidth = isOverdrive ? 0.56 : 0.34;
    for (let i = 0; i < TRAIL_SEGMENTS; i++) {
      const p = this.trailHistory[i];
      const taper = 1 - i / (TRAIL_SEGMENTS - 1);
      const hw = baseHalfWidth * taper * taper;
      const idx = i * 6;

      this.trailPositions[idx] = p.x - hw;
      this.trailPositions[idx + 1] = p.y - 0.08;
      this.trailPositions[idx + 2] = p.z;

      this.trailPositions[idx + 3] = p.x + hw;
      this.trailPositions[idx + 4] = p.y - 0.08;
      this.trailPositions[idx + 5] = p.z;
    }

    (this.trailMesh.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  public spawnShatterBurst(origin: THREE.Vector3, forwardSpeed: number): void {
    let spawned = 0;
    for (const s of this.shards) {
      if (s.active) continue;
      s.active = true;
      s.life = 0;
      s.maxLife = 0.65 + Math.random() * 0.4;
      s.mesh.visible = true;
      s.mesh.position.set(
        origin.x + (Math.random() - 0.5) * 1.4,
        origin.y + 0.4 + Math.random() * 1.5,
        origin.z + (Math.random() - 0.5) * 0.6
      );
      const sScale = 0.7 + Math.random() * 1.1;
      s.mesh.scale.set(sScale, sScale * 1.6, sScale * 0.55);

      s.vx = (Math.random() - 0.5) * 18;
      s.vy = 6 + Math.random() * 14;
      s.vz = -forwardSpeed * (0.45 + Math.random() * 0.7);
      s.rx = (Math.random() - 0.5) * 16;
      s.ry = (Math.random() - 0.5) * 16;
      s.rz = (Math.random() - 0.5) * 16;

      spawned++;
      if (spawned >= 25) break;
    }
  }

  public spawnShockwave(x: number, z: number): void {
    for (const sw of this.shockwaves) {
      if (sw.active) continue;
      sw.active = true;
      sw.life = 0;
      sw.mesh.visible = true;
      sw.mesh.position.set(x, 0.06, z);
      sw.mesh.scale.setScalar(1);
      (sw.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9;
      return;
    }
  }

  private populateSegment(seg: TrackSegment, runTimeSeconds: number): void {
    this.spawnCounter++;
    this.segmentsSinceObstacle++;
    const zCenter = seg.z;
    const minGap = getMinObstacleSegmentGap(runTimeSeconds);

    // Breathing room segment: spawn inviting prism lines or a boost pad/ramp (NO obstacles!)
    if (this.segmentsSinceObstacle < minGap) {
      if (this.spawnCounter % 5 === 0) {
        const boostLane = this.lastOpenLane;
        seg.hasBoost = true;
        seg.boostLane = boostLane;
        seg.boostConsumed = false;
        seg.boostMesh.position.set(LANE_X[boostLane], 0.025, 0);
        seg.boostMesh.visible = true;
      }
      // Flow-state prism line guiding the player along the safe lane
      if (this.segmentsSinceObstacle === 1) {
        this.spawnPrism(this.lastOpenLane, 1.05, zCenter + 3.2);
        this.spawnPrism(this.lastOpenLane, 1.05, zCenter - 1.6);
      }
      return;
    }

    // Time for an obstacle wave or jump ramp feature
    this.segmentsSinceObstacle = 0;
    const openLane = chooseReachableOpenLane(this.lastOpenLane);
    this.lastOpenLane = openLane;

    // Occasionally spawn a scenic Jump Ramp with a 3-prism aerial arc
    const roll = Math.random();
    if (this.spawnCounter % 7 === 0 && roll < 0.55) {
      seg.hasRamp = true;
      seg.rampLane = openLane;
      seg.rampMesh.position.set(LANE_X[openLane], 0.52, 2.2);
      seg.rampMesh.visible = true;

      this.spawnPrism(openLane, 2.2, zCenter - 1.5);
      this.spawnPrism(openLane, 3.1, zCenter - 4.8);
      this.spawnPrism(openLane, 2.2, zCenter - 8.0);
      return;
    }

    const maxBlocked = getMaxBlockedLanes(runTimeSeconds);
    const difficulty = getTimeDifficulty(runTimeSeconds);
    const pattern = Math.random();
    const singleWallChance = Math.max(0.18, 0.58 - difficulty * 0.4);

    if (runTimeSeconds >= 35 && pattern < 0.1 + difficulty * 0.16) {
      // Moving crystal barrier enters after 35s and speeds up with time
      this.spawnObstacle('moving', 1, zCenter, runTimeSeconds);
      this.spawnPrism(openLane, 1.05, zCenter - 6.0);
    } else if (maxBlocked === 1 || pattern < singleWallChance) {
      // Single-lane crystal wall (2 open lanes!) + rewarding prisms in openLane
      const blockedLane = (openLane + (Math.random() < 0.5 ? 1 : 2)) % 3;
      this.spawnObstacle('wall', blockedLane, zCenter, runTimeSeconds);
      this.spawnPrism(openLane, 1.05, zCenter + 2.8);
      this.spawnPrism(openLane, 1.05, zCenter - 2.8);
    } else if (pattern < singleWallChance + 0.28) {
      // Jumpable low crystal hurdle in one lane + 1 wall, leaving openLane clear too
      const hurdleLane = (openLane + 1) % 3;
      this.spawnObstacle('hurdle', hurdleLane, zCenter, runTimeSeconds);
      this.spawnPrism(hurdleLane, 2.55, zCenter);
      const wallLane = (openLane + 2) % 3;
      this.spawnObstacle('wall', wallLane, zCenter, runTimeSeconds);
    } else {
      // Two-lane crystal wall with guaranteed reachable openLane (more frequent as time passes)
      for (let lane = 0; lane < 3; lane++) {
        if (lane !== openLane) {
          this.spawnObstacle('wall', lane, zCenter, runTimeSeconds);
        }
      }
      this.spawnPrism(openLane, 1.05, zCenter + 2.4);
      this.spawnPrism(openLane, 1.05, zCenter - 2.4);
    }
  }

  private spawnObstacle(kind: ObstacleKind, lane: number, z: number, runTimeSeconds = 0): void {
    for (const o of this.obstacles) {
      if (o.active) continue;
      o.active = true;
      o.kind = kind;
      o.lane = lane;
      o.baseX = LANE_X[lane];
      o.x = o.baseX;
      o.z = z;
      o.movePhase = Math.random() * Math.PI * 2;
      o.moveSpeed = kind === 'moving' ? getMovingBarrierSpeed(runTimeSeconds) : 0;
      o.moveRange = kind === 'moving' ? LANE_WIDTH * 0.92 : 0;

      if (kind === 'hurdle') {
        o.height = 1.05;
        o.group.scale.set(1.0, 0.45, 1.0);
      } else {
        o.height = 2.4;
        o.group.scale.set(1.0, 1.0, 1.0);
      }

      o.group.position.set(o.x, 0, z);
      o.group.visible = true;
      return;
    }
  }

  private spawnPrism(lane: number, y: number, z: number): void {
    for (const p of this.prisms) {
      if (p.active) continue;
      p.active = true;
      p.lane = lane;
      p.x = LANE_X[lane];
      p.y = y;
      p.z = z;
      p.group.position.set(p.x, y, z);
      p.group.visible = true;
      return;
    }
  }
}
