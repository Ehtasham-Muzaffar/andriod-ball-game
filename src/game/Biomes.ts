import * as THREE from 'three';

export interface BiomeDefinition {
  id: string;
  name: string;
  dotColor: string;
  skyTop: THREE.Color;
  skyMid: THREE.Color;
  skyBottom: THREE.Color;
  fogColor: THREE.Color;
  sunColor: THREE.Color;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  railAccent: THREE.Color;
  crystalColor: THREE.Color;
  monolithColor: THREE.Color;
  cloudColor: THREE.Color;
}

export const BIOME_INTERVAL_METERS = 500;

export const BIOMES: BiomeDefinition[] = [
  {
    id: 'golden-mirage',
    name: 'GOLDEN MIRAGE',
    dotColor: '#F59E0B',
    skyTop: new THREE.Color('#7C2D12'),
    skyMid: new THREE.Color('#F59E0B'),
    skyBottom: new THREE.Color('#FEF3C7'),
    fogColor: new THREE.Color('#E89A3C'),
    sunColor: new THREE.Color('#FFF3D1'),
    hemiSky: new THREE.Color('#FEF3C7'),
    hemiGround: new THREE.Color('#7C2D12'),
    railAccent: new THREE.Color('#F59E0B'),
    crystalColor: new THREE.Color('#FDE68A'),
    monolithColor: new THREE.Color('#5C2412'),
    cloudColor: new THREE.Color('#FEF3C7'),
  },
  {
    id: 'azure-zenith',
    name: 'AZURE ZENITH',
    dotColor: '#0284C7',
    skyTop: new THREE.Color('#0F172A'),
    skyMid: new THREE.Color('#0284C7'),
    skyBottom: new THREE.Color('#F8FAFC'),
    fogColor: new THREE.Color('#6BBCE6'),
    sunColor: new THREE.Color('#F8FAFC'),
    hemiSky: new THREE.Color('#E0F2FE'),
    hemiGround: new THREE.Color('#0F172A'),
    railAccent: new THREE.Color('#38BDF8'),
    crystalColor: new THREE.Color('#BAE6FD'),
    monolithColor: new THREE.Color('#1E3A5F'),
    cloudColor: new THREE.Color('#F8FAFC'),
  },
  {
    id: 'obsidian-eclipse',
    name: 'OBSIDIAN ECLIPSE',
    dotColor: '#14B8A6',
    skyTop: new THREE.Color('#090D16'),
    skyMid: new THREE.Color('#134E4A'),
    skyBottom: new THREE.Color('#F43F5E'),
    fogColor: new THREE.Color('#12202E'),
    sunColor: new THREE.Color('#FDA4AF'),
    hemiSky: new THREE.Color('#14B8A6'),
    hemiGround: new THREE.Color('#090D16'),
    railAccent: new THREE.Color('#14B8A6'),
    crystalColor: new THREE.Color('#FB7185'),
    monolithColor: new THREE.Color('#0D1626'),
    cloudColor: new THREE.Color('#2DD4BF'),
  },
  {
    id: 'astral-dawn',
    name: 'ASTRAL DAWN',
    dotColor: '#FB7185',
    skyTop: new THREE.Color('#1E1B4B'),
    skyMid: new THREE.Color('#FB7185'),
    skyBottom: new THREE.Color('#FFF1F2'),
    fogColor: new THREE.Color('#C06C84'),
    sunColor: new THREE.Color('#FFF1F2'),
    hemiSky: new THREE.Color('#FFE4E6'),
    hemiGround: new THREE.Color('#1E1B4B'),
    railAccent: new THREE.Color('#FB7185'),
    crystalColor: new THREE.Color('#FECDD3'),
    monolithColor: new THREE.Color('#2A225A'),
    cloudColor: new THREE.Color('#FFF1F2'),
  },
];

export interface BlendedBiomeState {
  index: number;
  skyTop: THREE.Color;
  skyMid: THREE.Color;
  skyBottom: THREE.Color;
  fogColor: THREE.Color;
  sunColor: THREE.Color;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  railAccent: THREE.Color;
  crystalColor: THREE.Color;
  monolithColor: THREE.Color;
  cloudColor: THREE.Color;
}

export function createBlendedBiomeState(): BlendedBiomeState {
  const b = BIOMES[0];
  return {
    index: 0,
    skyTop: b.skyTop.clone(),
    skyMid: b.skyMid.clone(),
    skyBottom: b.skyBottom.clone(),
    fogColor: b.fogColor.clone(),
    sunColor: b.sunColor.clone(),
    hemiSky: b.hemiSky.clone(),
    hemiGround: b.hemiGround.clone(),
    railAccent: b.railAccent.clone(),
    crystalColor: b.crystalColor.clone(),
    monolithColor: b.monolithColor.clone(),
    cloudColor: b.cloudColor.clone(),
  };
}

/**
 * Smoothly interpolates between biomes every 500m with a 90m transition band
 * leading into each milestone, keeping allocations at zero.
 */
export function updateBlendedBiome(distanceMeters: number, out: BlendedBiomeState): number {
  const rawIdx = Math.floor(distanceMeters / BIOME_INTERVAL_METERS);
  const currentIdx = rawIdx % BIOMES.length;
  const nextIdx = (currentIdx + 1) % BIOMES.length;

  const progressInBiome = (distanceMeters % BIOME_INTERVAL_METERS) / BIOME_INTERVAL_METERS;
  // Hold steady for 82% of the biome, then smoothly transition over the final 18% (90m)
  let t = 0;
  if (progressInBiome > 0.82) {
    t = (progressInBiome - 0.82) / 0.18;
    // Smoothstep easing
    t = t * t * (3 - 2 * t);
  }

  const a = BIOMES[currentIdx];
  const b = BIOMES[nextIdx];

  out.index = currentIdx;
  out.skyTop.lerpColors(a.skyTop, b.skyTop, t);
  out.skyMid.lerpColors(a.skyMid, b.skyMid, t);
  out.skyBottom.lerpColors(a.skyBottom, b.skyBottom, t);
  out.fogColor.lerpColors(a.fogColor, b.fogColor, t);
  out.sunColor.lerpColors(a.sunColor, b.sunColor, t);
  out.hemiSky.lerpColors(a.hemiSky, b.hemiSky, t);
  out.hemiGround.lerpColors(a.hemiGround, b.hemiGround, t);
  out.railAccent.lerpColors(a.railAccent, b.railAccent, t);
  out.crystalColor.lerpColors(a.crystalColor, b.crystalColor, t);
  out.monolithColor.lerpColors(a.monolithColor, b.monolithColor, t);
  out.cloudColor.lerpColors(a.cloudColor, b.cloudColor, t);

  return currentIdx;
}
