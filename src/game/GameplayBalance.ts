export const LANE_WIDTH = 2.65;
export const LANE_X = [-LANE_WIDTH, 0, LANE_WIDTH] as const;
export const SEGMENT_LENGTH = 16;
export const SEGMENT_COUNT = 18;
export const ORB_RADIUS = 0.6;

// Snappy, award-winning lateral response: reaches 90% of target lane in ~83ms
export const LATERAL_FOLLOW_RATE = 28.0;
export const LATERAL_SNAP_EPSILON = 0.01;

// Forgiving obstacle hitbox (tighter than visual crystal) vs generous prism pickup
export const OBSTACLE_HIT_HALF_X = 0.84;
export const OBSTACLE_HIT_HALF_Z = 0.85;
export const OBSTACLE_HEIGHT_FORGIVENESS = 0.35;
export const PRISM_PICKUP_RADIUS = 1.65;
export const PRISM_PICKUP_HALF_Z = 1.75;

// Time-based progressive speed curve constants
export const MIN_BASE_SPEED = 21;
export const MAX_BASE_SPEED = 52;

/**
 * Normalized 0..1 difficulty intensity that smoothly escalates with survival time.
 * - 0s:   0.00 (Warm-up Flow)
 * - 30s:  0.35 (Momentum)
 * - 60s:  0.60 (Velocity)
 * - 120s: 0.84 (Hyperdrive)
 * - 240s+: approaches 1.00 (Master)
 */
export function getTimeDifficulty(runTimeSeconds: number): number {
  const t = Math.max(0, runTimeSeconds);
  return 1 - Math.exp(-t / 65);
}

/**
 * Smooth, readable speed progression driven by elapsed run time:
 * - 0s:    21 u/s (serene flow-state entry)
 * - 30s:   ~32 u/s (crisp rhythm)
 * - 60s:   ~39.7 u/s (fast & exhilarating)
 * - 120s+: ramps smoothly toward 52 u/s cap (always controllable)
 */
export function getBaseSpeed(runTimeSeconds: number): number {
  const diff = getTimeDifficulty(runTimeSeconds);
  return MIN_BASE_SPEED + (MAX_BASE_SPEED - MIN_BASE_SPEED) * diff;
}

/**
 * Minimum number of track segments between consecutive obstacle waves.
 * Tightens naturally as survival time increases while preserving fair reaction time:
 * - 0..22s:  3 segments (48 units ≈ 1.8s..2.3s reaction time)
 * - 22s+:    2 segments (32 units ≈ 0.62s..1.15s reaction time)
 */
export function getMinObstacleSegmentGap(runTimeSeconds: number): number {
  return runTimeSeconds < 22 ? 3 : 2;
}

/**
 * Picks the next guaranteed-safe open lane within at most 1 lane step
 * of the previous open lane so players NEVER face an impossible 2-lane jump.
 */
export function chooseReachableOpenLane(prevOpenLane: number, rng: () => number = Math.random): number {
  const candidates: number[] = [];
  for (let lane = 0; lane < 3; lane++) {
    if (Math.abs(lane - prevOpenLane) <= 1) {
      candidates.push(lane);
    }
  }
  const idx = Math.floor(rng() * candidates.length);
  return candidates[Math.min(idx, candidates.length - 1)];
}

/**
 * Maximum number of blocked lanes allowed for a wave based on elapsed run time.
 * First 18 seconds use single-lane obstacles (2 open lanes) for effortless flow entry.
 */
export function getMaxBlockedLanes(runTimeSeconds: number): 1 | 2 {
  return runTimeSeconds < 18 ? 1 : 2;
}

/**
 * Moving crystal barrier oscillation speed scales smoothly with elapsed run time.
 */
export function getMovingBarrierSpeed(runTimeSeconds: number): number {
  const diff = getTimeDifficulty(runTimeSeconds);
  return 1.35 + diff * 1.2;
}

/**
 * Simulates one frame of lateral orb follow toward targetX.
 */
export function stepLateralPosition(currentX: number, targetX: number, dt: number): number {
  const alpha = 1 - Math.exp(-LATERAL_FOLLOW_RATE * dt);
  const nextX = currentX + (targetX - currentX) * alpha;
  if (Math.abs(targetX - nextX) < LATERAL_SNAP_EPSILON) {
    return targetX;
  }
  return nextX;
}

/**
 * Pure collision check for crystal barriers with forgiving near-miss margins.
 */
export function checkObstacleHit(
  playerX: number,
  playerY: number,
  playerZ: number,
  obsX: number,
  obsZ: number,
  obsHeight: number
): boolean {
  if (Math.abs(obsZ - playerZ) > OBSTACLE_HIT_HALF_Z) return false;
  const hitX = Math.abs(obsX - playerX) < OBSTACLE_HIT_HALF_X;
  const hitY = playerY - ORB_RADIUS < obsHeight - OBSTACLE_HEIGHT_FORGIVENESS;
  return hitX && hitY;
}

/**
 * Pure collision check for Energy Prisms with generous magnetic pickup feel.
 */
export function checkPrismHit(
  playerX: number,
  playerY: number,
  playerZ: number,
  prismX: number,
  prismY: number,
  prismZ: number
): boolean {
  if (Math.abs(prismZ - playerZ) > PRISM_PICKUP_HALF_Z) return false;
  const dx = prismX - playerX;
  const dy = prismY - playerY;
  return dx * dx + dy * dy < PRISM_PICKUP_RADIUS * PRISM_PICKUP_RADIUS;
}
