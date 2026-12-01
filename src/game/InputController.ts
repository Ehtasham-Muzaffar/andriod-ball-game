export interface InputCallbacks {
  onLaneDelta: (delta: -1 | 1) => void;
  onJump: () => void;
  onSlam: () => void;
  onPauseToggle: () => void;
}

export class InputController {
  private target: HTMLElement;
  private cb: InputCallbacks;
  private enabled = false;

  private activePointerId: number | null = null;
  private startX = 0;
  private startY = 0;
  private anchorX = 0;
  private lastStepDir: -1 | 0 | 1 = 0;
  private lastStepTime = 0;
  private swipeConsumedVertical = false;
  private horizontalStepsTaken = 0;
  private pointerDownTime = 0;

  // Tuned for mobile thumbs: instant 1st lane response, smooth intentional 2-lane sweep, zero accidental overshoot
  private readonly FIRST_SWIPE_X = 24;
  private readonly FOLLOWUP_SWIPE_X = 74;
  private readonly REVERSE_SWIPE_X = 28;
  private readonly FOLLOWUP_COOLDOWN_MS = 85;
  private readonly SWIPE_Y_THRESHOLD = 32;
  private readonly TAP_MAX_DIST = 16;
  private readonly TAP_MAX_MS = 230;

  constructor(target: HTMLElement, callbacks: InputCallbacks) {
    this.target = target;
    this.cb = callbacks;
    this.bind();
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.activePointerId = null;
    }
  }

  private bind(): void {
    this.target.addEventListener('pointerdown', this.onPointerDown, { passive: false });
    window.addEventListener('pointermove', this.onPointerMove, { passive: false });
    window.addEventListener('pointerup', this.onPointerUp, { passive: true });
    window.addEventListener('pointercancel', this.onPointerUp, { passive: true });
    window.addEventListener('keydown', this.onKeyDown);
  }

  public dispose(): void {
    this.target.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('keydown', this.onKeyDown);
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (!this.enabled) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (this.activePointerId !== null) return;

    this.activePointerId = e.pointerId;
    this.startX = e.clientX;
    this.startY = e.clientY;
    this.anchorX = e.clientX;
    this.lastStepDir = 0;
    this.lastStepTime = 0;
    this.swipeConsumedVertical = false;
    this.horizontalStepsTaken = 0;
    this.pointerDownTime = performance.now();
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.enabled || this.activePointerId !== e.pointerId) return;

    const now = performance.now();
    const dxFromAnchor = e.clientX - this.anchorX;
    const totalDx = e.clientX - this.startX;
    const totalDy = e.clientY - this.startY;
    const absDx = Math.abs(dxFromAnchor);
    const absTotalDy = Math.abs(totalDy);

    // 1. Check vertical swipe (Jump / Slam) only if clearly more vertical than horizontal
    if (
      !this.swipeConsumedVertical &&
      absTotalDy >= this.SWIPE_Y_THRESHOLD &&
      absTotalDy > Math.abs(totalDx) * 1.35
    ) {
      this.swipeConsumedVertical = true;
      if (totalDy < 0) {
        this.cb.onJump();
      } else {
        this.cb.onSlam();
      }
      return;
    }

    // 2. Horizontal lane steering with anti-overshoot flick guard
    const dir: -1 | 1 = dxFromAnchor > 0 ? 1 : -1;

    if (this.horizontalStepsTaken === 0) {
      // First lane shift: super responsive, requires horizontal dominance over vertical
      if (absDx >= this.FIRST_SWIPE_X && Math.abs(totalDx) >= absTotalDy * 0.9) {
        this.triggerHorizontalStep(dir, e.clientX, now);
      }
      return;
    }

    // Subsequent movement during the same continuous touch:
    if (dir !== this.lastStepDir) {
      // Snappy counter-steer when user reverses thumb direction
      if (absDx >= this.REVERSE_SWIPE_X) {
        this.triggerHorizontalStep(dir, e.clientX, now);
      }
    } else {
      // Same direction: require a deliberate long drag + brief cooldown so one quick flick never jumps 2 lanes
      if (
        absDx >= this.FOLLOWUP_SWIPE_X &&
        now - this.lastStepTime >= this.FOLLOWUP_COOLDOWN_MS
      ) {
        this.triggerHorizontalStep(dir, e.clientX, now);
      }
    }
  };

  private triggerHorizontalStep(dir: -1 | 1, clientX: number, now: number): void {
    this.cb.onLaneDelta(dir);
    this.anchorX = clientX;
    this.lastStepDir = dir;
    this.lastStepTime = now;
    this.horizontalStepsTaken++;
  }

  private onPointerUp = (e: PointerEvent): void => {
    if (this.activePointerId !== e.pointerId) return;
    this.activePointerId = null;
    if (!this.enabled) return;

    const dt = performance.now() - this.pointerDownTime;
    const totalDist = Math.hypot(e.clientX - this.startX, e.clientY - this.startY);

    // Quick clean tap triggers jump
    if (
      !this.swipeConsumedVertical &&
      this.horizontalStepsTaken === 0 &&
      dt < this.TAP_MAX_MS &&
      totalDist < this.TAP_MAX_DIST
    ) {
      this.cb.onJump();
    }
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
      this.cb.onPauseToggle();
      return;
    }
    if (!this.enabled || e.repeat) return;

    switch (e.code) {
      case 'ArrowLeft':
      case 'KeyA':
        e.preventDefault();
        this.cb.onLaneDelta(-1);
        break;
      case 'ArrowRight':
      case 'KeyD':
        e.preventDefault();
        this.cb.onLaneDelta(1);
        break;
      case 'ArrowUp':
      case 'KeyW':
      case 'Space':
        e.preventDefault();
        this.cb.onJump();
        break;
      case 'ArrowDown':
      case 'KeyS':
        e.preventDefault();
        this.cb.onSlam();
        break;
    }
  };
}
