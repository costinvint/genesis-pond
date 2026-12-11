import { NeuralBrain } from './brain.js';
import { Genome } from './genome.js';
import {
  SpatialHash,
  TAU,
  clamp,
  dietCategory,
  generateSpeciesName,
  randRange,
  resetTaxonomyCounter,
  wrapAngle,
} from './utils.js';

export const WORLD_WIDTH = 2200;
export const WORLD_HEIGHT = 1350;

export const BIOMES = {
  tidepool: {
    id: 'tidepool',
    label: 'Balanced Tidepool',
    description: 'Gentle eddies, coral islets, and a balanced food web.',
    foodRate: 2.8,
    maxFood: 420,
    metabolismScale: 1.0,
    mutationScale: 1.0,
    currentStrength: 1.0,
    seasonal: false,
    initialCounts: { herbivore: 44, omnivore: 14, predator: 8 },
  },
  arms_race: {
    id: 'arms_race',
    label: 'Predator Arms Race',
    description: 'Open waters with abundant hunters driving rapid evasion & armor.',
    foodRate: 3.4,
    maxFood: 460,
    metabolismScale: 1.05,
    mutationScale: 1.35,
    currentStrength: 0.75,
    seasonal: false,
    initialCounts: { herbivore: 46, omnivore: 10, predator: 16 },
  },
  current_maze: {
    id: 'current_maze',
    label: 'Current Maze',
    description: 'Swirling jetstreams and reef canyons rewarding agile navigation.',
    foodRate: 2.9,
    maxFood: 420,
    metabolismScale: 0.95,
    mutationScale: 1.15,
    currentStrength: 1.65,
    seasonal: false,
    initialCounts: { herbivore: 42, omnivore: 16, predator: 7 },
  },
  famine_bloom: {
    id: 'famine_bloom',
    label: 'Famine & Bloom',
    description: 'Boom-and-bust seasonal algal cycles selecting for endurance.',
    foodRate: 2.4,
    maxFood: 500,
    metabolismScale: 0.92,
    mutationScale: 1.25,
    currentStrength: 1.0,
    seasonal: true,
    initialCounts: { herbivore: 40, omnivore: 18, predator: 7 },
  },
};

let nextCreatureId = 1;
let nextFoodId = 1;
let nextReefId = 1;

export class Creature {
  constructor({
    x,
    y,
    angle = randRange(0, TAU),
    genome,
    brain,
    speciesId,
    speciesName,
    generation = 1,
    parentId = null,
    energy = null,
    mutationDelta = 0,
  }) {
    this.id = nextCreatureId++;
    this.x = x;
    this.y = y;
    this.vx = Math.cos(angle) * 18;
    this.vy = Math.sin(angle) * 18;
    this.angle = angle;

    this.genome = genome;
    this.brain = brain;
    this.speciesId = speciesId;
    this.speciesName = speciesName;
    this.generation = generation;
    this.parentId = parentId;
    this.childrenIds = [];
    this.mutationDelta = mutationDelta;

    this.radius = genome.size;
    this.maxEnergy = 78 + genome.size * 9.5;
    this.energy = energy ?? this.maxEnergy * 0.68;
    this.age = 0;
    this.maxAge = 165 + genome.size * 7.5 + randRange(-18, 22);
    this.reproCooldown = 7;
    this.offspringCount = 0;
    this.foodEaten = 0;
    this.kills = 0;
    this.phase = randRange(0, TAU);
    this.isDead = false;
    this.deathCause = null;

    // Visual & feedback states
    this.dashAmount = 0;
    this.signalAmount = 0;
    this.eatFlash = 0;
    this.hurtFlash = 0;
    this.birthFlash = 1.0;

    // Sensory debug snapshot for live microscope overlay
    this.lastSense = {
      foodTarget: null,
      threatTarget: null,
      preyTarget: null,
      reefLeft: 0,
      reefRight: 0,
    };

    // Multi-segment undulating flagellum trail
    this.tail = [];
    const segLen = Math.max(3.5, this.radius * 0.55);
    for (let i = 0; i < genome.tailSegments; i++) {
      this.tail.push({
        x: x - Math.cos(angle) * segLen * (i + 1),
        y: y - Math.sin(angle) * segLen * (i + 1),
      });
    }
  }

  get dietType() {
    return dietCategory(this.genome.diet);
  }
}

export class PondWorld {
  constructor(options = {}) {
    this.width = options.width ?? WORLD_WIDTH;
    this.height = options.height ?? WORLD_HEIGHT;
    this.onEvent = options.onEvent ?? null;

    // Fluid vector field grid
    this.flowCols = 44;
    this.flowRows = 27;
    this.flowCellW = this.width / this.flowCols;
    this.flowCellH = this.height / this.flowRows;
    this.flowX = new Float32Array(this.flowCols * this.flowRows);
    this.flowY = new Float32Array(this.flowCols * this.flowRows);

    // Spatial hashes
    this.creatureGrid = new SpatialHash(110);
    this.foodGrid = new SpatialHash(95);

    // Simulation parameters (modifiable live via UI)
    this.params = {
      mutationScale: 1.0,
      foodRate: 2.8,
      maxFood: 420,
      metabolismScale: 1.0,
      currentStrength: 1.0,
      seasonal: false,
    };

    this.biomeId = 'tidepool';
    this.reset('tidepool');
  }

