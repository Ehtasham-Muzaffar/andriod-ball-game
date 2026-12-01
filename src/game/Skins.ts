export interface OrbSkin {
  id: string;
  name: string;
  cost: number;
  shellColor: number;
  emissiveColor: number;
  coreColor: number;
  trailColor: number;
  metalness: number;
  roughness: number;
  previewGradient: string;
  prismatic?: boolean;
}

export const ORB_SKINS: OrbSkin[] = [
  {
    id: 'solar-gold',
    name: 'Solar Gold',
    cost: 0,
    shellColor: 0xfbbf24,
    emissiveColor: 0xd97706,
    coreColor: 0xfffbeb,
    trailColor: 0xf59e0b,
    metalness: 0.92,
    roughness: 0.12,
    previewGradient: 'radial-gradient(circle at 30% 30%, #FEF3C7, #F59E0B 55%, #78350F)',
  },
  {
    id: 'cobalt-pulse',
    name: 'Cobalt Pulse',
    cost: 25,
    shellColor: 0x38bdf8,
    emissiveColor: 0x0284c7,
    coreColor: 0xe0f2fe,
    trailColor: 0x22d3ee,
    metalness: 0.9,
    roughness: 0.1,
    previewGradient: 'radial-gradient(circle at 30% 30%, #E0F2FE, #0284C7 55%, #0F172A)',
  },
  {
    id: 'obsidian-core',
    name: 'Obsidian Core',
    cost: 60,
    shellColor: 0x1e293b,
    emissiveColor: 0xf43f5e,
    coreColor: 0x14b8a6,
    trailColor: 0xf43f5e,
    metalness: 0.95,
    roughness: 0.18,
    previewGradient: 'radial-gradient(circle at 30% 30%, #FB7185, #1E293B 55%, #090D16)',
  },
  {
    id: 'prismatic-nova',
    name: 'Prismatic Nova',
    cost: 120,
    shellColor: 0xf8fafc,
    emissiveColor: 0xc084fc,
    coreColor: 0xffffff,
    trailColor: 0xf472b6,
    metalness: 0.88,
    roughness: 0.08,
    previewGradient: 'radial-gradient(circle at 30% 30%, #FFFFFF, #FB7185 40%, #38BDF8 78%, #1E1B4B)',
    prismatic: true,
  },
];

export interface PlayerProgress {
  bestScore: number;
  totalShards: number;
  unlockedSkins: string[];
  equippedSkin: string;
  muted: boolean;
}

const STORAGE_KEY = 'solaris_drift_3d_v1';

export function loadProgress(): PlayerProgress {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PlayerProgress>;
      return {
        bestScore: typeof parsed.bestScore === 'number' ? parsed.bestScore : 0,
        totalShards: typeof parsed.totalShards === 'number' ? parsed.totalShards : 0,
        unlockedSkins: Array.isArray(parsed.unlockedSkins)
          ? Array.from(new Set(['solar-gold', ...parsed.unlockedSkins]))
          : ['solar-gold'],
        equippedSkin: typeof parsed.equippedSkin === 'string' ? parsed.equippedSkin : 'solar-gold',
        muted: Boolean(parsed.muted),
      };
    }
  } catch {
    // Safe fallback if storage is unavailable
  }
  return {
    bestScore: 0,
    totalShards: 0,
    unlockedSkins: ['solar-gold'],
    equippedSkin: 'solar-gold',
    muted: false,
  };
}

export function saveProgress(progress: PlayerProgress): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota errors
  }
}

export function getSkinById(id: string): OrbSkin {
  return ORB_SKINS.find((s) => s.id === id) ?? ORB_SKINS[0];
}
