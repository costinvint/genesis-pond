import {
  HIDDEN_COUNT,
  INPUT_COUNT,
  INPUT_LABELS,
  OUTPUT_COUNT,
  OUTPUT_LABELS,
} from './brain.js';
import { TAU, clamp } from './utils.js';

/**
 * Live Canvas2D visualizer for an organism's recurrent neural network.
 * Renders real-time neuron activations and synaptic weight strength/polarity.
 */
export class BrainVisualizer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
  }

  render(creature) {
    const canvas = this.canvas;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(240, rect.width || 300);
    const height = Math.max(195, rect.height || 235);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (
      canvas.width !== Math.round(width * this.dpr) ||
      canvas.height !== Math.round(height * this.dpr)
    ) {
      canvas.width = Math.round(width * this.dpr);
      canvas.height = Math.round(height * this.dpr);
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, width, height);

    if (!creature) {
      ctx.restore();
      return;
    }

    const brain = creature.brain;

    const xIn = 84;
    const xHid = width * 0.56;
    const xOut = width - 64;
    const padY = 14;
    const availH = height - padY * 2;

    const inPos = [];
    for (let i = 0; i < INPUT_COUNT; i++) {
      inPos.push({
        x: xIn,
        y: padY + (availH * i) / (INPUT_COUNT - 1),
      });
    }

    const hidPos = [];
    for (let h = 0; h < HIDDEN_COUNT; h++) {
      hidPos.push({
        x: xHid,
        y: padY + 10 + ((availH - 20) * h) / (HIDDEN_COUNT - 1),
      });
    }

    const outPos = [];
    for (let o = 0; o < OUTPUT_COUNT; o++) {
      outPos.push({
        x: xOut,
        y: padY + 30 + ((availH - 60) * o) / (OUTPUT_COUNT - 1),
      });
    }

    // 1. Synapses: Input -> Hidden
    for (let h = 0; h < HIDDEN_COUNT; h++) {
      const hp = hidPos[h];
      const offset = h * INPUT_COUNT;
      for (let i = 0; i < INPUT_COUNT; i++) {
        const w = brain.wIH[offset + i];
        if (Math.abs(w) < 0.24) continue; // Keep diagram legible
        const signal = Math.abs(brain.inputs[i] * w);
        const alpha = clamp(0.08 + Math.abs(w) * 0.15 + signal * 0.42, 0.06, 0.85);
        ctx.strokeStyle =
          w >= 0
            ? `rgba(45, 212, 191, ${alpha.toFixed(3)})`
            : `rgba(251, 113, 133, ${alpha.toFixed(3)})`;
        ctx.lineWidth = clamp(Math.abs(w) * 0.85 + signal * 0.6, 0.55, 2.4);

        const ip = inPos[i];
        const midX = (ip.x + hp.x) * 0.5;
        ctx.beginPath();
        ctx.moveTo(ip.x, ip.y);
        ctx.bezierCurveTo(midX, ip.y, midX, hp.y, hp.x, hp.y);
        ctx.stroke();
      }
    }

    // 2. Synapses: Hidden -> Output
    for (let o = 0; o < OUTPUT_COUNT; o++) {
      const op = outPos[o];
      const offset = o * HIDDEN_COUNT;
      for (let h = 0; h < HIDDEN_COUNT; h++) {
        const w = brain.wHO[offset + h];
        if (Math.abs(w) < 0.2) continue;
        const signal = Math.abs(brain.hidden[h] * w);
        const alpha = clamp(0.1 + Math.abs(w) * 0.16 + signal * 0.48, 0.08, 0.9);
        ctx.strokeStyle =
          w >= 0
            ? `rgba(56, 189, 248, ${alpha.toFixed(3)})`
            : `rgba(251, 146, 60, ${alpha.toFixed(3)})`;
        ctx.lineWidth = clamp(Math.abs(w) * 0.9 + signal * 0.7, 0.6, 2.6);

        const hp = hidPos[h];
        const midX = (hp.x + op.x) * 0.5;
        ctx.beginPath();
        ctx.moveTo(hp.x, hp.y);
        ctx.bezierCurveTo(midX, hp.y, midX, op.y, op.x, op.y);
        ctx.stroke();
      }
    }

    // 3. Recurrent self-memory arcs on hidden interneurons
    for (let h = 0; h < HIDDEN_COUNT; h++) {
      const selfW = brain.wHH[h * HIDDEN_COUNT + h];
      if (Math.abs(selfW) < 0.15) continue;
      const hp = hidPos[h];
      ctx.strokeStyle =
        selfW >= 0 ? 'rgba(167, 139, 250, 0.55)' : 'rgba(244, 114, 182, 0.5)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(hp.x, hp.y - 8, 5.5, Math.PI * 0.75, Math.PI * 2.25);
      ctx.stroke();
    }

    // Helper for drawing glowing neuron circles
    const drawNode = (x, y, val, radius, signed = true) => {
      const mag = clamp(Math.abs(val), 0, 1);
      const positive = signed ? val >= 0 : true;
      const glowColor = positive ? '56, 232, 214' : '251, 113, 133';

      if (mag > 0.15) {
        ctx.fillStyle = `rgba(${glowColor}, ${(mag * 0.35).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, radius + 4.5, 0, TAU);
        ctx.fill();
      }

      ctx.fillStyle = '#071520';
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, TAU);
      ctx.fill();

      ctx.fillStyle = `rgba(${glowColor}, ${(0.22 + mag * 0.78).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x, y, radius * (0.42 + mag * 0.58), 0, TAU);
      ctx.fill();

      ctx.strokeStyle = `rgba(${glowColor}, 0.78)`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, TAU);
      ctx.stroke();
    };

    ctx.font = '500 9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textBaseline = 'middle';

    // 4. Input nodes + left labels
    ctx.textAlign = 'right';
    for (let i = 0; i < INPUT_COUNT; i++) {
      const p = inPos[i];
      const val = brain.inputs[i];
      drawNode(p.x, p.y, val, 4.4, true);
      ctx.fillStyle = Math.abs(val) > 0.25 ? '#e0f2fe' : '#7ea3b5';
      ctx.fillText(INPUT_LABELS[i], p.x - 8, p.y + 0.5);
    }

    // 5. Hidden nodes
    for (let h = 0; h < HIDDEN_COUNT; h++) {
      const p = hidPos[h];
      drawNode(p.x, p.y, brain.hidden[h], 5.2, true);
    }

    // 6. Output nodes + right labels + numeric bars
    ctx.textAlign = 'left';
    for (let o = 0; o < OUTPUT_COUNT; o++) {
      const p = outPos[o];
      const val = brain.outputs[o];
      const signed = o === 1;
      drawNode(p.x, p.y, val, 5.8, signed);
      ctx.fillStyle = '#e0f2fe';
      ctx.fillText(OUTPUT_LABELS[o], p.x + 10, p.y + 0.5);
    }

    ctx.restore();
  }
}

