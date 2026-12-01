import { describe, expect, it, vi } from 'vitest';
import { createBlendedBiomeState, updateBlendedBiome } from '../Biomes';
import {
  checkObstacleHit,
  checkPrismHit,
  chooseReachableOpenLane,
  getBaseSpeed,
  getMaxBlockedLanes,
  getMinObstacleSegmentGap,
  getMovingBarrierSpeed,
  getTimeDifficulty,
  LANE_WIDTH,
  LANE_X,
  MAX_BASE_SPEED,
  MIN_BASE_SPEED,
  ORB_RADIUS,
  SEGMENT_LENGTH,
  stepLateralPosition,
} from '../GameplayBalance';
import { InputController } from '../InputController';

function createMockEventTarget() {
  const listeners = new Map<string, Set<(e: unknown) => void>>();
  return {
    addEventListener(type: string, fn: (e: unknown) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: (e: unknown) => void) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type: string, event: Record<string, unknown>) {
      for (const fn of listeners.get(type) ?? []) {
        fn(event);
      }
    },
  };
}

describe('SOLARIS DRIFT 3D — Time-Based Difficulty Progression & Fairness', () => {
  it('increases speed, difficulty intensity, and moving barrier speed smoothly over time', () => {
    const t0 = getBaseSpeed(0);
    const t20 = getBaseSpeed(20);
    const t60 = getBaseSpeed(60);
    const t120 = getBaseSpeed(120);
    const t600 = getBaseSpeed(600);

    expect(t0).toBeCloseTo(MIN_BASE_SPEED, 3);
    expect(t20).toBeGreaterThan(t0);
    expect(t60).toBeGreaterThan(t20);
    expect(t120).toBeGreaterThan(t60);
    expect(t600).toBeLessThanOrEqual(MAX_BASE_SPEED);

    expect(getTimeDifficulty(0)).toBe(0);
    expect(getTimeDifficulty(60)).toBeGreaterThan(getTimeDifficulty(20));
    expect(getMovingBarrierSpeed(120)).toBeGreaterThan(getMovingBarrierSpeed(35));
  });

  it('tightens obstacle spacing with time while keeping reaction time fair', () => {
    for (const sec of [0, 10, 20, 25, 60, 120, 300]) {
      const gapSegments = getMinObstacleSegmentGap(sec);
      const gapUnits = gapSegments * SEGMENT_LENGTH;
      const speed = getBaseSpeed(sec);
      const reactionSeconds = gapUnits / speed;

      if (sec < 22) {
        expect(gapSegments).toBeGreaterThanOrEqual(3);
        expect(reactionSeconds).toBeGreaterThanOrEqual(1.6);
      } else {
        expect(gapSegments).toBeGreaterThanOrEqual(2);
        // Even at max speed, player always has >= 0.61s between waves
        expect(reactionSeconds).toBeGreaterThanOrEqual(0.61);
      }
    }
  });

  it('uses gentle single-lane obstacles during the first 18s warm-up then unlocks 2-lane gates', () => {
    expect(getMaxBlockedLanes(0)).toBe(1);
    expect(getMaxBlockedLanes(17)).toBe(1);
    expect(getMaxBlockedLanes(18)).toBe(2);
    expect(getMaxBlockedLanes(90)).toBe(2);
  });

  it('never forces an impossible 2-lane teleport across 1,000 procedural obstacle waves', () => {
    let seed = 42;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    let prevOpen = 1;
    for (let i = 0; i < 1000; i++) {
      const nextOpen = chooseReachableOpenLane(prevOpen, rng);
      expect(nextOpen).toBeGreaterThanOrEqual(0);
      expect(nextOpen).toBeLessThanOrEqual(2);
      expect(Math.abs(nextOpen - prevOpen)).toBeLessThanOrEqual(1);
      prevOpen = nextOpen;
    }
  });
});

describe('SOLARIS DRIFT 3D — Movement Kinematics vs Obstacle Timing', () => {
  it('crosses a full lane rapidly (~90ms for 90% travel, <220ms full settle) at 60fps', () => {
    const dt = 1 / 60;
    let x = 0;
    const target = LANE_X[2]; // +2.65
    let framesTo90Pct = -1;
    let framesToSnap = -1;

    for (let frame = 1; frame <= 30; frame++) {
      x = stepLateralPosition(x, target, dt);
      if (framesTo90Pct === -1 && x >= target * 0.9) {
        framesTo90Pct = frame;
      }
      if (framesToSnap === -1 && x === target) {
        framesToSnap = frame;
      }
    }

    const msTo90Pct = (framesTo90Pct / 60) * 1000;
    const msToSnap = (framesToSnap / 60) * 1000;

    expect(msTo90Pct).toBeLessThanOrEqual(90);
    expect(msToSnap).toBeLessThanOrEqual(220);

    // Verify lateral movement is > 5x faster than minimum wave reaction window at max speed
    const minReactionMs = ((getMinObstacleSegmentGap(2000) * SEGMENT_LENGTH) / MAX_BASE_SPEED) * 1000;
    expect(minReactionMs / msTo90Pct).toBeGreaterThan(5);
  });
});

