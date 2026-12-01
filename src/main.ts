import './style.css';
import { AudioSynth } from './game/AudioSynth';
import { GameEngine, HudSnapshot, RunSummary } from './game/GameEngine';
import { getSkinById, loadProgress, ORB_SKINS, saveProgress } from './game/Skins';

const RING_CIRCUMFERENCE = 2 * Math.PI * 26; // ~163.36

function el<T extends Element = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing DOM element #${id}`);
  return node as unknown as T;
}

const canvas = el<HTMLCanvasElement>('game-canvas');
const hud = el('hud');
const hudScore = el('hud-score');
const hudMultiplier = el('hud-multiplier');
const hudDistance = el('hud-distance');
const hudShards = el('hud-shards');
const overdriveProgress = el<SVGCircleElement>('overdrive-progress');
const overdriveLabel = el('overdrive-label');
const overdriveSub = el('overdrive-sub');
const overdriveVignette = el('overdrive-vignette');
const floatingFx = el('floating-fx');

const biomeBanner = el('biome-banner');
const biomeDot = el('biome-dot');
const biomeName = el('biome-name');

const titleOverlay = el('title-overlay');
const titleBest = el('title-best');
const btnLaunch = el<HTMLButtonElement>('btn-launch');
const btnTitleHangar = el<HTMLButtonElement>('btn-title-hangar');
const btnTitleSound = el<HTMLButtonElement>('btn-title-sound');
const titleSoundOn = el('title-sound-on');
const titleSoundOff = el('title-sound-off');

const btnSound = el<HTMLButtonElement>('btn-sound');
const iconSoundOn = el('icon-sound-on');
const iconSoundOff = el('icon-sound-off');
const btnPause = el<HTMLButtonElement>('btn-pause');

const pauseOverlay = el('pause-overlay');
const btnResume = el<HTMLButtonElement>('btn-resume');
const btnPauseRestart = el<HTMLButtonElement>('btn-pause-restart');
const btnPauseHome = el<HTMLButtonElement>('btn-pause-home');

const gameoverOverlay = el('gameover-overlay');
const goNewBest = el('go-new-best');
const goScore = el('go-score');
const goBest = el('go-best');
const goDistance = el('go-distance');
const goShards = el('go-shards');
const goSkinLabel = el('go-skin-label');
const goSkinCount = el('go-skin-count');
const goSkinBar = el('go-skin-bar');
const btnRevive = el<HTMLButtonElement>('btn-revive');
const btnReviveText = el('btn-revive-text');
const btnPlayAgain = el<HTMLButtonElement>('btn-play-again');
const btnOpenHangar = el<HTMLButtonElement>('btn-open-hangar');
const btnShareCard = el<HTMLButtonElement>('btn-share-card');

const hangarDrawer = el('hangar-drawer');
const hangarShards = el('hangar-shards');
const hangarGrid = el('hangar-grid');
const btnCloseHangar = el<HTMLButtonElement>('btn-close-hangar');

const progress = loadProgress();
const audio = new AudioSynth(progress.muted);
let lastSummary: RunSummary | null = null;
let biomeBannerTimeout = 0;
let reviveBusy = false;

function syncSoundIcons(): void {
  const muted = audio.isMuted();
  iconSoundOn.classList.toggle('hidden', muted);
  iconSoundOff.classList.toggle('hidden', !muted);
  titleSoundOn.classList.toggle('hidden', muted);
  titleSoundOff.classList.toggle('hidden', !muted);
}

function showBiomeToast(name: string, dotColor: string): void {
  biomeName.textContent = name;
  biomeDot.style.backgroundColor = dotColor;
  biomeDot.style.color = dotColor;
  biomeBanner.style.opacity = '1';
  biomeBanner.style.transform = 'translate(-50%, 0px)';

  window.clearTimeout(biomeBannerTimeout);
  biomeBannerTimeout = window.setTimeout(() => {
    biomeBanner.style.opacity = '0';
    biomeBanner.style.transform = 'translate(-50%, -8px)';
  }, 2400);
}

function spawnFloatingText(text: string, tone: 'gold' | 'cyan' | 'rose'): void {
  const node = document.createElement('div');
  const toneClass =
    tone === 'cyan'
      ? 'text-cyan-200 drop-shadow-[0_0_18px_rgba(34,211,238,0.8)]'
      : tone === 'rose'
        ? 'text-rose-200 drop-shadow-[0_0_18px_rgba(251,113,133,0.8)]'
        : 'text-amber-200 drop-shadow-[0_0_18px_rgba(251,191,36,0.85)]';

  node.className = `floating-pop font-display text-xl sm:text-2xl font-extrabold tracking-[0.16em] uppercase whitespace-nowrap ${toneClass}`;
  node.textContent = text;
  floatingFx.appendChild(node);
  window.setTimeout(() => node.remove(), 980);
}

