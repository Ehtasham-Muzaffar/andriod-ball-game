import * as THREE from 'three';
import { AudioSynth } from './AudioSynth';
import { BIOMES, createBlendedBiomeState, updateBlendedBiome } from './Biomes';
import {
  checkObstacleHit,
  checkPrismHit,
  getBaseSpeed,
  LANE_X,
  MIN_BASE_SPEED,
  ORB_RADIUS,
  stepLateralPosition,
} from './GameplayBalance';
import { InputController } from './InputController';
import { OrbSkin } from './Skins';
import { WorldGenerator } from './WorldGenerator';

export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export interface HudSnapshot {
  score: number;
  distance: number;
  shards: number;
  multiplier: number;
  overdriveCharge: number; // 0..10
  overdriveActive: boolean;
  overdriveRemainingRatio: number; // 0..1
}

export interface RunSummary {
  score: number;
  distance: number;
  shards: number;
  biomeName: string;
  canRevive: boolean;
}

export interface EngineCallbacks {
  onHudUpdate: (hud: HudSnapshot) => void;
  onBiomeChanged: (name: string, dotColor: string) => void;
  onFloatingText: (text: string, tone: 'gold' | 'cyan' | 'rose') => void;
  onOverdriveState: (active: boolean) => void;
  onGameOver: (summary: RunSummary) => void;
  onPauseChanged: (paused: boolean) => void;
}

const GRAVITY = -44;
const JUMP_VELOCITY = 18.2;
const RAMP_VELOCITY = 23.0;
const SLAM_VELOCITY = -44;
const OVERDRIVE_PRISMS_REQUIRED = 10;
const OVERDRIVE_DURATION = 7.0;

function vibrateSafe(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore on unsupported browsers
  }
}

