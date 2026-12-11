// Utility math, spatial hashing, and procedural biological taxonomy

export const TAU = Math.PI * 2;

export function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function wrapAngle(angle) {
  let a = angle;
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

export function randRange(min, max) {
  return min + Math.random() * (max - min);
}

export function randGaussian() {
  // Box-Muller transform
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(TAU * v);
}

export function hsla(h, s, l, a = 1) {
  const hue = ((h % 360) + 360) % 360;
  return `hsla(${hue.toFixed(1)}, ${s.toFixed(1)}%, ${l.toFixed(1)}%, ${a})`;
}

/**
 * Uniform-grid spatial hash for O(1) local neighbor lookups.
 */
export class SpatialHash {
  constructor(cellSize = 90) {
    this.cellSize = cellSize;
    this.invCellSize = 1 / cellSize;
    this.cells = new Map();
  }

  clear() {
    this.cells.clear();
  }

  _key(cx, cy) {
    return (cx + 10000) * 20001 + (cy + 10000);
  }

  insert(item) {
    const cx = Math.floor(item.x * this.invCellSize);
    const cy = Math.floor(item.y * this.invCellSize);
    const key = this._key(cx, cy);
    let bucket = this.cells.get(key);
    if (!bucket) {
      bucket = [];
      this.cells.set(key, bucket);
    }
    bucket.push(item);
  }

  query(x, y, radius, callback) {
    const minX = Math.floor((x - radius) * this.invCellSize);
    const maxX = Math.floor((x + radius) * this.invCellSize);
    const minY = Math.floor((y - radius) * this.invCellSize);
    const maxY = Math.floor((y + radius) * this.invCellSize);
    const rSq = radius * radius;

    for (let cx = minX; cx <= maxX; cx++) {
      for (let cy = minY; cy <= maxY; cy++) {
        const bucket = this.cells.get(this._key(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const item = bucket[i];
          const dx = item.x - x;
          const dy = item.y - y;
          const distSq = dx * dx + dy * dy;
          if (distSq <= rSq) {
            callback(item, distSq, dx, dy);
          }
        }
      }
    }
  }
}

const GENERA_HERB = [
  'Luminaria', 'Chloris', 'Ciliata', 'Vorticella', 'Thalassa',
  'Plankto', 'Aurelia', 'Spirogyra', 'Elysia', 'Pelagia', 'Nereis', 'Solaria'
];
const GENERA_OMNI = [
  'Versatilis', 'Chrysalis', 'Noctiluca', 'Vespera', 'Proteus',
  'Mirella', 'Aetheria', 'Lumina', 'Sirenella', 'Orbis', 'Zephyra', 'Kinetis'
];
const GENERA_PRED = [
  'Voracis', 'Draconis', 'Raptoria', 'Ignis', 'Scylla',
  'Mantis', 'Sanguis', 'Vexilla', 'Nyxia', 'Carcharis', 'Stygia', 'Fulgura'
];

const EPITHETS_FAST = ['velox', 'cursor', 'sagitta', 'fugax', 'fulgens'];
const EPITHETS_LARGE = ['magna', 'gigantea', 'titanis', 'profunda', 'regia'];
const EPITHETS_KEEN = ['oculata', 'vigilans', 'lucida', 'clara', 'perspicax'];
const EPITHETS_ARMOR = ['spinosa', 'loricata', 'ferox', 'armata', 'cristata'];
const EPITHETS_CALM = ['tranquilla', 'mitis', 'tenera', 'gracilis', 'serena'];

let speciesCounter = 1;

export function resetTaxonomyCounter() {
  speciesCounter = 1;
}

/**
 * Generates an evocative pseudo-Latin binomial species name reflecting its phenotype.
 */
export function generateSpeciesName(genome) {
  const pool =
    genome.diet < 0.34
      ? GENERA_HERB
      : genome.diet < 0.66
        ? GENERA_OMNI
        : GENERA_PRED;

  const genusIndex =
    Math.abs(Math.floor(genome.hue * 0.37 + speciesCounter * 7)) % pool.length;
  const genus = pool[genusIndex];

  let epithets = EPITHETS_CALM;
  if (genome.armor > 0.58) epithets = EPITHETS_ARMOR;
  else if (genome.speed > 1.2) epithets = EPITHETS_FAST;
  else if (genome.size > 11.5) epithets = EPITHETS_LARGE;
  else if (genome.visionRange > 185) epithets = EPITHETS_KEEN;

  const epithet = epithets[speciesCounter % epithets.length];
  const code = speciesCounter++;
  return {
    id: `SP-${String(code).padStart(3, '0')}`,
    name: `${genus} ${epithet}`,
  };
}

export function dietCategory(diet) {
  if (diet < 0.35) return 'herbivore';
  if (diet < 0.65) return 'omnivore';
  return 'carnivore';
}
