/**
 * Optional procedural Web Audio API hydrophone & bioluminescent chime synth.
 * Muted by default until the user activates audio, requiring zero external audio files.
 */
export class PondAudio {
  constructor() {
    this.enabled = false;
    this.ctx = null;
    this.master = null;
    this.droneGain = null;
    this._lastChimeAt = 0;

    // Luminous Lydian pentatonic frequencies (Hz)
    this.scale = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99];
  }

  toggle() {
    if (this.enabled) {
      this.disable();
    } else {
      this.enable();
    }
    return this.enabled;
  }

  enable() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.0001;
      this.master.connect(this.ctx.destination);

      // Gentle underwater warm sub-pad
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      this.droneGain = this.ctx.createGain();

      osc1.type = 'sine';
      osc1.frequency.value = 65.41; // C2
      osc2.type = 'triangle';
      osc2.frequency.value = 98.0; // G2

      filter.type = 'lowpass';
      filter.frequency.value = 210;

      this.droneGain.gain.value = 0.08;
      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(this.droneGain);
      this.droneGain.connect(this.master);

      osc1.start();
      osc2.start();
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }

    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(0.32, now, 0.25);
    this.enabled = true;
    this.playChime('select');
    return true;
  }

  disable() {
    this.enabled = false;
    if (this.ctx && this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(0.0001, now, 0.18);
    }
  }

  playChime(kind = 'mitosis') {
    if (!this.enabled || !this.ctx || !this.master) return;
    const nowMs = performance.now();
    // Rate-limit rapid events during 20x turbo speed
    if (kind !== 'select' && kind !== 'speciation' && nowMs - this._lastChimeAt < 160) {
      return;
    }
    this._lastChimeAt = nowMs;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    let freq = this.scale[Math.floor(Math.random() * this.scale.length)];
    let duration = 0.55;
    let peak = 0.09;

    if (kind === 'speciation') {
      // Shimmering two-note harmonic chord
      this._triggerTone(523.25, 1.1, 0.12, 'sine', now);
      this._triggerTone(783.99, 1.35, 0.09, 'triangle', now + 0.09);
      return;
    } else if (kind === 'predation') {
      freq = 146.83 + Math.random() * 35;
      duration = 0.28;
      peak = 0.065;
    } else if (kind === 'select') {
      freq = 587.33;
      duration = 0.32;
      peak = 0.08;
    } else if (kind === 'feed') {
      freq = this.scale[4 + Math.floor(Math.random() * 5)];
      duration = 0.35;
      peak = 0.055;
    }

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + duration + 0.04);
  }

  _triggerTone(freq, duration, peak, type, startTime) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peak, startTime + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.05);
  }
}
