import { clamp, randGaussian, randRange } from './utils.js';

export const INPUT_LABELS = [
  'Food Bearing',
  'Food Near',
  'Threat Bearing',
  'Threat Near',
  'Prey Bearing',
  'Prey Near',
  'Reef Left',
  'Reef Right',
  'Energy',
  'Pacemaker',
];

export const OUTPUT_LABELS = ['Thrust', 'Turn', 'Dash', 'Signal'];

export const INPUT_COUNT = INPUT_LABELS.length; // 10
export const HIDDEN_COUNT = 8;
export const OUTPUT_COUNT = OUTPUT_LABELS.length; // 4

/**
 * Compact recurrent neural network (Elman-style hidden recurrence).
 * All weights are stored in flat Float32Arrays for blazing-fast evolution and live rendering.
 */
export class NeuralBrain {
  constructor(weights = null) {
    this.wIH = new Float32Array(INPUT_COUNT * HIDDEN_COUNT);
    this.wHH = new Float32Array(HIDDEN_COUNT * HIDDEN_COUNT); // Recurrent memory
    this.bH = new Float32Array(HIDDEN_COUNT);
    this.wHO = new Float32Array(HIDDEN_COUNT * OUTPUT_COUNT);
    this.bO = new Float32Array(OUTPUT_COUNT);

    // Live activations for inspection & recurrent state
    this.inputs = new Float32Array(INPUT_COUNT);
    this.hidden = new Float32Array(HIDDEN_COUNT);
    this.prevHidden = new Float32Array(HIDDEN_COUNT);
    this.outputs = new Float32Array(OUTPUT_COUNT);

    if (weights) {
      this.wIH.set(weights.wIH);
      this.wHH.set(weights.wHH);
      this.bH.set(weights.bH);
      this.wHO.set(weights.wHO);
      this.bO.set(weights.bO);
    } else {
      this._initRandom();
    }
  }

  _initRandom() {
    for (let i = 0; i < this.wIH.length; i++) this.wIH[i] = randGaussian() * 0.65;
    for (let i = 0; i < this.wHH.length; i++) this.wHH[i] = randGaussian() * 0.22;
    for (let i = 0; i < this.bH.length; i++) this.bH[i] = randGaussian() * 0.2;
    for (let i = 0; i < this.wHO.length; i++) this.wHO[i] = randGaussian() * 0.7;
    for (let i = 0; i < this.bO.length; i++) this.bO[i] = randGaussian() * 0.15;
  }

  /**
   * Seeds mild instinctual priors for primordial ancestors so the ecosystem starts
   * immediately active while still leaving huge room for evolution to refine or invert behaviors.
   */
  static createInstinctSeed(diet = 0.2) {
    const brain = new NeuralBrain();
    // Dampen initial random noise slightly so instincts are coherent but diverse
    for (let i = 0; i < brain.wIH.length; i++) brain.wIH[i] *= 0.45;
    for (let i = 0; i < brain.wHH.length; i++) brain.wHH[i] *= 0.35;
    for (let i = 0; i < brain.wHO.length; i++) brain.wHO[i] *= 0.45;

    const setIH = (inp, hid, val) => {
      brain.wIH[hid * INPUT_COUNT + inp] = val + randRange(-0.22, 0.22);
    };
    const setHO = (hid, out, val) => {
      brain.wHO[out * HIDDEN_COUNT + hid] = val + randRange(-0.22, 0.22);
    };

    const isPredator = diet > 0.58;

    // Hidden 0: Steering toward food or prey
    if (isPredator) {
      setIH(4, 0, 1.45); // Prey Bearing -> H0
      setIH(5, 1, 1.15); // Prey Near -> H1 (chase burst)
    } else {
      setIH(0, 0, 1.45); // Food Bearing -> H0
      setIH(1, 1, 0.9); // Food Near -> H1
    }

    // Hidden 2: Threat evasion
    setIH(2, 2, -1.55); // Steer away from threat
    setIH(3, 3, 1.35); // Threat Near -> Dash!

    // Hidden 4: Reef avoidance
    setIH(6, 4, 1.25); // Reef Left -> steer right
    setIH(7, 4, -1.25); // Reef Right -> steer left

    // Hidden 5: Cruise drive + pacemaker undulation
    setIH(9, 5, 0.65);
    setIH(8, 5, -0.4); // Hungrier -> swim harder
    brain.bH[5] = 0.55;

    // Recurrent self-persistence on pursuit/flee neurons
    brain.wHH[0 * HIDDEN_COUNT + 0] = 0.32;
    brain.wHH[2 * HIDDEN_COUNT + 2] = 0.38;

    // Wire hidden to motor outputs: 0=Thrust, 1=Turn, 2=Dash, 3=Signal
    setHO(5, 0, 1.1); // Cruise thrust
    setHO(1, 0, isPredator ? 0.95 : 0.45); // Thrust toward target
    setHO(0, 1, 1.4); // Turn toward food/prey
    setHO(2, 1, 1.45); // Turn away from threat
    setHO(4, 1, 1.35); // Turn away from reef
    setHO(3, 2, 1.35); // Dash from threat
    if (isPredator) {
      setHO(1, 2, 1.1); // Predators dash when prey is near
    }
    setHO(1, 3, 0.9); // Bioluminescent signal when engaging target

    brain.bO[0] = 0.45; // Baseline forward swimming
    brain.bO[2] = -0.75; // Conserve dash energy unless triggered
    return brain;
  }