/**
 * Multi-series population & biomass sparkline chart for Ecosystem Observatory mode.
 */
export class TelemetryChart {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
  }

  render(history) {
    const canvas = this.canvas;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(220, rect.width || 290);
    const height = Math.max(105, rect.height || 120);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (
      canvas.width !== Math.round(width * this.dpr) ||
      canvas.height !== Math.round(height * this.dpr)
    ) {
      canvas.width = Math.round(width * this.dpr);
      canvas.height = Math.round(height * this.dpr);
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, width, height);

    const padL = 6;
    const padR = 6;
    const padT = 10;
    const padB = 14;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    // Subtle horizontal grid lines
    ctx.strokeStyle = 'rgba(148, 210, 225, 0.1)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const y = padT + (plotH * i) / 3;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
    }

    if (!history || history.length < 2) {
      ctx.fillStyle = 'rgba(148, 210, 225, 0.5)';
      ctx.font = '500 10px ui-monospace, monospace';
      ctx.fillText('Collecting ecosystem telemetry…', padL + 6, height * 0.5);
      ctx.restore();
      return;
    }

    let maxPop = 30;
    for (let i = 0; i < history.length; i++) {
      const h = history[i];
      if (h.herbivores > maxPop) maxPop = h.herbivores;
      if (h.omnivores > maxPop) maxPop = h.omnivores;
      if (h.carnivores > maxPop) maxPop = h.carnivores;
      const foodScaled = h.food * 0.15;
      if (foodScaled > maxPop) maxPop = foodScaled;
    }
    maxPop = Math.ceil(maxPop * 1.15);

    const drawSeries = (getter, stroke, fill) => {
      ctx.beginPath();
      for (let i = 0; i < history.length; i++) {
        const x = padL + (plotW * i) / (history.length - 1);
        const y = padT + plotH - clamp(getter(history[i]) / maxPop, 0, 1) * plotH;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.7;
      ctx.stroke();

      if (fill) {
        ctx.lineTo(padL + plotW, padT + plotH);
        ctx.lineTo(padL, padT + plotH);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      }
    };

    // Food biomass (scaled down softly in background)
    drawSeries((h) => h.food * 0.15, 'rgba(148, 226, 238, 0.35)', 'rgba(148, 226, 238, 0.05)');
    // Herbivores
    drawSeries((h) => h.herbivores, '#34d399', 'rgba(52, 211, 153, 0.12)');
    // Omnivores
    drawSeries((h) => h.omnivores, '#c084fc', 'rgba(192, 132, 252, 0.08)');
    // Predators
    drawSeries((h) => h.carnivores, '#fb7185', 'rgba(251, 113, 133, 0.12)');

    // Axis scale caption
    ctx.fillStyle = 'rgba(148, 210, 225, 0.55)';
    ctx.font = '500 9px ui-monospace, monospace';
    ctx.fillText(`Peak ${maxPop}`, padL + 2, padT + 8);

    ctx.restore();
  }
}
