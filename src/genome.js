import { clamp, randGaussian, randRange } from './utils.js';

/**
 * Physical and behavioral genome for a Genesis Pond organism.
 * Every trait has real physical trade-offs (speed vs metabolism, armor vs agility, size vs energy needs).
 */
export class Genome {
  constructor(traits = {}) {
    this.diet = clamp(traits.diet ?? 0.2, 0, 1); // 0 = herbivore, 0.5 = omnivore, 1 = carnivore
    this.size = clamp(traits.size ?? 8.5, 5.2, 16.5); // Body radius in logical units
    this.speed = clamp(traits.speed ?? 1.0, 0.55, 1.75); // Propulsion multiplier
    this.agility = clamp(traits.agility ?? 1.0, 0.55, 1.75); // Turn responsiveness
    this.visionRange = clamp(traits.visionRange ?? 145, 70, 260); // Sensor distance
    this.visionFov = clamp(traits.visionFov ?? 2.2, 1.1, 4.4); // Field of view (radians)
    this.armor = clamp(traits.armor ?? 0.22, 0, 1); // Damage reduction & spine length
    this.metabolism = clamp(traits.metabolism ?? 1.0, 0.65, 1.45); // Growth vs endurance trade-off
    this.tailSegments = Math.round(clamp(traits.tailSegments ?? 6, 3, 11));
    this.hue = ((traits.hue ?? Genome.hueForDiet(this.diet)) % 360 + 360) % 360;
    this.mutability = clamp(traits.mutability ?? 0.14, 0.04, 0.35);
  }

  static hueForDiet(diet) {
    // Herbivores: luminous cyan-emerald (145..195)
    // Omnivores: electric violet-gold (255..310 or 45..70)
    // Predators: coral-crimson-amber (345..28)
    if (diet < 0.35) {
      return randRange(148, 198);
    }
    if (diet < 0.65) {
      return Math.random() < 0.5 ? randRange(42, 68) : randRange(255, 295);
    }
    return (randRange(-16, 26) + 360) % 360;
  }

  static createArchetype(type = 'random') {
    if (type === 'herbivore') {
      const diet = randRange(0.03, 0.26);
      return new Genome({
        diet,
        size: randRange(6.8, 9.6),
        speed: randRange(0.88, 1.24),
        agility: randRange(0.95, 1.35),
        visionRange: randRange(125, 185),
        visionFov: randRange(2.1, 3.4),
        armor: randRange(0.12, 0.42),
        metabolism: randRange(0.85, 1.15),
        tailSegments: Math.round(randRange(4, 8)),
        hue: Genome.hueForDiet(diet),
      });
    }
    if (type === 'omnivore') {
      const diet = randRange(0.38, 0.62);
      return new Genome({
        diet,
        size: randRange(7.8, 11.2),
        speed: randRange(0.95, 1.3),
        agility: randRange(0.9, 1.25),
        visionRange: randRange(140, 200),
        visionFov: randRange(1.8, 3.0),
        armor: randRange(0.2, 0.55),
        metabolism: randRange(0.9, 1.2),
        tailSegments: Math.round(randRange(5, 9)),
        hue: Genome.hueForDiet(diet),
      });
    }
    if (type === 'predator') {
      const diet = randRange(0.74, 0.98);
      return new Genome({
        diet,
        size: randRange(9.8, 13.4),
        speed: randRange(1.1, 1.48),
        agility: randRange(0.88, 1.22),
        visionRange: randRange(165, 230),
        visionFov: randRange(1.4, 2.3),
        armor: randRange(0.3, 0.68),
        metabolism: randRange(0.95, 1.25),
        tailSegments: Math.round(randRange(6, 10)),
        hue: Genome.hueForDiet(diet),
      });
    }
    // Random balanced mix
    const roll = Math.random();
    if (roll < 0.62) return Genome.createArchetype('herbivore');
    if (roll < 0.84) return Genome.createArchetype('omnivore');
    return Genome.createArchetype('predator');
  }

  clone() {
    return new Genome(this);
  }

  /**
   * Mutates genome traits and returns `{ genome, drift }` for speciation checks.
   */
  mutate(rateMultiplier = 1.0) {
    const r = clamp(this.mutability * rateMultiplier, 0.03, 0.65);
    const nudge = (val, scale) =>
      Math.random() < r ? val + randGaussian() * scale * Math.sqrt(rateMultiplier) : val;

    const nextDiet = clamp(nudge(this.diet, 0.085), 0, 1);
    let nextHue = this.hue;
    if (Math.random() < r * 1.1) {
      nextHue = (this.hue + randGaussian() * 14 + 360) % 360;
    }
    // Gently pull hue slightly toward diet palette if diet shifts across trophic boundary
    if (Math.abs(nextDiet - this.diet) > 0.07) {
      const target = Genome.hueForDiet(nextDiet);
      const diff = ((target - nextHue + 540) % 360) - 180;
      nextHue = (nextHue + diff * 0.25 + 360) % 360;
    }

    const child = new Genome({
      diet: nextDiet,
      size: nudge(this.size, 0.75),
      speed: nudge(this.speed, 0.1),
      agility: nudge(this.agility, 0.1),
      visionRange: nudge(this.visionRange, 14),
      visionFov: nudge(this.visionFov, 0.22),
      armor: nudge(this.armor, 0.09),
      metabolism: nudge(this.metabolism, 0.08),
      tailSegments: Math.random() < r * 0.5 ? this.tailSegments + (Math.random() < 0.5 ? -1 : 1) : this.tailSegments,
      hue: nextHue,
      mutability: nudge(this.mutability, 0.025),
    });

    const drift = Genome.distance(this, child);
    return { genome: child, drift };
  }

  static distance(a, b) {
    return (
      Math.abs(a.diet - b.diet) * 2.2 +
      Math.abs(a.size - b.size) / 8 +
      Math.abs(a.speed - b.speed) * 0.8 +
      Math.abs(a.armor - b.armor) * 0.9 +
      Math.abs(a.visionRange - b.visionRange) / 140
    );
  }
}