describe('SOLARIS DRIFT 3D — Forgiving Hitboxes & Generous Pickups', () => {
  it('forgives near-miss edge grazes while registering direct center hits', () => {
    // Direct center hit
    expect(checkObstacleHit(0, ORB_RADIUS, 0, 0, 0, 2.4)).toBe(true);
    // Clean adjacent lane pass
    expect(checkObstacleHit(LANE_WIDTH, ORB_RADIUS, 0, 0, 0, 2.4)).toBe(false);
    // Thrilling near-miss graze (1.0 unit off center) is forgiven!
    expect(checkObstacleHit(1.0, ORB_RADIUS, 0, 0, 0, 2.4)).toBe(false);
    // Jumping cleanly clears low crystal hurdle (height 1.05)
    expect(checkObstacleHit(0, ORB_RADIUS + 0.85, 0, 0, 0, 1.05)).toBe(false);
  });

  it('provides generous magnetic pickup radius for Energy Prisms', () => {
    expect(checkPrismHit(0, 1.0, 0, 0, 1.05, 0)).toBe(true);
    expect(checkPrismHit(1.4, 1.0, 0, 0, 1.05, 0)).toBe(true);
    expect(checkPrismHit(LANE_WIDTH, 1.0, 0, 0, 1.05, 0)).toBe(false);
  });
});

describe('SOLARIS DRIFT 3D — Mobile Touch InputController', () => {
  it('triggers exactly 1 lane shift on a single thumb flick (no accidental 2-lane overshoot)', () => {
    const target = createMockEventTarget();
    const win = createMockEventTarget();
    vi.stubGlobal('window', win);

    const onLaneDelta = vi.fn();
    const onJump = vi.fn();
    const onSlam = vi.fn();
    const ctrl = new InputController(target as unknown as HTMLElement, {
      onLaneDelta,
      onJump,
      onSlam,
      onPauseToggle: vi.fn(),
    });
    ctrl.setEnabled(true);

    // Quick 60px right flick in a single gesture
    target.dispatch('pointerdown', { pointerId: 1, button: 0, pointerType: 'touch', clientX: 100, clientY: 300 });
    win.dispatch('pointermove', { pointerId: 1, clientX: 130, clientY: 302 });
    win.dispatch('pointermove', { pointerId: 1, clientX: 160, clientY: 304 });
    win.dispatch('pointerup', { pointerId: 1, clientX: 160, clientY: 304 });

    expect(onLaneDelta).toHaveBeenCalledTimes(1);
    expect(onLaneDelta).toHaveBeenCalledWith(1);
    expect(onJump).not.toHaveBeenCalled();

    ctrl.dispose();
    vi.unstubAllGlobals();
  });

  it('triggers jump on clean tap and jump/slam on vertical swipes without shifting lanes', () => {
    const target = createMockEventTarget();
    const win = createMockEventTarget();
    vi.stubGlobal('window', win);

    const onLaneDelta = vi.fn();
    const onJump = vi.fn();
    const onSlam = vi.fn();
    const ctrl = new InputController(target as unknown as HTMLElement, {
      onLaneDelta,
      onJump,
      onSlam,
      onPauseToggle: vi.fn(),
    });
    ctrl.setEnabled(true);

    // Clean tap -> jump
    target.dispatch('pointerdown', { pointerId: 2, button: 0, pointerType: 'touch', clientX: 200, clientY: 400 });
    win.dispatch('pointerup', { pointerId: 2, clientX: 202, clientY: 401 });
    expect(onJump).toHaveBeenCalledTimes(1);

    // Swipe down -> gravity slam (no horizontal shift)
    target.dispatch('pointerdown', { pointerId: 3, button: 0, pointerType: 'touch', clientX: 200, clientY: 400 });
    win.dispatch('pointermove', { pointerId: 3, clientX: 208, clientY: 445 });
    win.dispatch('pointerup', { pointerId: 3, clientX: 208, clientY: 445 });
    expect(onSlam).toHaveBeenCalledTimes(1);
    expect(onLaneDelta).not.toHaveBeenCalled();

    ctrl.dispose();
    vi.unstubAllGlobals();
  });
});

describe('SOLARIS DRIFT 3D — Biome Progression', () => {
  it('cycles smoothly through all 4 biomes every 500m', () => {
    const state = createBlendedBiomeState();
    expect(updateBlendedBiome(0, state)).toBe(0);
    expect(updateBlendedBiome(500, state)).toBe(1);
    expect(updateBlendedBiome(1000, state)).toBe(2);
    expect(updateBlendedBiome(1500, state)).toBe(3);
    expect(updateBlendedBiome(2000, state)).toBe(0);
  });
});
