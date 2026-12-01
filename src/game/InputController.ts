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

  private pointerActive = false;
  private startX = 0;
  private startY = 0;
  private lastStepX = 0;
  private swipeConsumedVertical = false;
  private horizontalStepsTaken = 0;
  private pointerDownTime = 0;

  private readonly SWIPE_X_THRESHOLD = 36;
  private readonly SWIPE_Y_THRESHOLD = 34;

  constructor(target: HTMLElement, callbacks: InputCallbacks) {
    this.target = target;
    this.cb = callbacks;
    this.bind();
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.pointerActive = false;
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

    this.pointerActive = true;
    this.startX = e.clientX;
    this.startY = e.clientY;
    this.lastStepX = e.clientX;
    this.swipeConsumedVertical = false;
    this.horizontalStepsTaken = 0;
    this.pointerDownTime = performance.now();
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.enabled || !this.pointerActive) return;

    const dxFromStep = e.clientX - this.lastStepX;
    const dy = e.clientY - this.startY;

    // Immediate responsive horizontal lane drag / swipe
    if (Math.abs(dxFromStep) >= this.SWIPE_X_THRESHOLD) {
      const dir: -1 | 1 = dxFromStep > 0 ? 1 : -1;
      this.cb.onLaneDelta(dir);
      this.lastStepX = e.clientX;
      this.horizontalStepsTaken++;
      return;
    }

    // Vertical swipe up (jump) or down (gravity slam)
    if (!this.swipeConsumedVertical && Math.abs(dy) >= this.SWIPE_Y_THRESHOLD) {
      const totalDx = Math.abs(e.clientX - this.startX);
      if (Math.abs(dy) > totalDx * 1.1) {
        this.swipeConsumedVertical = true;
        if (dy < 0) {
          this.cb.onJump();
        } else {
          this.cb.onSlam();
        }
      }
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.pointerActive) return;
    this.pointerActive = false;
    if (!this.enabled) return;

    const dt = performance.now() - this.pointerDownTime;
    const totalDist = Math.hypot(e.clientX - this.startX, e.clientY - this.startY);

    // Quick clean tap triggers jump
    if (
      !this.swipeConsumedVertical &&
      this.horizontalStepsTaken === 0 &&
      dt < 260 &&
      totalDist < 18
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