function updateHudDom(snap: HudSnapshot): void {
  hudScore.textContent = snap.score.toLocaleString();
  hudDistance.textContent = `${snap.distance}m`;
  hudShards.textContent = String(snap.shards);

  if (snap.multiplier > 1) {
    hudMultiplier.textContent = `x${snap.multiplier}`;
    hudMultiplier.style.opacity = '1';
  } else {
    hudMultiplier.style.opacity = '0';
  }

  const offset = RING_CIRCUMFERENCE * (1 - Math.max(0, Math.min(1, snap.overdriveRemainingRatio)));
  overdriveProgress.style.strokeDashoffset = offset.toFixed(2);

  if (snap.overdriveActive) {
    overdriveLabel.textContent = 'MAX';
    overdriveSub.textContent = 'DRIVE';
    overdriveLabel.classList.add('text-cyan-200');
  } else {
    overdriveLabel.textContent = `${snap.overdriveCharge}/10`;
    overdriveSub.textContent = 'SOLAR';
    overdriveLabel.classList.remove('text-cyan-200');
  }
}

function updateNextSkinProgressBar(): void {
  const nextLocked = ORB_SKINS.find((s) => !progress.unlockedSkins.includes(s.id));
  if (!nextLocked) {
    goSkinLabel.textContent = 'ALL ORB SKINS UNLOCKED';
    goSkinCount.textContent = '4 / 4';
    goSkinBar.style.width = '100%';
    return;
  }
  const clamped = Math.min(progress.totalShards, nextLocked.cost);
  const pct = Math.min(100, Math.round((clamped / nextLocked.cost) * 100));
  goSkinLabel.textContent = `NEXT ORB: ${nextLocked.name.toUpperCase()}`;
  goSkinCount.textContent = `${clamped} / ${nextLocked.cost}`;
  goSkinBar.style.width = `${pct}%`;
}

function renderHangar(): void {
  hangarShards.textContent = progress.totalShards.toLocaleString();
  hangarGrid.innerHTML = '';

  for (const skin of ORB_SKINS) {
    const unlocked = progress.unlockedSkins.includes(skin.id);
    const equipped = progress.equippedSkin === skin.id;
    const canAfford = progress.totalShards >= skin.cost;

    const card = document.createElement('button');
    card.type = 'button';
    card.className = `rounded-2xl p-3.5 text-left border transition active:scale-[0.98] ${
      equipped
        ? 'bg-white/15 border-amber-300/70 shadow-[0_0_24px_rgba(251,191,36,0.2)]'
        : 'bg-white/[0.05] hover:bg-white/[0.09] border-white/10'
    }`;

    const statusBadge = equipped
      ? `<span class="text-amber-300 font-bold">EQUIPPED</span>`
      : unlocked
        ? `<span class="text-white/75">SELECT</span>`
        : canAfford
          ? `<span class="text-cyan-300 font-bold">UNLOCK · ${skin.cost}</span>`
          : `<span class="text-white/45">LOCKED · ${skin.cost}</span>`;

    card.innerHTML = `
      <div class="flex items-center gap-3 mb-2.5">
        <div class="w-10 h-10 rounded-full shrink-0 border border-white/25 shadow-lg" style="background: ${skin.previewGradient};"></div>
        <div class="min-w-0">
          <div class="font-display text-sm font-extrabold text-white truncate">${skin.name}</div>
          <div class="font-mono text-[10px] tracking-[0.14em] uppercase mt-0.5">${statusBadge}</div>
        </div>
      </div>
    `;

    card.addEventListener('click', () => {
      audio.unlock();
      if (unlocked) {
        progress.equippedSkin = skin.id;
        saveProgress(progress);
        engine.setSkin(skin);
        audio.playLaneShift();
        renderHangar();
      } else if (canAfford) {
        progress.totalShards -= skin.cost;
        progress.unlockedSkins.push(skin.id);
        progress.equippedSkin = skin.id;
        saveProgress(progress);
        engine.setSkin(skin);
        audio.playOverdriveStart();
        renderHangar();
        updateNextSkinProgressBar();
      }
    });

    hangarGrid.appendChild(card);
  }
}

function showTitleScreen(): void {
  titleBest.textContent = progress.bestScore.toLocaleString();
  hud.style.opacity = '0';
  pauseOverlay.classList.add('hidden');
  pauseOverlay.classList.remove('flex');
  gameoverOverlay.classList.add('hidden');
  gameoverOverlay.classList.remove('flex');
  titleOverlay.classList.remove('hidden', 'pointer-events-none');
  titleOverlay.style.opacity = '1';
}

function launchGame(): void {
  titleOverlay.style.opacity = '0';
  titleOverlay.classList.add('pointer-events-none');
  window.setTimeout(() => {
    if (engine.getPhase() !== 'title') {
      titleOverlay.classList.add('hidden');
    }
  }, 420);

  pauseOverlay.classList.add('hidden');
  pauseOverlay.classList.remove('flex');
  gameoverOverlay.classList.add('hidden');
  gameoverOverlay.classList.remove('flex');
  hud.style.opacity = '1';

  engine.startNewRun();
}