  /**
   * Forward pass with recurrent hidden state.
   * Writes activations into `this.inputs`, `this.hidden`, and `this.outputs`.
   */
  forward(inputArray) {
    for (let i = 0; i < INPUT_COUNT; i++) {
      this.inputs[i] = inputArray[i];
    }

    // Copy previous hidden state
    this.prevHidden.set(this.hidden);

    // Hidden layer: tanh(W_ih * x + W_hh * h_prev + b_h)
    for (let h = 0; h < HIDDEN_COUNT; h++) {
      let sum = this.bH[h];
      const ihOffset = h * INPUT_COUNT;
      for (let i = 0; i < INPUT_COUNT; i++) {
        sum += this.wIH[ihOffset + i] * this.inputs[i];
      }
      const hhOffset = h * HIDDEN_COUNT;
      for (let p = 0; p < HIDDEN_COUNT; p++) {
        sum += this.wHH[hhOffset + p] * this.prevHidden[p];
      }
      this.hidden[h] = Math.tanh(sum);
    }

    // Output layer
    for (let o = 0; o < OUTPUT_COUNT; o++) {
      let sum = this.bO[o];
      const hoOffset = o * HIDDEN_COUNT;
      for (let h = 0; h < HIDDEN_COUNT; h++) {
        sum += this.wHO[hoOffset + h] * this.hidden[h];
      }
      if (o === 1) {
        // Turn: -1 .. 1
        this.outputs[o] = Math.tanh(sum);
      } else {
        // Thrust, Dash, Signal: 0 .. 1 via sigmoid
        this.outputs[o] = 1 / (1 + Math.exp(-sum));
      }
    }

    return this.outputs;
  }

  clone() {
    return new NeuralBrain({
      wIH: this.wIH,
      wHH: this.wHH,
      bH: this.bH,
      wHO: this.wHO,
      bO: this.bO,
    });
  }

  /**
   * Produces a mutated copy of this neural network.
   * Returns `{ brain, delta }` where `delta` measures average synaptic shift.
   */
  mutate(rate = 0.14, strength = 0.28) {
    const child = this.clone();
    let totalChange = 0;
    let count = 0;

    const mutateArr = (arr, maxMag) => {
      for (let i = 0; i < arr.length; i++) {
        if (Math.random() < rate) {
          const prev = arr[i];
          if (Math.random() < 0.06) {
            // Rare structural jump / sign flip
            arr[i] = clamp(randGaussian() * 1.1, -maxMag, maxMag);
          } else {
            arr[i] = clamp(prev + randGaussian() * strength, -maxMag, maxMag);
          }
          totalChange += Math.abs(arr[i] - prev);
          count++;
        }
      }
    };

    mutateArr(child.wIH, 3.2);
    mutateArr(child.wHH, 1.5);
    mutateArr(child.bH, 2.2);
    mutateArr(child.wHO, 3.2);
    mutateArr(child.bO, 2.2);

    return {
      brain: child,
      delta: count > 0 ? totalChange / count : 0,
    };
  }

  /**
   * Computes mean absolute synaptic weight magnitude (proxy for neural excitability/complexity).
   */
  getComplexity() {
    let sum = 0;
    let n = this.wIH.length + this.wHH.length + this.wHO.length;
    for (let i = 0; i < this.wIH.length; i++) sum += Math.abs(this.wIH[i]);
    for (let i = 0; i < this.wHH.length; i++) sum += Math.abs(this.wHH[i]);
    for (let i = 0; i < this.wHO.length; i++) sum += Math.abs(this.wHO[i]);
    return sum / n;
  }

  /**
   * L1 genetic distance between two brains (normalized).
   */
  static distance(a, b) {
    let diff = 0;
    const n = a.wIH.length + a.wHO.length;
    for (let i = 0; i < a.wIH.length; i++) diff += Math.abs(a.wIH[i] - b.wIH[i]);
    for (let i = 0; i < a.wHO.length; i++) diff += Math.abs(a.wHO[i] - b.wHO[i]);
    return diff / n;
  }
}
