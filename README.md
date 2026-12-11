# Genesis Pond

**Artificial Life & Live Neural-Network Evolution Observatory**

Genesis Pond is a zero-dependency browser simulation where bioluminescent digital organisms—each piloted by its own evolving **recurrent neural network** (`10 → 8 → 4`) and shaped by heritable morphology genes—swim, forage, hunt, dodge predators, navigate reefs, and speciate across generations.

## Highlights

- **Real Recurrent Neural Brains (`src/brain.js`)**: 10 sensory inputs (food/prey/threat bearings & proximity, left/right reef feeler whiskers, internal energy, pacemaker oscillator) → 8 hidden interneurons with short-term recurrent memory → 4 motor outputs (thrust, steering, burst dash, bioluminescent signal).
- **Heritable Morphology & Speciation (`src/genome.js`, `src/utils.js`)**: Size, speed, agility, vision range/FOV, armor spines, and diet affinity (`herbivore` ↔ `omnivore` ↔ `carnivore`) carry real metabolic trade-offs. Significant evolutionary drift mints new species clades with procedural binomial taxonomy names.
- **Interactive Ecosystem Physics (`src/world.js`)**: Spatial-hashed neighborhoods, 2D fluid flow currents, coral reef obstacles, organic detritus recycling, mutagenic radiation fields, and 4 biome presets (*Balanced Tidepool*, *Predator Arms Race*, *Current Maze*, *Famine & Bloom*).
- **Dark-Field Microscope & Live Visualizers (`src/renderer.js`, `src/visualizers.js`, `src/audio.js`)**: High-DPI pan/zoom viewport, click-to-inspect live neural activation graph, sensory sightlines, family lineage navigator, population sparklines, and optional procedural Web Audio hydrophone chimes.

## Quick Start

Requires Node.js 18+ (no external packages or build step required):

```bash
npm start
```

Then open **http://127.0.0.1:4173** in your browser.

## Run Tests

```bash
npm test
```

## Controls & Shortcuts

- **`1`–`7`**: Switch tools (`Inspect`, `Feed`, `Current`, `Reef`, `Mutagen`, `Spawn`, `Erase`)
- **`Space`**: Pause / resume
- **Mouse Wheel / Drag**: Zoom and pan camera
- **`F`**: Follow selected specimen
- **`V` / `C`**: Toggle vision cones / fluid flow vectors
- **`M`**: Toggle hydrophone ambience
- **`R`**: Fit pond to view