  reset(biomeId = this.biomeId) {
    const biome = BIOMES[biomeId] ?? BIOMES.tidepool;
    this.biomeId = biome.id;
    this.params.foodRate = biome.foodRate;
    this.params.maxFood = biome.maxFood;
    this.params.metabolismScale = biome.metabolismScale;
    this.params.mutationScale = biome.mutationScale;
    this.params.currentStrength = biome.currentStrength;
    this.params.seasonal = biome.seasonal;

    nextCreatureId = 1;
    nextFoodId = 1;
    nextReefId = 1;
    resetTaxonomyCounter();

    this.time = 0;
    this.tickCount = 0;
    this.totalBirths = 0;
    this.totalDeaths = 0;
    this.maxGeneration = 1;
    this.seasonPhase = 0;

    this.creatures = [];
    this.creatureIndex = new Map(); // id -> Creature (includes living & recently dead refs)
    this.foods = [];
    this.reefs = [];
    this.mutagens = [];
    this.effects = []; // Expanding rings, sparks, mitosis bursts

    // Clade / Species registry: speciesId -> metadata
    this.speciesRegistry = new Map();

    // Telemetry history for live sparklines (up to 160 samples)
    this.history = [];
    this._historyAccumulator = 0;
    this._foodSpawnAccumulator = 0;

    // Build biome terrain, flow field, food, and primordial population
    this._buildBiomeEnvironment(biome);
    this._seedInitialEcosystem(biome);
    this._recordTelemetry();
  }

  _buildBiomeEnvironment(biome) {
    this.flowX.fill(0);
    this.flowY.fill(0);

    // Generate gentle natural eddies
    const eddies =
      biome.id === 'current_maze'
        ? [
            { x: this.width * 0.25, y: this.height * 0.3, strength: 46, dir: 1 },
            { x: this.width * 0.5, y: this.height * 0.68, strength: 52, dir: -1 },
            { x: this.width * 0.76, y: this.height * 0.32, strength: 48, dir: 1 },
            { x: this.width * 0.5, y: this.height * 0.22, strength: 38, dir: -1 },
          ]
        : [
            { x: this.width * 0.3, y: this.height * 0.42, strength: 22, dir: 1 },
            { x: this.width * 0.72, y: this.height * 0.58, strength: 24, dir: -1 },
          ];

    for (let gy = 0; gy < this.flowRows; gy++) {
      for (let gx = 0; gx < this.flowCols; gx++) {
        const wx = (gx + 0.5) * this.flowCellW;
        const wy = (gy + 0.5) * this.flowCellH;
        let vx = 0;
        let vy = 0;
        for (const eddy of eddies) {
          const dx = wx - eddy.x;
          const dy = wy - eddy.y;
          const dist = Math.hypot(dx, dy) + 1;
          const falloff = Math.exp(-(dist * dist) / (380 * 380));
          vx += (-dy / dist) * eddy.strength * eddy.dir * falloff;
          vy += (dx / dist) * eddy.strength * eddy.dir * falloff;
        }
        const idx = gy * this.flowCols + gx;
        this.flowX[idx] = vx;
        this.flowY[idx] = vy;
      }
    }

    // Add biome-specific coral/stone reefs
    if (biome.id === 'tidepool') {
      this._addReefCluster(this.width * 0.33, this.height * 0.46, 3, 44);
      this._addReefCluster(this.width * 0.67, this.height * 0.54, 3, 48);
      this.addReef(this.width * 0.5, this.height * 0.24, 38);
      this.addReef(this.width * 0.5, this.height * 0.78, 36);
    } else if (biome.id === 'current_maze') {
      this._addReefCluster(this.width * 0.26, this.height * 0.55, 4, 48);
      this._addReefCluster(this.width * 0.5, this.height * 0.38, 4, 52);
      this._addReefCluster(this.width * 0.74, this.height * 0.62, 4, 48);
      this._addReefCluster(this.width * 0.5, this.height * 0.75, 3, 42);
    } else if (biome.id === 'famine_bloom') {
      this._addReefCluster(this.width * 0.42, this.height * 0.5, 2, 42);
      this._addReefCluster(this.width * 0.6, this.height * 0.48, 2, 40);
    } else if (biome.id === 'arms_race') {
      // Sparse cover rocks
      this.addReef(this.width * 0.32, this.height * 0.35, 34);
      this.addReef(this.width * 0.68, this.height * 0.65, 34);
    }
  }