const engine = new GameEngine(canvas, audio, getSkinById(progress.equippedSkin), {
  onHudUpdate: updateHudDom,
  onBiomeChanged: showBiomeToast,
  onFloatingText: spawnFloatingText,
  onOverdriveState: (active) => {
    overdriveVignette.style.opacity = active ? '1' : '0';
  },
  onPauseChanged: (paused) => {
    pauseOverlay.classList.toggle('hidden', !paused);
    pauseOverlay.classList.toggle('flex', paused);
  },
  onGameOver: (summary) => {
    lastSummary = summary;
    const isNewBest = summary.score > progress.bestScore;
    if (isNewBest) {
      progress.bestScore = summary.score;
    }
    progress.totalShards += summary.shards;
    saveProgress(progress);

    goScore.textContent = summary.score.toLocaleString();
    goBest.textContent = progress.bestScore.toLocaleString();
    goDistance.textContent = `${summary.distance}m`;
    goShards.textContent = String(summary.shards);
    goNewBest.classList.toggle('hidden', !isNewBest);
    titleBest.textContent = progress.bestScore.toLocaleString();

    updateNextSkinProgressBar();

    reviveBusy = false;
    btnRevive.disabled = !summary.canRevive;
    btnRevive.classList.toggle('hidden', !summary.canRevive);
    btnReviveText.textContent = 'WATCH AD TO REVIVE (1x)';

    gameoverOverlay.classList.remove('hidden');
    gameoverOverlay.classList.add('flex');
  },
});

// Sound Toggles
function toggleSound(): void {
  audio.unlock();
  const nextMuted = !audio.isMuted();
  audio.setMuted(nextMuted);
  progress.muted = nextMuted;
  saveProgress(progress);
  syncSoundIcons();
}

btnSound.addEventListener('click', toggleSound);
btnTitleSound.addEventListener('click', toggleSound);

// Launch & Navigation
btnLaunch.addEventListener('click', launchGame);
btnPause.addEventListener('click', () => engine.pause());
btnResume.addEventListener('click', () => engine.resume());
btnPauseRestart.addEventListener('click', launchGame);
btnPauseHome.addEventListener('click', () => {
  engine.returnToTitle();
  showTitleScreen();
});

btnPlayAgain.addEventListener('click', launchGame);

// Rewarded Ad Revive Hook (2-second simulated countdown ready for AdMob Rewarded callback)
btnRevive.addEventListener('click', () => {
  if (reviveBusy || !lastSummary?.canRevive) return;
  reviveBusy = true;
  btnRevive.disabled = true;
  audio.unlock();

  let secondsLeft = 2;
  btnReviveText.textContent = `REVIVING IN ${secondsLeft}s...`;
  const timer = window.setInterval(() => {
    secondsLeft--;
    if (secondsLeft > 0) {
      btnReviveText.textContent = `REVIVING IN ${secondsLeft}s...`;
    } else {
      window.clearInterval(timer);
      reviveBusy = false;
      gameoverOverlay.classList.add('hidden');
      gameoverOverlay.classList.remove('flex');
      engine.revive();
    }
  }, 1000);
});

// Skin Hangar Drawer
function openHangar(): void {
  audio.unlock();
  renderHangar();
  hangarDrawer.classList.remove('hidden');
  hangarDrawer.classList.add('flex');
}

function closeHangar(): void {
  hangarDrawer.classList.add('hidden');
  hangarDrawer.classList.remove('flex');
}

btnTitleHangar.addEventListener('click', openHangar);
btnOpenHangar.addEventListener('click', openHangar);
btnCloseHangar.addEventListener('click', closeHangar);
hangarDrawer.addEventListener('click', (e) => {
  if (e.target === hangarDrawer) closeHangar();
});

// Viral Share Score Card
btnShareCard.addEventListener('click', async () => {
  if (!lastSummary) return;
  const originalLabel = btnShareCard.textContent ?? 'SHARE CARD';
  btnShareCard.textContent = 'RENDERING...';
  try {
    const blob = await engine.generateShareCard(lastSummary, progress.bestScore);
    if (!blob) return;

    const file = new File([blob], 'solaris-drift-score.png', { type: 'image/png' });
    const shareText = `I drifted ${lastSummary.distance}m and scored ${lastSummary.score.toLocaleString()} in SOLARIS DRIFT 3D!`;

    if (
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] })
    ) {
      await navigator.share({
        title: 'SOLARIS DRIFT 3D',
        text: shareText,
        files: [file],
      });
    } else if (typeof navigator.share === 'function') {
      await navigator.share({
        title: 'SOLARIS DRIFT 3D',
        text: shareText,
      });
    } else {
      // Desktop fallback: download the generated PNG score card
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `solaris-drift-${lastSummary.score}.png`;
      link.click();
      URL.revokeObjectURL(url);
    }
  } catch {
    // User cancelled share sheet
  } finally {
    btnShareCard.textContent = originalLabel;
  }
});

// Quick desktop Space/Enter launch from title screen
window.addEventListener('keydown', (e) => {
  if (engine.getPhase() === 'title' && (e.code === 'Space' || e.code === 'Enter')) {
    if (hangarDrawer.classList.contains('hidden')) {
      e.preventDefault();
      launchGame();
    }
  }
});

syncSoundIcons();
showTitleScreen();
