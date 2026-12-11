import assert from 'node:assert/strict';
import test from 'node:test';

import { INPUT_COUNT, NeuralBrain, OUTPUT_COUNT } from '../src/brain.js';
import { Genome } from '../src/genome.js';
import { SpatialHash } from '../src/utils.js';
import { BIOMES, PondWorld } from '../src/world.js';

test('NeuralBrain forward pass produces bounded outputs and uses recurrent memory', () => {
  const brain = NeuralBrain.createInstinctSeed(0.15);
  const input = new Float32Array(INPUT_COUNT);
  input[0] = 0.8; // Food to right
  input[1] = 0.9; // Food near
  input[8] = 0.5; // Half energy

  const out1 = Float32Array.from(brain.forward(input));
  assert.equal(out1.length, OUTPUT_COUNT);
  assert.ok(out1[0] >= 0 && out1[0] <= 1, 'Thrust must be in [0, 1]');
  assert.ok(out1[1] >= -1 && out1[1] <= 1, 'Turn must be in [-1, 1]');
  assert.ok(out1[2] >= 0 && out1[2] <= 1, 'Dash must be in [0, 1]');
  assert.ok(out1[3] >= 0 && out1[3] <= 1, 'Signal must be in [0, 1]');

  // Second pass with zero inputs should differ slightly due to recurrent hidden state
  const zeroInput = new Float32Array(INPUT_COUNT);
  brain.forward(zeroInput);
  const nonZeroHidden = brain.hidden.some((v) => Math.abs(v) > 1e-4);
  assert.ok(nonZeroHidden, 'Recurrent hidden state should carry activation');
});

test('NeuralBrain clone and mutation preserve integrity and produce measurable drift', () => {
  const parent = NeuralBrain.createInstinctSeed(0.8);
  const exactCopy = parent.clone();
  assert.equal(NeuralBrain.distance(parent, exactCopy), 0);

  const { brain: child, delta } = parent.mutate(0.5, 0.35);
  assert.ok(delta > 0, 'Mutation should report positive synaptic delta');
  assert.ok(NeuralBrain.distance(parent, child) > 0, 'Mutated brain should differ from parent');
});

test('Genome archetypes and mutations stay within physiological bounds', () => {
  const herb = Genome.createArchetype('herbivore');
  const pred = Genome.createArchetype('predator');
  assert.ok(herb.diet < 0.35, 'Herbivore archetype should have low carnivory');
  assert.ok(pred.diet > 0.65, 'Predator archetype should have high carnivory');

  let g = herb;
  for (let i = 0; i < 40; i++) {
    g = g.mutate(2.5).genome;
  }
  assert.ok(g.size >= 5.2 && g.size <= 16.5);
  assert.ok(g.diet >= 0 && g.diet <= 1);
  assert.ok(g.visionRange >= 70 && g.visionRange <= 260);
});

test('SpatialHash returns exact items within radius', () => {
  const grid = new SpatialHash(50);
  const items = [
    { id: 1, x: 100, y: 100 },
    { id: 2, x: 120, y: 115 },
    { id: 3, x: 260, y: 260 },
  ];
  for (const item of items) grid.insert(item);

  const found = [];
  grid.query(105, 105, 30, (item) => found.push(item.id));
  assert.deepEqual(found.sort(), [1, 2]);
});

test('PondWorld evolves stably across all biomes with mitosis and no NaNs', () => {
  for (const biomeId of Object.keys(BIOMES)) {
    const world = new PondWorld();
    world.reset(biomeId);
    assert.ok(world.creatures.length > 30, `Biome ${biomeId} should seed founder organisms`);
    assert.ok(world.foods.length > 50, `Biome ${biomeId} should seed initial plankton`);

    // Exercise interactive tools
    world.paintCurrent(500, 500, 40, -15, 120);
    world.addReef(700, 600, 35);
    world.addMutagen(900, 500, 110);
    world.scatterFood(550, 550, 12, 50);

    // Run 600 ticks (10 simulated seconds) per biome
    for (let i = 0; i < 600; i++) {
      world.step(1 / 60);
    }

    assert.ok(world.creatures.length > 0, `Biome ${biomeId} should maintain living organisms`);
    for (const c of world.creatures) {
      assert.ok(Number.isFinite(c.x) && Number.isFinite(c.y), 'Creature position must be finite');
      assert.ok(Number.isFinite(c.energy), 'Creature energy must be finite');
      assert.ok(c.x >= 0 && c.x <= world.width, 'Creature x must stay inside pond');
      assert.ok(c.y >= 0 && c.y <= world.height, 'Creature y must stay inside pond');
    }
  }
});

test('PondWorld achieves natural reproduction over 35 simulated seconds', () => {
  const world = new PondWorld();
  world.reset('tidepool');
  // Boost plankton gently and simulate 35 seconds (2100 ticks)
  world.params.foodRate = 4.2;
  for (let i = 0; i < 2100; i++) {
    world.step(1 / 60);
  }
  assert.ok(world.totalBirths > 0, 'Organisms should forage and divide via mitosis');
  assert.ok(world.maxGeneration >= 2, 'Population should advance to generation 2+');
  assert.ok(world.history.length >= 30, 'Telemetry history should record per-second snapshots');
});