  _addReefCluster(cx, cy, count, baseRadius) {
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * TAU + randRange(-0.4, 0.4);
      const dist = i === 0 ? 0 : baseRadius * randRange(0.75, 1.3);
      const r = baseRadius * randRange(0.68, 1.08);
      this.addReef(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist, r);
    }
  }

  addReef(x, y, radius = 38) {
    const cx = clamp(x, 60, this.width - 60);
    const cy = clamp(y, 60, this.height - 60);
    // Avoid overlapping exact same center
    for (const existing of this.reefs) {
      if (Math.hypot(existing.x - cx, existing.y - cy) < radius * 0.55) {
        existing.radius = Math.min(82, existing.radius + 4);
        return existing;
      }
    }
    // Pre-generate organic lobular contour points
    const vertices = [];
    const lobes = 11;
    const phaseA = randRange(0, TAU);
    const phaseB = randRange(0, TAU);
    for (let i = 0; i < lobes; i++) {
      const theta = (i / lobes) * TAU;
      const wobble =
        1 +
        0.12 * Math.sin(theta * 3 + phaseA) +
        0.07 * Math.cos(theta * 5 + phaseB);
      vertices.push({
        angle: theta,
        scale: wobble,
      });
    }
    const reef = {
      id: nextReefId++,
      x: cx,
      y: cy,
      radius: clamp(radius, 18, 84),
      hue: randRange(186, 212),
      vertices,
    };
    this.reefs.push(reef);
    return reef;
  }

  eraseAt(x, y, radius = 70) {
    // Remove reefs inside radius
    this.reefs = this.reefs.filter(
      (reef) => Math.hypot(reef.x - x, reef.y - y) > radius + reef.radius * 0.5
    );
    // Remove mutagen zones inside radius
    this.mutagens = this.mutagens.filter(
      (m) => Math.hypot(m.x - x, m.y - y) > radius + m.radius * 0.4
    );
    // Dampen fluid currents inside radius
    for (let gy = 0; gy < this.flowRows; gy++) {
      for (let gx = 0; gx < this.flowCols; gx++) {
        const wx = (gx + 0.5) * this.flowCellW;
        const wy = (gy + 0.5) * this.flowCellH;
        const dist = Math.hypot(wx - x, wy - y);
        if (dist < radius * 1.4) {
          const factor = clamp(dist / (radius * 1.4), 0, 1);
          const idx = gy * this.flowCols + gx;
          this.flowX[idx] *= factor * 0.5;
          this.flowY[idx] *= factor * 0.5;
        }
      }
    }
  }

  paintCurrent(x, y, dx, dy, radius = 135) {
    const mag = Math.hypot(dx, dy);
    if (mag < 0.5) return;
    const force = clamp(mag * 4.5, 18, 125);
    const nx = dx / mag;
    const ny = dy / mag;

    for (let gy = 0; gy < this.flowRows; gy++) {
      for (let gx = 0; gx < this.flowCols; gx++) {
        const wx = (gx + 0.5) * this.flowCellW;
        const wy = (gy + 0.5) * this.flowCellH;
        const dist = Math.hypot(wx - x, wy - y);
        if (dist < radius) {
          const w = (1 - dist / radius) * 0.42;
          const idx = gy * this.flowCols + gx;
          this.flowX[idx] = clamp(this.flowX[idx] * (1 - w * 0.35) + nx * force * w, -120, 120);
          this.flowY[idx] = clamp(this.flowY[idx] * (1 - w * 0.35) + ny * force * w, -120, 120);
        }
      }
    }
  }

  addMutagen(x, y, radius = 120) {
    const cx = clamp(x, 40, this.width - 40);
    const cy = clamp(y, 40, this.height - 40);
    // Refresh existing overlapping mutagen instead of stacking endlessly
    for (const m of this.mutagens) {
      if (Math.hypot(m.x - cx, m.y - cy) < radius * 0.65) {
        m.ttl = Math.min(28, m.ttl + 12);
        m.radius = Math.min(180, m.radius + 10);
        return m;
      }
    }
    const zone = {
      x: cx,
      y: cy,
      radius,
      ttl: 22,
      maxTtl: 22,
      phase: randRange(0, TAU),
    };
    this.mutagens.push(zone);
    this._pushEffect('mutagen', cx, cy, '#d966ff', radius * 0.8);
    return zone;
  }

  scatterFood(x, y, count = 12, spread = 65, kind = 'plankton') {
    for (let i = 0; i < count; i++) {
      if (this.foods.length >= this.params.maxFood + 160) break;
      const ang = randRange(0, TAU);
      const r = Math.sqrt(Math.random()) * spread;
      const fx = clamp(x + Math.cos(ang) * r, 35, this.width - 35);
      const fy = clamp(y + Math.sin(ang) * r, 35, this.height - 35);
      if (this._isInsideReef(fx, fy, 8)) continue;
      this.foods.push({
        id: nextFoodId++,
        x: fx,
        y: fy,
        vx: randRange(-6, 6),
        vy: randRange(-6, 6),
        energy: kind === 'detritus' ? randRange(24, 38) : randRange(16, 26),
        radius: kind === 'detritus' ? randRange(3.2, 4.8) : randRange(2.2, 3.6),
        kind, // 'plankton' | 'detritus'
        hue: kind === 'detritus' ? randRange(28, 48) : randRange(132, 168),
        phase: randRange(0, TAU),
        age: 0,
      });
    }
  }

  _registerSpecies(genome, parentSpeciesId = null) {
    const info = generateSpeciesName(genome);
    this.speciesRegistry.set(info.id, {
      id: info.id,
      name: info.name,
      parentSpeciesId,
      foundedAt: this.time,
      founderGenome: genome.clone(),
      hue: genome.hue,
      diet: genome.diet,
      peakPop: 1,
      totalBorn: 1,
    });
    return info;
  }

  spawnOrganism({
    x = null,
    y = null,
    archetype = 'random',
    genome = null,
    brain = null,
    speciesId = null,
    speciesName = null,
    generation = 1,
    parentId = null,
    energy = null,
  } = {}) {
    let sx = x;
    let sy = y;
    if (sx == null || sy == null) {
      for (let tries = 0; tries < 20; tries++) {
        sx = randRange(90, this.width - 90);
        sy = randRange(90, this.height - 90);
        if (!this._isInsideReef(sx, sy, 22)) break;
      }
    }
    const g = genome ? genome.clone() : Genome.createArchetype(archetype);
    const b = brain ? brain.clone() : NeuralBrain.createInstinctSeed(g.diet);

    let sId = speciesId;
    let sName = speciesName;
    if (!sId || !sName) {
      const sp = this._registerSpecies(g);
      sId = sp.id;
      sName = sp.name;
    }

    const creature = new Creature({
      x: clamp(sx, 32, this.width - 32),
      y: clamp(sy, 32, this.height - 32),
      genome: g,
      brain: b,
      speciesId: sId,
      speciesName: sName,
      generation,
      parentId,
      energy,
    });
    this.creatures.push(creature);
    this.creatureIndex.set(creature.id, creature);
    this._pushEffect('spawn', creature.x, creature.y, `hsl(${g.hue}, 82%, 62%)`, creature.radius * 2.6);
    return creature;
  }

  cloneCreature(source, offsetDist = 28) {
    if (!source) return null;
    const ang = randRange(0, TAU);
    return this.spawnOrganism({
      x: source.x + Math.cos(ang) * offsetDist,
      y: source.y + Math.sin(ang) * offsetDist,
      genome: source.genome,
      brain: source.brain,
      speciesId: source.speciesId,
      speciesName: source.speciesName,
      generation: source.generation,
      parentId: source.id,
      energy: source.maxEnergy * 0.72,
    });
  }

  _seedInitialEcosystem(biome) {
    // Seed initial algae/plankton blooms across pond
    const initialFood = Math.floor(biome.maxFood * 0.62);
    for (let i = 0; i < initialFood; i += 6) {
      this.scatterFood(
        randRange(100, this.width - 100),
        randRange(100, this.height - 100),
        6,
        95,
        'plankton'
      );
    }

    // Seed founder clades (so there are recognizable families from second 1)
    const seedGroup = (type, total, cladeCount) => {
      const founders = [];
      for (let c = 0; c < cladeCount; c++) {
        const g = Genome.createArchetype(type);
        const sp = this._registerSpecies(g);
        const b = NeuralBrain.createInstinctSeed(g.diet);
        founders.push({ genome: g, brain: b, species: sp });
      }
      for (let i = 0; i < total; i++) {
        const f = founders[i % founders.length];
        const { genome: gMut } = f.genome.mutate(0.45);
        const { brain: bMut } = f.brain.mutate(0.1, 0.16);
        this.spawnOrganism({
          genome: gMut,
          brain: bMut,
          speciesId: f.species.id,
          speciesName: f.species.name,
          generation: 1,
        });
      }
    };

    seedGroup('herbivore', biome.initialCounts.herbivore, 4);
    seedGroup('omnivore', biome.initialCounts.omnivore, 2);
    seedGroup('predator', biome.initialCounts.predator, 2);
  }

  _isInsideReef(x, y, margin = 0) {
    for (let i = 0; i < this.reefs.length; i++) {
      const reef = this.reefs[i];
      const dx = x - reef.x;
      const dy = y - reef.y;
      const r = reef.radius + margin;
      if (dx * dx + dy * dy < r * r) return true;
    }
    return false;
  }

  sampleFlow(x, y) {
    const gx = clamp(x / this.flowCellW - 0.5, 0, this.flowCols - 1.001);
    const gy = clamp(y / this.flowCellH - 0.5, 0, this.flowRows - 1.001);
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const x1 = Math.min(x0 + 1, this.flowCols - 1);
    const y1 = Math.min(y0 + 1, this.flowRows - 1);
    const tx = gx - x0;
    const ty = gy - y0;

    const i00 = y0 * this.flowCols + x0;
    const i10 = y0 * this.flowCols + x1;
    const i01 = y1 * this.flowCols + x0;
    const i11 = y1 * this.flowCols + x1;

    const vx0 = this.flowX[i00] * (1 - tx) + this.flowX[i10] * tx;
    const vx1 = this.flowX[i01] * (1 - tx) + this.flowX[i11] * tx;
    const vy0 = this.flowY[i00] * (1 - tx) + this.flowY[i10] * tx;
    const vy1 = this.flowY[i01] * (1 - tx) + this.flowY[i11] * tx;

    const scale = this.params.currentStrength;
    return {
      vx: (vx0 * (1 - ty) + vx1 * ty) * scale,
      vy: (vy0 * (1 - ty) + vy1 * ty) * scale,
    };
  }

  _localMutationMultiplier(x, y) {
    let mult = this.params.mutationScale;
    for (let i = 0; i < this.mutagens.length; i++) {
      const m = this.mutagens[i];
      const dist = Math.hypot(x - m.x, y - m.y);
      if (dist < m.radius) {
        const intensity = 1 - dist / m.radius;
        mult += 3.2 * intensity;
      }
    }
    return mult;
  }

  _pushEffect(type, x, y, color, maxRadius = 26) {
    if (this.effects.length > 90) this.effects.shift();
    this.effects.push({
      type,
      x,
      y,
      color,
      age: 0,
      duration: type === 'speciation' ? 1.45 : type === 'mutagen' ? 1.1 : 0.65,
      maxRadius,
    });
  }

  _emit(type, payload) {
    if (this.onEvent) {
      this.onEvent(type, payload);
    }
  }

  /**
   * Advances the entire ecosystem by `dt` seconds (typically 1/60s).
   */
  step(dt = 1 / 60) {
    this.time += dt;
    this.tickCount++;

    // Seasonal bloom oscillator (if active)
    let seasonalFoodMult = 1.0;
    if (this.params.seasonal) {
      this.seasonPhase = (this.time * 0.085) % TAU;
      // Alternates between rich bloom (1.85x) and harsh famine (0.22x)
      seasonalFoodMult = 0.22 + 1.63 * (0.5 + 0.5 * Math.sin(this.seasonPhase));
    }

    // 1. Update mutagen zones & visual effects
    for (let i = this.mutagens.length - 1; i >= 0; i--) {
      const m = this.mutagens[i];
      m.ttl -= dt;
      m.phase += dt * 2.2;
      if (m.ttl <= 0) this.mutagens.splice(i, 1);
    }
    for (let i = this.effects.length - 1; i >= 0; i--) {
      this.effects[i].age += dt;
      if (this.effects[i].age >= this.effects[i].duration) {
        this.effects.splice(i, 1);
      }
    }

    // 2. Spawn natural plankton blooms
    this._foodSpawnAccumulator += this.params.foodRate * seasonalFoodMult * dt * 6;
    if (this._foodSpawnAccumulator >= 1 && this.foods.length < this.params.maxFood) {
      const toSpawn = Math.min(4, Math.floor(this._foodSpawnAccumulator));
      this._foodSpawnAccumulator -= toSpawn;
      // 35% chance to cluster near existing food (algal blooms), 65% fresh patch
      if (this.foods.length > 0 && Math.random() < 0.35) {
        const anchor = this.foods[Math.floor(Math.random() * this.foods.length)];
        this.scatterFood(anchor.x, anchor.y, toSpawn, 70, 'plankton');
      } else {
        this.scatterFood(
          randRange(65, this.width - 65),
          randRange(65, this.height - 65),
          toSpawn,
          65,
          'plankton'
        );
      }
    }

    // 3. Advect food motes in water currents & rebuild spatial hashes
    this.foodGrid.clear();
    for (let i = this.foods.length - 1; i >= 0; i--) {
      const f = this.foods[i];
      f.age += dt;
      f.phase += dt * 1.8;
      // Detritus slowly decays if uneaten
      if (f.kind === 'detritus' && f.age > 55) {
        this.foods.splice(i, 1);
        continue;
      }
      const flow = this.sampleFlow(f.x, f.y);
      f.vx = f.vx * 0.94 + flow.vx * 0.08 + Math.cos(f.phase) * 0.22;
      f.vy = f.vy * 0.94 + flow.vy * 0.08 + Math.sin(f.phase * 1.1) * 0.22;
      f.x += f.vx * dt;
      f.y += f.vy * dt;

      // Soft wall bounce for food
      if (f.x < 24) { f.x = 24; f.vx = Math.abs(f.vx); }
      else if (f.x > this.width - 24) { f.x = this.width - 24; f.vx = -Math.abs(f.vx); }
      if (f.y < 24) { f.y = 24; f.vy = Math.abs(f.vy); }
      else if (f.y > this.height - 24) { f.y = this.height - 24; f.vy = -Math.abs(f.vy); }

      // Push food out of reefs
      for (let r = 0; r < this.reefs.length; r++) {
        const reef = this.reefs[r];
        const dx = f.x - reef.x;
        const dy = f.y - reef.y;
        const minD = reef.radius + f.radius + 4;
        const distSq = dx * dx + dy * dy;
        if (distSq < minD * minD && distSq > 0.001) {
          const dist = Math.sqrt(distSq);
          f.x = reef.x + (dx / dist) * minD;
          f.y = reef.y + (dy / dist) * minD;
        }
      }

      this.foodGrid.insert(f);
    }

    this.creatureGrid.clear();
    for (let i = 0; i < this.creatures.length; i++) {
      this.creatureGrid.insert(this.creatures[i]);
    }

    // 4. Sense, think (neural forward pass), move, eat, hunt, reproduce
    const newborns = [];
    const eatenFoodIds = new Set();
    const senseInputs = new Float32Array(10);

    for (let i = 0; i < this.creatures.length; i++) {
      const c = this.creatures[i];
      if (c.isDead) continue;

      c.age += dt;
      c.reproCooldown = Math.max(0, c.reproCooldown - dt);
      c.eatFlash = Math.max(0, c.eatFlash - dt * 2.8);
      c.hurtFlash = Math.max(0, c.hurtFlash - dt * 3.0);
      c.birthFlash = Math.max(0, c.birthFlash - dt * 1.4);

      this._senseAndAct(c, senseInputs, dt, eatenFoodIds, newborns);
    }

    // Remove eaten food
    if (eatenFoodIds.size > 0) {
      this.foods = this.foods.filter((f) => !eatenFoodIds.has(f.id));
    }

    // Handle deaths (drop organic detritus for ecological nutrient cycling)
    for (let i = this.creatures.length - 1; i >= 0; i--) {
      const c = this.creatures[i];
      if (c.isDead) {
        this.totalDeaths++;
        if (c.deathCause !== 'predation') {
          const crumbs = Math.max(2, Math.round(c.radius * 0.45));
          this.scatterFood(c.x, c.y, crumbs, c.radius * 2.2, 'detritus');
        }
        this.creatures.splice(i, 1);
      }
    }

    // Add newborns
    for (let i = 0; i < newborns.length; i++) {
      const child = newborns[i];
      this.creatures.push(child);
      this.creatureIndex.set(child.id, child);
      this.totalBirths++;
      if (child.generation > this.maxGeneration) {
        this.maxGeneration = child.generation;
      }
    }

    // 5. Primordial biogenesis safeguard: prevent total barren extinction
    this._maintainEcosystemFloor();

    // 6. Periodic telemetry snapshot (every 1.0 sim second)
    this._historyAccumulator += dt;
    if (this._historyAccumulator >= 1.0) {
      this._historyAccumulator -= 1.0;
      this._recordTelemetry();
    }
  }

  _senseAndAct(c, inputs, dt, eatenFoodIds, newborns) {
    const g = c.genome;
    const vRange = g.visionRange;
    const halfFov = g.visionFov * 0.5;

    // --- 1) Food perception ---
    let bestFood = null;
    let bestFoodDistSq = vRange * vRange;
    let bestFoodRelAng = 0;

    if (g.diet < 0.88) {
      this.foodGrid.query(c.x, c.y, vRange, (food, distSq, dx, dy) => {
        if (eatenFoodIds.has(food.id)) return;
        const absAng = Math.atan2(dy, dx);
        const relAng = wrapAngle(absAng - c.angle);
        if (Math.abs(relAng) <= halfFov && distSq < bestFoodDistSq) {
          bestFoodDistSq = distSq;
          bestFood = food;
          bestFoodRelAng = relAng;
        }
      });
    }

    // --- 2) Creature perception (predators & prey) ---
    let bestThreat = null;
    let bestThreatDistSq = vRange * vRange;
    let bestThreatRelAng = 0;

    let bestPrey = null;
    let bestPreyDistSq = vRange * vRange;
    let bestPreyRelAng = 0;

    this.creatureGrid.query(c.x, c.y, vRange, (other, distSq, dx, dy) => {
      if (other.id === c.id || other.isDead) return;
      const absAng = Math.atan2(dy, dx);
      const relAng = wrapAngle(absAng - c.angle);
      if (Math.abs(relAng) > halfFov) return;

      // Threat: larger or carnivorous organism that could hunt me
      const isThreat =
        other.genome.diet > 0.42 &&
        other.speciesId !== c.speciesId &&
        other.radius >= c.radius * 0.78;
      if (isThreat && distSq < bestThreatDistSq) {
        bestThreatDistSq = distSq;
        bestThreat = other;
        bestThreatRelAng = relAng;
      }

      // Prey: smaller or softer organism of another species (or cannibal if desperate)
      const isPrey =
        g.diet > 0.36 &&
        other.speciesId !== c.speciesId &&
        other.radius <= c.radius * 1.12;
      if (isPrey && distSq < bestPreyDistSq) {
        bestPreyDistSq = distSq;
        bestPrey = other;
        bestPreyRelAng = relAng;
      }
    });

    // --- 3) Left & Right obstacle/reef/wall feeler rays ---
    const feelerDist = Math.min(115, vRange * 0.65);
    const reefLeft = this._castObstacleFeeler(c.x, c.y, c.angle - 0.52, feelerDist);
    const reefRight = this._castObstacleFeeler(c.x, c.y, c.angle + 0.52, feelerDist);

    // Save sensory snapshot for live microscope visualization
    c.lastSense.foodTarget = bestFood ? { x: bestFood.x, y: bestFood.y } : null;
    c.lastSense.threatTarget = bestThreat ? { x: bestThreat.x, y: bestThreat.y } : null;
    c.lastSense.preyTarget = bestPrey ? { x: bestPrey.x, y: bestPrey.y } : null;
    c.lastSense.reefLeft = reefLeft;
    c.lastSense.reefRight = reefRight;

    // Populate 10 neural inputs
    inputs[0] = bestFood ? clamp(bestFoodRelAng / halfFov, -1, 1) : 0;
    inputs[1] = bestFood ? clamp(1 - Math.sqrt(bestFoodDistSq) / vRange, 0, 1) : 0;
    inputs[2] = bestThreat ? clamp(bestThreatRelAng / halfFov, -1, 1) : 0;
    inputs[3] = bestThreat ? clamp(1 - Math.sqrt(bestThreatDistSq) / vRange, 0, 1) : 0;
    inputs[4] = bestPrey ? clamp(bestPreyRelAng / halfFov, -1, 1) : 0;
    inputs[5] = bestPrey ? clamp(1 - Math.sqrt(bestPreyDistSq) / vRange, 0, 1) : 0;
    inputs[6] = reefLeft;
    inputs[7] = reefRight;
    inputs[8] = clamp(c.energy / c.maxEnergy, 0, 1);
    c.phase += dt * (2.6 + g.speed * 1.4);
    inputs[9] = Math.sin(c.phase);

    // Neural forward pass
    const out = c.brain.forward(inputs);
    const thrust = out[0]; // 0..1
    const turn = out[1]; // -1..1
    const dash = out[2] > 0.58 && c.energy > c.maxEnergy * 0.22 ? (out[2] - 0.58) / 0.42 : 0;
    const signal = out[3];

    c.dashAmount = dash;
    c.signalAmount = signal;

    // Hydrodynamics & movement
    const armorDrag = 1 - g.armor * 0.22;
    const sizeTurnPenalty = 8.5 / g.size;
    const turnSpeed = 3.55 * g.agility * sizeTurnPenalty * armorDrag;
    c.angle = wrapAngle(c.angle + turn * turnSpeed * dt);

    const baseAccel = (118 + thrust * 168) * g.speed * armorDrag * (1 + dash * 0.92);
    const flow = this.sampleFlow(c.x, c.y);

    c.vx += (Math.cos(c.angle) * baseAccel + flow.vx * 1.35) * dt;
    c.vy += (Math.sin(c.angle) * baseAccel + flow.vy * 1.35) * dt;

    // Fluid drag
    const drag = Math.pow(0.14, dt);
    c.vx *= drag;
    c.vy *= drag;

    c.x += c.vx * dt;
    c.y += c.vy * dt;

    // Soft cushioned boundary walls
    const pad = c.radius + 14;
    if (c.x < pad) {
      c.x = pad;
      c.vx = Math.abs(c.vx) * 0.65;
      c.angle = wrapAngle(Math.atan2(c.vy, Math.abs(c.vx) + 10));
    } else if (c.x > this.width - pad) {
      c.x = this.width - pad;
      c.vx = -Math.abs(c.vx) * 0.65;
      c.angle = wrapAngle(Math.atan2(c.vy, -Math.abs(c.vx) - 10));
    }
    if (c.y < pad) {
      c.y = pad;
      c.vy = Math.abs(c.vy) * 0.65;
      c.angle = wrapAngle(Math.atan2(Math.abs(c.vy) + 10, c.vx));
    } else if (c.y > this.height - pad) {
      c.y = this.height - pad;
      c.vy = -Math.abs(c.vy) * 0.65;
      c.angle = wrapAngle(Math.atan2(-Math.abs(c.vy) - 10, c.vx));
    }

    // Reef collisions
    for (let r = 0; r < this.reefs.length; r++) {
      const reef = this.reefs[r];
      const dx = c.x - reef.x;
      const dy = c.y - reef.y;
      const minD = reef.radius + c.radius;
      const distSq = dx * dx + dy * dy;
      if (distSq < minD * minD && distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const ny = dy / dist;
        c.x = reef.x + nx * minD;
        c.y = reef.y + ny * minD;
        const dot = c.vx * nx + c.vy * ny;
        if (dot < 0) {
          c.vx -= 1.45 * dot * nx;
          c.vy -= 1.45 * dot * ny;
        }
      }
    }

    // Update undulating flagellum trail
    this._updateTail(c, thrust + dash * 0.8);

    // --- Eating plankton/detritus ---
    if (g.diet < 0.85) {
      const eatRadius = c.radius + 7;
      const herbEfficiency = clamp(1.18 - g.diet * 1.15, 0.12, 1.15);
      this.foodGrid.query(c.x, c.y, eatRadius, (food) => {
        if (eatenFoodIds.has(food.id)) return;
        const bonus = food.kind === 'detritus' && g.diet > 0.3 ? 1.15 : 1.0;
        c.energy = Math.min(c.maxEnergy, c.energy + food.energy * herbEfficiency * bonus);
        c.foodEaten++;
        c.eatFlash = 1.0;
        eatenFoodIds.add(food.id);
      });
    }

    // --- Predation / Combat ---
    if (g.diet > 0.36) {
      const biteRadius = c.radius + 10;
      this.creatureGrid.query(c.x, c.y, biteRadius, (prey, distSq) => {
        if (prey.id === c.id || prey.isDead) return;
        if (prey.speciesId === c.speciesId) return;
        const touchDist = c.radius + prey.radius * 0.9;
        if (distSq > touchDist * touchDist) return;

        // Check dominance (carnivory + size + dash momentum vs prey armor + size)
        const attackPower =
          (g.diet * 1.15 + 0.25) * (c.radius / Math.max(5, prey.radius)) * (1 + dash * 0.4);
        const defensePower = 0.72 + prey.genome.armor * 0.75;
        if (attackPower > defensePower * 0.82) {
          const damage = (26 + g.diet * 38) * (1 - prey.genome.armor * 0.55) * (1 + dash * 0.35);
          prey.energy -= damage;
          prey.hurtFlash = 1.0;

          // Predator absorbs energy proportional to carnivory
          const gain = Math.min(damage * (0.65 + g.diet * 0.55), c.maxEnergy - c.energy);
          c.energy = Math.min(c.maxEnergy, c.energy + gain);
          c.eatFlash = 1.0;

          if (prey.energy <= 0) {
            prey.isDead = true;
            prey.deathCause = 'predation';
            c.kills++;
            c.energy = Math.min(c.maxEnergy, c.energy + prey.maxEnergy * 0.28 * g.diet);
            this._pushEffect('predation', prey.x, prey.y, '#ff6b7a', prey.radius * 2.8);
            this._emit('predation', { predator: c, prey });
          }
        }
      });
    }

    // --- Metabolic energy burn ---
    const basalCost = (1.15 + (g.size / 10) * 1.15 + g.armor * 0.7 + (g.visionRange / 200) * 0.45) * g.metabolism;
    const moveCost = (thrust * 1.35 + dash * 4.4) * g.speed;
    const totalBurn = (basalCost + moveCost) * this.params.metabolismScale * dt;
    c.energy -= totalBurn;

    // --- Check death ---
    if (c.energy <= 0) {
      c.isDead = true;
      c.deathCause = 'starvation';
      return;
    }
    if (c.age >= c.maxAge) {
      c.isDead = true;
      c.deathCause = 'old_age';
      return;
    }

    // --- Mitosis Reproduction & Speciation ---
    const reproThreshold = c.maxEnergy * 0.84;
    if (
      c.energy >= reproThreshold &&
      c.age >= 9 &&
      c.reproCooldown <= 0 &&
      this.creatures.length + newborns.length < 185
    ) {
      const child = this._reproduce(c);
      newborns.push(child);
    }
  }

  _castObstacleFeeler(x, y, angle, maxDist) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    let maxProx = 0;

    // Wall proximity along feeler endpoint
    const ex = x + cos * maxDist;
    const ey = y + sin * maxDist;
    if (ex < 35) maxProx = Math.max(maxProx, clamp((35 - ex) / maxDist + 0.35, 0, 1));
    else if (ex > this.width - 35) maxProx = Math.max(maxProx, clamp((ex - (this.width - 35)) / maxDist + 0.35, 0, 1));
    if (ey < 35) maxProx = Math.max(maxProx, clamp((35 - ey) / maxDist + 0.35, 0, 1));
    else if (ey > this.height - 35) maxProx = Math.max(maxProx, clamp((ey - (this.height - 35)) / maxDist + 0.35, 0, 1));

    // Reef proximity along ray
    for (let i = 0; i < this.reefs.length; i++) {
      const reef = this.reefs[i];
      const rx = reef.x - x;
      const ry = reef.y - y;
      const proj = rx * cos + ry * sin;
      if (proj < 0 || proj > maxDist + reef.radius) continue;
      const perpSq = rx * rx + ry * ry - proj * proj;
      const hitR = reef.radius + 10;
      if (perpSq < hitR * hitR) {
        const hitDist = Math.max(0, proj - Math.sqrt(hitR * hitR - perpSq));
        const prox = clamp(1 - hitDist / maxDist, 0, 1);
        if (prox > maxProx) maxProx = prox;
      }
    }
    return maxProx;
  }

  _updateTail(c, swimIntensity) {
    const segLen = Math.max(3.4, c.radius * 0.52);
    let prevX = c.x - Math.cos(c.angle) * (c.radius * 0.65);
    let prevY = c.y - Math.sin(c.angle) * (c.radius * 0.65);

    for (let i = 0; i < c.tail.length; i++) {
      const seg = c.tail[i];
      const dx = seg.x - prevX;
      const dy = seg.y - prevY;
      const dist = Math.hypot(dx, dy) || 0.001;
      const sway = Math.sin(c.phase * 2.1 - i * 0.75) * (0.28 + swimIntensity * 0.42);
      const perpX = -dy / dist;
      const perpY = dx / dist;

      seg.x = prevX + (dx / dist) * segLen + perpX * sway;
      seg.y = prevY + (dy / dist) * segLen + perpY * sway;
      prevX = seg.x;
      prevY = seg.y;
    }
  }

  _reproduce(parent) {
    const mutMult = this._localMutationMultiplier(parent.x, parent.y);
    const { genome: childGenome, drift } = parent.genome.mutate(mutMult);
    const { brain: childBrain, delta: brainDelta } = parent.brain.mutate(
      clamp(0.14 * mutMult, 0.04, 0.55),
      clamp(0.26 * Math.sqrt(mutMult), 0.1, 0.65)
    );

    // Check speciation against clade founder genome
    let speciesId = parent.speciesId;
    let speciesName = parent.speciesName;
    const clade = this.speciesRegistry.get(speciesId);
    const founderDrift = clade ? Genome.distance(clade.founderGenome, childGenome) : 0;

    let speciated = false;
    if (founderDrift > 0.72 || drift > 0.42) {
      const nextSp = this._registerSpecies(childGenome, parent.speciesId);
      speciesId = nextSp.id;
      speciesName = nextSp.name;
      speciated = true;
    } else if (clade) {
      clade.totalBorn++;
    }

    // Split parent energy fairly
    const childEnergy = parent.energy * 0.44;
    parent.energy *= 0.52;
    parent.reproCooldown = 9.5;
    parent.offspringCount++;

    const splitAngle = parent.angle + Math.PI + randRange(-0.55, 0.55);
    const offset = parent.radius + childGenome.size + 4;

    const child = new Creature({
      x: clamp(parent.x + Math.cos(splitAngle) * offset, 35, this.width - 35),
      y: clamp(parent.y + Math.sin(splitAngle) * offset, 35, this.height - 35),
      angle: wrapAngle(parent.angle + randRange(-0.4, 0.4)),
      genome: childGenome,
      brain: childBrain,
      speciesId,
      speciesName,
      generation: parent.generation + 1,
      parentId: parent.id,
      energy: childEnergy,
      mutationDelta: brainDelta + drift,
    });

    parent.childrenIds.push(child.id);
    if (parent.childrenIds.length > 12) parent.childrenIds.shift();

    if (speciated) {
      this._pushEffect('speciation', child.x, child.y, `hsl(${childGenome.hue}, 92%, 68%)`, 48);
      this._emit('speciation', { child, parent });
    } else {
      this._pushEffect('mitosis', child.x, child.y, `hsl(${childGenome.hue}, 82%, 64%)`, child.radius * 2.4);
      this._emit('mitosis', { child, parent });
    }

    return child;
  }

  _maintainEcosystemFloor() {
    // Only kick in if herbivore/total counts are dangerously close to collapsing
    if (this.tickCount % 90 !== 0) return;
    let herbCount = 0;
    let predCount = 0;
    for (let i = 0; i < this.creatures.length; i++) {
      const cat = this.creatures[i].dietType;
      if (cat === 'herbivore') herbCount++;
      else if (cat === 'carnivore') predCount++;
    }
    if (herbCount < 8 && this.creatures.length < 30) {
      for (let i = 0; i < 4; i++) {
        this.spawnOrganism({ archetype: 'herbivore' });
      }
    }
    if (predCount === 0 && herbCount > 24 && Math.random() < 0.35) {
      this.spawnOrganism({ archetype: 'predator' });
    }
  }

  _recordTelemetry() {
    let herbivores = 0;
    let omnivores = 0;
    let carnivores = 0;
    let complexitySum = 0;
    let genSum = 0;

    for (let i = 0; i < this.creatures.length; i++) {
      const c = this.creatures[i];
      const cat = c.dietType;
      if (cat === 'herbivore') herbivores++;
      else if (cat === 'omnivore') omnivores++;
      else carnivores++;
      complexitySum += c.brain.getComplexity();
      genSum += c.generation;
    }

    const total = this.creatures.length;
    this.history.push({
      time: this.time,
      total,
      herbivores,
      omnivores,
      carnivores,
      food: this.foods.length,
      avgGen: total > 0 ? genSum / total : 0,
      avgComplexity: total > 0 ? complexitySum / total : 0,
    });
    if (this.history.length > 160) {
      this.history.shift();
    }
  }

  /**
   * Returns active clades sorted by living population descending.
   */
  getActiveSpecies(limit = 8) {
    const counts = new Map();
    for (let i = 0; i < this.creatures.length; i++) {
      const c = this.creatures[i];
      let entry = counts.get(c.speciesId);
      if (!entry) {
        const reg = this.speciesRegistry.get(c.speciesId);
        entry = {
          id: c.speciesId,
          name: c.speciesName,
          hue: reg?.hue ?? c.genome.hue,
          diet: c.genome.diet,
          count: 0,
          maxGen: c.generation,
          fittest: c,
        };
        counts.set(c.speciesId, entry);
      }
      entry.count++;
      if (c.generation > entry.maxGen) entry.maxGen = c.generation;
      if (c.energy + c.offspringCount * 40 > entry.fittest.energy + entry.fittest.offspringCount * 40) {
        entry.fittest = c;
      }
    }
    return Array.from(counts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, limit);
  }

  getCreatureById(id) {
    return this.creatureIndex.get(id) ?? null;
  }

  findCreatureAt(wx, wy, extraPadding = 12) {
    let best = null;
    let bestDist = Infinity;
    for (let i = 0; i < this.creatures.length; i++) {
      const c = this.creatures[i];
      const d = Math.hypot(c.x - wx, c.y - wy);
      if (d <= c.radius + extraPadding && d < bestDist) {
        best = c;
        bestDist = d;
      }
    }
    return best;
  }
}