export class GameEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly world: WorldGenerator;
  private readonly audio: AudioSynth;
  private readonly input: InputController;
  private readonly callbacks: EngineCallbacks;

  private skin: OrbSkin;
  private phase: GamePhase = 'title';
  private rafId = 0;
  private lastTimestamp = 0;
  private elapsedTime = 0;

  // Player physics
  private targetLane = 1;
  private playerX = 0;
  private playerY = ORB_RADIUS;
  private playerZ = 0;
  private velocityY = 0;
  private grounded = true;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private isSlamming = false;
  private rollAngle = 0;
  private squashY = 1;
  private squashXZ = 1;

  // Speed & Flow
  private baseSpeed = MIN_BASE_SPEED;
  private runElapsedTime = 0;
  private boostTimer = 0;
  private invulnTimer = 0;
  private hitStopTimer = 0;
  private shakeIntensity = 0;

  // Scoring & Overdrive
  private distanceMeters = 0;
  private bonusScore = 0;
  private runShards = 0;
  private prismStreak = 0;
  private streakDecayTimer = 0;
  private overdriveCharge = 0;
  private overdriveActive = false;
  private overdriveTimer = 0;
  private usedReviveThisRun = false;

  // Biome & HUD throttling
  private readonly blendedBiome = createBlendedBiomeState();
  private activeBiomeIndex = 0;
  private lastSentScore = -1;
  private lastSentDist = -1;
  private lastSentShards = -1;
  private lastSentCharge = -1;
  private lastSentOverdrive = false;
  private lastOverdriveTick = 0;

  private readonly playerPosScratch = new THREE.Vector3();
  private readonly camLookScratch = new THREE.Vector3();

  constructor(
    canvas: HTMLCanvasElement,
    audio: AudioSynth,
    initialSkin: OrbSkin,
    callbacks: EngineCallbacks
  ) {
    this.canvas = canvas;
    this.audio = audio;
    this.skin = initialSkin;
    this.callbacks = callbacks;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true, // Enables instant viral Share Score Card snapshots
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      65,
      window.innerWidth / window.innerHeight,
      0.1,
      460
    );

    this.world = new WorldGenerator(this.scene, initialSkin);
    this.world.applyBiome(this.blendedBiome);
    this.world.resetWorld(false);

    this.input = new InputController(canvas, {
      onLaneDelta: (delta) => this.shiftLane(delta),
      onJump: () => this.requestJump(),
      onSlam: () => this.requestSlam(),
      onPauseToggle: () => {
        if (this.phase === 'playing') this.pause();
        else if (this.phase === 'paused') this.resume();
      },
    });

    window.addEventListener('resize', this.onResize);
    this.lastTimestamp = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  public setSkin(skin: OrbSkin): void {
    this.skin = skin;
    this.world.applySkin(skin);
  }

  public getPhase(): GamePhase {
    return this.phase;
  }

  public startNewRun(): void {
    this.audio.unlock();
    this.phase = 'playing';
    this.input.setEnabled(true);

    this.targetLane = 1;
    this.playerX = 0;
    this.playerY = ORB_RADIUS;
    this.playerZ = 0;
    this.velocityY = 0;
    this.grounded = true;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.isSlamming = false;
    this.rollAngle = 0;
    this.squashY = 1;
    this.squashXZ = 1;

    this.baseSpeed = MIN_BASE_SPEED;
    this.runElapsedTime = 0;
    this.boostTimer = 0;
    this.invulnTimer = 1.5;
    this.hitStopTimer = 0;
    this.shakeIntensity = 0;

    this.distanceMeters = 0;
    this.bonusScore = 0;
    this.runShards = 0;
    this.prismStreak = 0;
    this.streakDecayTimer = 0;
    this.overdriveCharge = 0;
    this.overdriveActive = false;
    this.overdriveTimer = 0;
    this.usedReviveThisRun = false;

    this.activeBiomeIndex = 0;
    updateBlendedBiome(0, this.blendedBiome);
    this.world.applyBiome(this.blendedBiome);
    this.world.resetWorld(true);

    this.audio.setOverdriveIntensity(false);
    this.callbacks.onOverdriveState(false);
    this.callbacks.onBiomeChanged(BIOMES[0].name, BIOMES[0].dotColor);
    this.forcePushHud();
  }

  public returnToTitle(): void {
    this.phase = 'title';
    this.input.setEnabled(false);
    this.overdriveActive = false;
    this.overdriveTimer = 0;
    this.audio.setOverdriveIntensity(false);
    this.callbacks.onOverdriveState(false);

    this.playerX = 0;
    this.playerY = ORB_RADIUS;
    this.playerZ = 0;
    this.velocityY = 0;
    this.grounded = true;
    this.distanceMeters = 0;
    updateBlendedBiome(0, this.blendedBiome);
    this.world.applyBiome(this.blendedBiome);
    this.world.resetWorld(false);
  }

  public pause(): void {
    if (this.phase !== 'playing') return;
    this.phase = 'paused';
    this.input.setEnabled(false);
    this.callbacks.onPauseChanged(true);
  }

  public resume(): void {
    if (this.phase !== 'paused') return;
    this.phase = 'playing';
    this.input.setEnabled(true);
    this.lastTimestamp = performance.now();
    this.callbacks.onPauseChanged(false);
  }

  public revive(): void {
    if (this.phase !== 'gameover' || this.usedReviveThisRun) return;
    this.usedReviveThisRun = true;
    this.phase = 'playing';
    this.input.setEnabled(true);
    this.invulnTimer = 3.0;
    this.playerY = ORB_RADIUS + 1.2;
    this.velocityY = 4;
    this.grounded = false;
    this.isSlamming = false;
    this.world.clearObstaclesNearPlayer(this.playerZ, 68);
    this.world.spawnShockwave(this.playerX, this.playerZ);
    this.audio.playBoost();
    this.callbacks.onFloatingText('SOLAR REVIVE', 'cyan');
    this.lastTimestamp = performance.now();
  }

  private shiftLane(delta: -1 | 1): void {
    const next = Math.max(0, Math.min(2, this.targetLane + delta));
    if (next !== this.targetLane) {
      this.targetLane = next;
      this.audio.playLaneShift();
      vibrateSafe(8);
    }
  }

  private requestJump(): void {
    this.jumpBufferTimer = 0.13;
    this.tryExecuteJump();
  }

  private tryExecuteJump(): void {
    if (this.grounded || this.coyoteTimer > 0) {
      this.velocityY = JUMP_VELOCITY;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.isSlamming = false;
      this.squashY = 1.32;
      this.squashXZ = 0.78;
      this.audio.playJump();
    }
  }

  private requestSlam(): void {
    if (!this.grounded && !this.isSlamming) {
      this.isSlamming = true;
      this.velocityY = SLAM_VELOCITY;
      this.squashY = 1.35;
      this.squashXZ = 0.75;
    }
  }

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = Math.min((now - this.lastTimestamp) / 1000, 0.05);
    this.lastTimestamp = now;

    if (this.phase === 'paused') {
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // 35ms visceral hit-stop freeze frame on crystal shatter
    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= rawDt;
      this.updateCamera(rawDt);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    this.elapsedTime += rawDt;

    if (this.phase === 'title') {
      this.updateAttractMode(rawDt);
    } else if (this.phase === 'playing') {
      this.updateGameplay(rawDt);
    } else if (this.phase === 'gameover') {
      this.updateGameOverIdle(rawDt);
    }

    this.renderer.render(this.scene, this.camera);
  };

  private updateAttractMode(dt: number): void {
    const cruiseSpeed = 20;
    this.playerZ -= cruiseSpeed * dt;
    this.playerX = Math.sin(this.elapsedTime * 0.65) * 1.45;
    this.playerY = ORB_RADIUS + 0.18 + Math.sin(this.elapsedTime * 2.1) * 0.14;

    this.world.playerGroup.position.set(this.playerX, this.playerY, this.playerZ);
    this.world.orbVisualGroup.rotation.set(
      -this.elapsedTime * 3.2,
      0,
      -Math.cos(this.elapsedTime * 0.65) * 0.22
    );
    this.world.orbVisualGroup.scale.set(1, 1, 1);

    this.playerPosScratch.set(this.playerX, this.playerY, this.playerZ);
    this.world.updateWorld(
      dt,
      this.elapsedTime,
      this.playerZ,
      this.playerPosScratch,
      0,
      false,
      false,
      0,
      this.skin
    );

    // Smooth orbiting attract camera framing the glowing orb over sunset clouds
    const orbitAngle = Math.sin(this.elapsedTime * 0.28) * 0.42;
    const radius = 8.4;
    this.camera.position.set(
      this.playerX + Math.sin(orbitAngle) * radius,
      3.5 + Math.sin(this.elapsedTime * 0.5) * 0.35,
      this.playerZ + Math.cos(orbitAngle) * radius
    );
    this.camera.fov += (62 - this.camera.fov) * Math.min(1, dt * 4);
    this.camera.updateProjectionMatrix();
    this.camLookScratch.set(this.playerX * 0.4, 1.2, this.playerZ - 14);
    this.camera.lookAt(this.camLookScratch);
  }

  private updateGameOverIdle(dt: number): void {
    this.playerPosScratch.set(this.playerX, this.playerY, this.playerZ);
    this.world.updateWorld(
      dt,
      this.elapsedTime,
      this.playerZ,
      this.playerPosScratch,
      this.distanceMeters,
      false,
      false,
      0,
      this.skin
    );
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.5);
    this.updateCamera(dt);
  }

  private updateGameplay(dt: number): void {
    // 1. Speed & difficulty progression driven smoothly by elapsed survival time
    this.runElapsedTime += dt;
    this.baseSpeed = getBaseSpeed(this.runElapsedTime);
    if (this.boostTimer > 0) this.boostTimer -= dt;
    if (this.invulnTimer > 0) this.invulnTimer -= dt;
    if (this.shakeIntensity > 0) this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.6);

    if (this.streakDecayTimer > 0) {
      this.streakDecayTimer -= dt;
      if (this.streakDecayTimer <= 0) {
        this.prismStreak = 0;
      }
    }

    if (this.overdriveActive) {
      this.overdriveTimer -= dt;
      if (this.overdriveTimer <= 0) {
        this.overdriveActive = false;
        this.overdriveTimer = 0;
        this.overdriveCharge = 0;
        this.invulnTimer = Math.max(this.invulnTimer, 1.2);
        this.audio.setOverdriveIntensity(false);
        this.callbacks.onOverdriveState(false);
      }
    }

    const boostBonus = this.boostTimer > 0 ? 9 : 0;
    const overdriveBonus = this.overdriveActive ? 8 : 0;
    const speed = this.baseSpeed + boostBonus + overdriveBonus;

    // 2. Forward movement & distance
    const dz = speed * dt;
    this.playerZ -= dz;
    this.distanceMeters += dz * 0.55;

    // 3. Snappy, zero-lag horizontal lane steering + realistic banking roll
    const targetX = LANE_X[this.targetLane];
    const prevX = this.playerX;
    this.playerX = stepLateralPosition(this.playerX, targetX, dt);
    const lateralVel = (this.playerX - prevX) / Math.max(dt, 0.001);
    const targetRoll = THREE.MathUtils.clamp(-lateralVel * 0.028, -0.44, 0.44);
    this.rollAngle += (targetRoll - this.rollAngle) * (1 - Math.exp(-18 * dt));

    // 4. Vertical jump / coyote-time / gravity slam physics
    if (this.grounded) {
      this.coyoteTimer = 0.11;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer -= dt;
      this.tryExecuteJump();
    }

    if (!this.grounded) {
      this.velocityY += GRAVITY * dt;
      this.playerY += this.velocityY * dt;

      if (this.playerY <= ORB_RADIUS) {
        this.playerY = ORB_RADIUS;
        this.velocityY = 0;
        this.grounded = true;

        if (this.isSlamming) {
          this.isSlamming = false;
          this.squashY = 0.54;
          this.squashXZ = 1.42;
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.34);
          this.world.spawnShockwave(this.playerX, this.playerZ);
          this.audio.playSlam();
          vibrateSafe(22);
        } else {
          this.squashY = 0.76;
          this.squashXZ = 1.22;
        }
      }
    }

    // Spring-back squash and stretch
    const spring = 1 - Math.exp(-16 * dt);
    this.squashY += (1 - this.squashY) * spring;
    this.squashXZ += (1 - this.squashXZ) * spring;

    // Apply transforms to player orb
    this.world.playerGroup.position.set(this.playerX, this.playerY, this.playerZ);
    this.world.orbVisualGroup.rotation.x -= (dz / ORB_RADIUS) * 0.85;
    this.world.orbVisualGroup.rotation.z = this.rollAngle;
    this.world.orbVisualGroup.scale.set(this.squashXZ, this.squashY, this.squashXZ);

    // Invulnerability flicker pulse
    this.world.orbVisualGroup.visible =
      this.invulnTimer <= 0 || this.overdriveActive || Math.floor(this.elapsedTime * 18) % 2 === 0;

    // 5. Dynamic Biome Interpolation every 500m
    const biomeIdx = updateBlendedBiome(this.distanceMeters, this.blendedBiome);
    this.world.applyBiome(this.blendedBiome);
    if (biomeIdx !== this.activeBiomeIndex) {
      this.activeBiomeIndex = biomeIdx;
      const b = BIOMES[biomeIdx];
      this.callbacks.onBiomeChanged(b.name, b.dotColor);
    }

    // 6. Track features (Ramps & Boost Pads)
    this.checkTrackFeatures();

    // 7. Collisions (Energy Prisms & Crystal Barriers)
    this.checkPrismCollisions();
    this.checkObstacleCollisions(speed);

    // 8. Update world pools & camera
    this.playerPosScratch.set(this.playerX, this.playerY, this.playerZ);
    this.world.updateWorld(
      dt,
      this.elapsedTime,
      this.playerZ,
      this.playerPosScratch,
      this.runElapsedTime,
      true,
      this.overdriveActive,
      this.prismStreak,
      this.skin
    );

    this.updateCamera(dt);
    this.pushHudIfChanged();
  }

  private checkTrackFeatures(): void {
    for (const seg of this.world.segments) {
      if (Math.abs(seg.z - this.playerZ) > 6.5) continue;

      // Jump Ramp launch
      if (seg.hasRamp && this.grounded) {
        const rampX = LANE_X[seg.rampLane];
        const rampZ = seg.z + 2.2;
        if (Math.abs(this.playerX - rampX) < 1.15 && Math.abs(this.playerZ - rampZ) < 2.2) {
          this.velocityY = RAMP_VELOCITY;
          this.grounded = false;
          this.isSlamming = false;
          this.squashY = 1.38;
          this.squashXZ = 0.76;
          this.bonusScore += 50;
          this.audio.playJump();
          this.callbacks.onFloatingText('+50 AIR', 'gold');
        }
      }

      // Boost Pad surge
      if (seg.hasBoost && !seg.boostConsumed && this.playerY < 1.5) {
        const boostX = LANE_X[seg.boostLane];
        if (Math.abs(this.playerX - boostX) < 1.15 && Math.abs(this.playerZ - seg.z) < 2.8) {
          seg.boostConsumed = true;
          this.boostTimer = 1.65;
          this.bonusScore += 100;
          this.audio.playBoost();
          vibrateSafe(18);
          this.callbacks.onFloatingText('+100 BOOST', 'cyan');
        }
      }
    }
  }

  private checkPrismCollisions(): void {
    for (const p of this.world.prisms) {
      if (!p.active) continue;
      if (checkPrismHit(this.playerX, this.playerY, this.playerZ, p.x, p.y, p.z)) {
        p.active = false;
        p.group.visible = false;

        this.runShards++;
        this.prismStreak++;
        this.streakDecayTimer = 3.2;
        const mult = this.getMultiplier();
        this.bonusScore += 25 * mult;

        this.audio.playPrism(this.prismStreak - 1);
        vibrateSafe(15);

        if (!this.overdriveActive) {
          this.overdriveCharge = Math.min(OVERDRIVE_PRISMS_REQUIRED, this.overdriveCharge + 1);
          if (this.overdriveCharge >= OVERDRIVE_PRISMS_REQUIRED) {
            this.triggerOverdrive();
          }
        }
      }
    }
  }

  private triggerOverdrive(): void {
    this.overdriveActive = true;
    this.overdriveTimer = OVERDRIVE_DURATION;
    this.shakeIntensity = Math.max(this.shakeIntensity, 0.28);
    this.world.spawnShockwave(this.playerX, this.playerZ);
    this.audio.playOverdriveStart();
    this.audio.setOverdriveIntensity(true);
    vibrateSafe([25, 25, 45]);
    this.callbacks.onOverdriveState(true);
    this.callbacks.onFloatingText('SOLAR OVERDRIVE', 'cyan');
  }

  private checkObstacleCollisions(speed: number): void {
    for (const o of this.world.obstacles) {
      if (!o.active) continue;
      if (checkObstacleHit(this.playerX, this.playerY, this.playerZ, o.x, o.z, o.height)) {
        if (this.overdriveActive) {
          // Visceral Overdrive crystal shatter!
          o.active = false;
          o.group.visible = false;
          this.world.spawnShatterBurst(o.group.position, speed);
          this.hitStopTimer = 0.035; // 35ms freeze-frame
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.48);
          this.bonusScore += 250;
          this.runShards += 2;
          this.audio.playShatter();
          vibrateSafe([30, 20, 40]);
          this.callbacks.onFloatingText('+250 SMASH', 'gold');
        } else if (this.invulnTimer <= 0) {
          // End run
          o.active = false;
          o.group.visible = false;
          this.world.spawnShatterBurst(o.group.position, speed * 0.5);
          this.triggerGameOver();
          return;
        }
      }
    }
  }

  private triggerGameOver(): void {
    this.phase = 'gameover';
    this.input.setEnabled(false);
    this.world.orbVisualGroup.visible = true;
    this.shakeIntensity = 0.62;
    this.audio.playCrash();
    this.audio.setOverdriveIntensity(false);
    vibrateSafe([45, 30, 60]);
    this.callbacks.onOverdriveState(false);

    this.callbacks.onGameOver({
      score: this.getTotalScore(),
      distance: Math.floor(this.distanceMeters),
      shards: this.runShards,
      biomeName: BIOMES[this.activeBiomeIndex].name,
      canRevive: !this.usedReviveThisRun,
    });
  }

  private updateCamera(dt: number): void {
    // FOV smoothly widens from 65° to 82° in Solar Overdrive (and subtly on boost)
    const targetFov = this.overdriveActive ? 82 : this.boostTimer > 0 ? 73 : 65;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-7 * dt));
      this.camera.updateProjectionMatrix();
    }

    const shakeX = (Math.random() - 0.5) * this.shakeIntensity;
    const shakeY = (Math.random() - 0.5) * this.shakeIntensity;

    const targetCamX = this.playerX * 0.5;
    const targetCamY = 3.75 + Math.max(0, (this.playerY - ORB_RADIUS) * 0.32);
    const camFollow = 1 - Math.exp(-13 * dt);

    this.camera.position.x += (targetCamX - this.camera.position.x) * camFollow + shakeX;
    this.camera.position.y += (targetCamY - this.camera.position.y) * camFollow + shakeY;
    this.camera.position.z = this.playerZ + 8.6;

    this.camLookScratch.set(this.playerX * 0.35, 1.35 + (this.playerY - ORB_RADIUS) * 0.2, this.playerZ - 16);
    this.camera.lookAt(this.camLookScratch);
    this.camera.rotation.z += this.rollAngle * 0.055;
  }

  private getMultiplier(): number {
    if (this.overdriveActive) return 4;
    if (this.prismStreak >= 8) return 3;
    if (this.prismStreak >= 4) return 2;
    return 1;
  }

  private getTotalScore(): number {
    return Math.floor(this.distanceMeters * 2 + this.bonusScore);
  }

  private forcePushHud(): void {
    this.lastSentScore = -1;
    this.pushHudIfChanged();
  }

  private pushHudIfChanged(): void {
    const score = this.getTotalScore();
    const distance = Math.floor(this.distanceMeters);
    const now = this.elapsedTime;
    const overdriveTick = this.overdriveActive && now - this.lastOverdriveTick > 0.05;

    if (
      score !== this.lastSentScore ||
      distance !== this.lastSentDist ||
      this.runShards !== this.lastSentShards ||
      this.overdriveCharge !== this.lastSentCharge ||
      this.overdriveActive !== this.lastSentOverdrive ||
      overdriveTick
    ) {
      this.lastSentScore = score;
      this.lastSentDist = distance;
      this.lastSentShards = this.runShards;
      this.lastSentCharge = this.overdriveCharge;
      this.lastSentOverdrive = this.overdriveActive;
      if (overdriveTick) this.lastOverdriveTick = now;

      this.callbacks.onHudUpdate({
        score,
        distance,
        shards: this.runShards,
        multiplier: this.getMultiplier(),
        overdriveCharge: this.overdriveCharge,
        overdriveActive: this.overdriveActive,
        overdriveRemainingRatio: this.overdriveActive
          ? Math.max(0, this.overdriveTimer / OVERDRIVE_DURATION)
          : this.overdriveCharge / OVERDRIVE_PRISMS_REQUIRED,
      });
    }
  }

  /**
   * Generates a crisp 1080x1350 viral Share Score Card PNG combining the live 3D frame
   * with minimalist Solaris Drift typography and run metrics.
   */
  public async generateShareCard(summary: RunSummary, bestScore: number): Promise<Blob | null> {
    const w = 1080;
    const h = 1350;
    const card = document.createElement('canvas');
    card.width = w;
    card.height = h;
    const ctx = card.getContext('2d');
    if (!ctx) return null;

    // Draw current 3D WebGL frame with aspect-fill crop
    const srcW = this.canvas.width || window.innerWidth;
    const srcH = this.canvas.height || window.innerHeight;
    const scale = Math.max(w / srcW, h / srcH);
    const dw = srcW * scale;
    const dh = srcH * scale;
    ctx.drawImage(this.canvas, (w - dw) / 2, (h - dh) / 2, dw, dh);

    // Elegant dark gradient scrim
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(9, 13, 22, 0.58)');
    grad.addColorStop(0.45, 'rgba(9, 13, 22, 0.25)');
    grad.addColorStop(1, 'rgba(9, 13, 22, 0.92)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Header Title
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FCD34D';
    ctx.font = '700 26px "JetBrains Mono", monospace';
    ctx.fillText('SOLARIS DRIFT 3D', w / 2, 130);

    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.font = '500 22px "JetBrains Mono", monospace';
    ctx.fillText(summary.biomeName, w / 2, 174);

    // Main Score
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 148px "Syne", sans-serif';
    ctx.fillText(summary.score.toLocaleString(), w / 2, h - 360);

    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.font = '700 28px "JetBrains Mono", monospace';
    ctx.fillText(
      `DISTANCE ${summary.distance}m   ·   BEST ${bestScore.toLocaleString()}   ·   +${summary.shards} SHARDS`,
      w / 2,
      h - 275
    );

    // Subtle footer pill
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(w / 2 - 220, h - 180, 440, 68, 34);
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 24px "JetBrains Mono", monospace';
    ctx.fillText('CAN YOU BEAT MY DRIFT?', w / 2, h - 138);

    return new Promise((resolve) => card.toBlob((blob) => resolve(blob), 'image/png'));
  }

  private onResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
  };

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    this.input.dispose();
    this.renderer.dispose();
  }
}
