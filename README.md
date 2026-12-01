# SOLARIS DRIFT 3D

An ultra-polished, 60fps endless 3D mobile arcade runner built with **Vite + TypeScript + Three.js + Tailwind CSS + Capacitor** — zero external `.glb` models, zero `.mp3` files, and zero framework re-renders inside the `requestAnimationFrame` loop.

## Features
- **100% Procedural 3D Art & Audio:** Dynamic GLSL sky dome, brushed-gold architectural sky-track, parallax monoliths, cloud sea, object-pooled crystal barriers & 25-shard 3D shatter physics, and a native Web Audio pentatonic synthesizer.
- **4 Atmospheric Biomes (Every 500m):** *Golden Mirage* → *Azure Zenith* → *Obsidian Eclipse* → *Astral Dawn*.
- **Solar Overdrive:** Collect 10 Energy Prisms to ignite 7 seconds of FOV-widening overdrive where smashing crystal barriers triggers 35ms hit-stop freeze frames, 3D shard explosions, haptics, and `+250 SMASH` combos.
- **Retention & Mobile Ready:** 4 unlockable procedural orb skins in the Skin Hangar, 1x Rewarded Ad revive hook, viral Share Score Card PNG generator, and Capacitor Android packaging.

## Run Locally
```bash
npm install && npm run dev
```

## Build & Export for Android (Capacitor)
```bash
npm run build && npx cap add android && npx cap sync
```

Then open the generated Android project in Android Studio:
```bash
npx cap open android
```
