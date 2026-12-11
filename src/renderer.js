import { TAU, clamp, hsla, lerp, randRange } from './utils.js';

/**
 * Dark-field fluorescence microscopy Canvas2D renderer with smooth pan/zoom camera.
 */
export class PondRenderer {
  constructor(canvas, world) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.world = world;

    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = 1280;
    this.viewH = 800;

    // Camera state (world coordinates at center of viewport)
    this.camX = world.width * 0.5;
    this.camY = world.height * 0.5;
    this.zoom = 0.72;
    this.targetZoom = 0.72;
    this.targetCamX = this.camX;
    this.targetCamY = this.camY;

    // Display options
    this.showVisionAll = false;
    this.showFlowField = false;
    this.highlightedSpeciesId = null;
    this.selectedCreatureId = null;
    this.followSelected = false;

    // Cursor preview in world coordinates
    this.cursorWorld = null;
    this.activeTool = 'inspect';

    // Subtle ambient drifting depth motes (visual atmosphere)
    this.ambientMotes = [];
    for (let i = 0; i < 110; i++) {
      this.ambientMotes.push({
        x: randRange(0, world.width),
        y: randRange(0, world.height),
        r: randRange(0.7, 1.8),
        alpha: randRange(0.06, 0.2),
        depth: randRange(0.35, 1.0),
        phase: randRange(0, TAU),
      });
    }

    this.resize();
    this.fitWorld();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.viewW = Math.max(320, rect.width || window.innerWidth);
    this.viewH = Math.max(240, rect.height || window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.viewW * this.dpr);
    this.canvas.height = Math.round(this.viewH * this.dpr);
  }

  fitWorld() {
    const zx = (this.viewW - 40) / this.world.width;
    const zy = (this.viewH - 40) / this.world.height;
    this.zoom = clamp(Math.min(zx, zy) * 1.04, 0.42, 1.2);
    this.targetZoom = this.zoom;
    this.camX = this.world.width * 0.5;
    this.camY = this.world.height * 0.5;
    this.targetCamX = this.camX;
    this.targetCamY = this.camY;
  }

  screenToWorld(sx, sy) {
    return {
      x: (sx - this.viewW * 0.5) / this.zoom + this.camX,
      y: (sy - this.viewH * 0.5) / this.zoom + this.camY,
    };
  }

  worldToScreen(wx, wy) {
    return {
      x: (wx - this.camX) * this.zoom + this.viewW * 0.5,
      y: (wy - this.camY) * this.zoom + this.viewH * 0.5,
    };
  }

  panBy(dxScreen, dyScreen) {
    this.followSelected = false;
    this.targetCamX -= dxScreen / this.zoom;
    this.targetCamY -= dyScreen / this.zoom;
    this._clampCameraTargets();
    this.camX = this.targetCamX;
    this.camY = this.targetCamY;
  }

  zoomAt(screenX, screenY, factor) {
    const before = this.screenToWorld(screenX, screenY);
    this.targetZoom = clamp(this.targetZoom * factor, 0.36, 3.0);
    this.zoom = this.targetZoom;
    const after = this.screenToWorld(screenX, screenY);
    this.camX += before.x - after.x;
    this.camY += before.y - after.y;
    this.targetCamX = this.camX;
    this.targetCamY = this.camY;
    this._clampCameraTargets();
  }

  focusOn(x, y, desiredZoom = null) {
    this.targetCamX = x;
    this.targetCamY = y;
    if (desiredZoom !== null) {
      this.targetZoom = clamp(desiredZoom, 0.4, 2.8);
    }
    this._clampCameraTargets();
  }

  _clampCameraTargets() {
    const marginX = 240;
    const marginY = 200;
    this.targetCamX = clamp(this.targetCamX, -marginX, this.world.width + marginX);
    this.targetCamY = clamp(this.targetCamY, -marginY, this.world.height + marginY);
  }

  render(dt = 1 / 60, timeSec = 0) {
    const ctx = this.ctx;
    const w = this.world;

    // Follow selected creature smoothly if enabled
    const selected =
      this.selectedCreatureId != null ? w.getCreatureById(this.selectedCreatureId) : null;
    if (this.followSelected && selected && !selected.isDead) {
      this.targetCamX = selected.x;
      this.targetCamY = selected.y;
    }

    // Smooth camera easing
    const ease = 1 - Math.pow(0.001, dt);
    this.camX = lerp(this.camX, this.targetCamX, ease);
    this.camY = lerp(this.camY, this.targetCamY, ease);
    this.zoom = lerp(this.zoom, this.targetZoom, ease);

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Abyssal viewport backdrop
    this._drawBackdrop(ctx, timeSec);

    // 2. Transform into world space
    ctx.save();
    ctx.translate(this.viewW * 0.5, this.viewH * 0.5);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.camX, -this.camY);

    // Pond chamber surface & subtle optical grid
    this._drawPondChamber(ctx, timeSec);

    // Ambient depth motes riding fluid currents
    this._drawAmbientMotes(ctx, dt, timeSec);

    // Fluid flow vectors (always subtly visible when Current tool is active or toggled on)
    if (this.showFlowField || this.activeTool === 'current') {
      this._drawFlowField(ctx, this.activeTool === 'current' ? 0.55 : 0.34);
    }

    // Mutagen radiation zones
    this._drawMutagens(ctx, timeSec);

    // Reef formations
    this._drawReefs(ctx);

    // Plankton & detritus food particles
    this._drawFoods(ctx, timeSec);

    // Expanding visual effects (mitosis, speciation, predation ripples)
    this._drawEffects(ctx);

    // Living organisms
    this._drawCreatures(ctx, selected, timeSec);

    // Interactive tool cursor reticle
    this._drawToolCursor(ctx, timeSec);

    ctx.restore();

    // 3. Screen-space subtle microscope vignette & optical scale bar
    this._drawMicroscopeOverlay(ctx);

    ctx.restore();
  }

  _drawBackdrop(ctx, timeSec) {
    const grad = ctx.createRadialGradient(
      this.viewW * 0.5,
      this.viewH * 0.45,
      40,
      this.viewW * 0.5,
      this.viewH * 0.5,
      Math.max(this.viewW, this.viewH) * 0.78
    );
    // Subtle seasonal hue shift if Famine & Bloom is active
    const bloomGlow = this.world.params.seasonal
      ? 0.5 + 0.5 * Math.sin(this.world.seasonPhase)
      : 0.4;
    grad.addColorStop(0, `rgb(${Math.round(7 + bloomGlow * 4)}, ${Math.round(23 + bloomGlow * 9)}, ${Math.round(34 + bloomGlow * 6)})`);
    grad.addColorStop(0.65, '#051018');
    grad.addColorStop(1, '#02070c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    // Ultra-subtle moving caustic shimmer
    ctx.save();
    ctx.globalAlpha = 0.035;
    const cx = this.viewW * (0.5 + 0.14 * Math.sin(timeSec * 0.18));
    const cy = this.viewH * (0.45 + 0.12 * Math.cos(timeSec * 0.14));
    const cGrad = ctx.createRadialGradient(cx, cy, 10, cx, cy, this.viewW * 0.48);
    cGrad.addColorStop(0, '#5eead4');
    cGrad.addColorStop(1, 'transparent');
    ctx.fillStyle = cGrad;
    ctx.fillRect(0, 0, this.viewW, this.viewH);
    ctx.restore();
  }

  _drawPondChamber(ctx, timeSec) {
    const { width, height } = this.world;

    // Pond inner substrate
    const bgGrad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      80,
      width * 0.5,
      height * 0.5,
      width * 0.65
    );
    bgGrad.addColorStop(0, 'rgba(13, 42, 56, 0.56)');
    bgGrad.addColorStop(0.75, 'rgba(7, 22, 33, 0.7)');
    bgGrad.addColorStop(1, 'rgba(4, 13, 21, 0.88)');

    ctx.save();
    this._roundRect(ctx, 0, 0, width, height, 34);
    ctx.fillStyle = bgGrad;
    ctx.fill();

    // Fine microscopy calibration grid
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.042)';
    ctx.lineWidth = 1 / this.zoom;
    const step = 110;
    ctx.beginPath();
    for (let x = step; x < width; x += step) {
      ctx.moveTo(x, 12);
      ctx.lineTo(x, height - 12);
    }
    for (let y = step; y < height; y += step) {
      ctx.moveTo(12, y);
      ctx.lineTo(width - 12, y);
    }
    ctx.stroke();

    // Luminous pond chamber membrane border
    ctx.strokeStyle = `rgba(94, 234, 212, ${0.18 + 0.04 * Math.sin(timeSec * 0.9)})`;
    ctx.lineWidth = 2.2 / this.zoom;
    this._roundRect(ctx, 0, 0, width, height, 34);
    ctx.stroke();
    ctx.restore();
  }

  _drawAmbientMotes(ctx, dt, timeSec) {
    const w = this.world;
    ctx.save();
    for (let i = 0; i < this.ambientMotes.length; i++) {
      const m = this.ambientMotes[i];
      const flow = w.sampleFlow(m.x, m.y);
      m.x += (flow.vx * 0.45 + Math.cos(timeSec * 0.4 + m.phase) * 2.5) * dt * m.depth;
      m.y += (flow.vy * 0.45 + Math.sin(timeSec * 0.35 + m.phase) * 2.5) * dt * m.depth;

      if (m.x < 10) m.x = w.width - 10;
      else if (m.x > w.width - 10) m.x = 10;
      if (m.y < 10) m.y = w.height - 10;
      else if (m.y > w.height - 10) m.y = 10;

      ctx.fillStyle = `rgba(148, 226, 238, ${m.alpha})`;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawFlowField(ctx, alphaScale) {
    const w = this.world;
    ctx.save();
    ctx.lineCap = 'round';
    const step = 2;
    for (let gy = 0; gy < w.flowRows; gy += step) {
      for (let gx = 0; gx < w.flowCols; gx += step) {
        const idx = gy * w.flowCols + gx;
        const vx = w.flowX[idx] * w.params.currentStrength;
        const vy = w.flowY[idx] * w.params.currentStrength;
        const mag = Math.hypot(vx, vy);
        if (mag < 2.2) continue;

        const wx = (gx + 0.5) * w.flowCellW;
        const wy = (gy + 0.5) * w.flowCellH;
        const len = clamp(mag * 0.85, 8, 42);
        const ang = Math.atan2(vy, vx);
        const ex = wx + Math.cos(ang) * len;
        const ey = wy + Math.sin(ang) * len;

        const intensity = clamp(mag / 65, 0.15, 1);
        ctx.strokeStyle = `rgba(56, 189, 248, ${(alphaScale * intensity).toFixed(3)})`;
        ctx.lineWidth = 1.5 / this.zoom;

        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(ex, ey);
        // Arrowhead
        const head = Math.min(7, len * 0.35);
        ctx.moveTo(ex, ey);
        ctx.lineTo(ex - Math.cos(ang - 0.5) * head, ey - Math.sin(ang - 0.5) * head);
        ctx.moveTo(ex, ey);
        ctx.lineTo(ex - Math.cos(ang + 0.5) * head, ey - Math.sin(ang + 0.5) * head);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _drawMutagens(ctx, timeSec) {
    const mutagens = this.world.mutagens;
    if (mutagens.length === 0) return;

    ctx.save();
    for (let i = 0; i < mutagens.length; i++) {
      const m = mutagens[i];
      const lifeRatio = clamp(m.ttl / m.maxTtl, 0, 1);
      const fade = lifeRatio < 0.2 ? lifeRatio / 0.2 : 1;

      const grad = ctx.createRadialGradient(m.x, m.y, 4, m.x, m.y, m.radius);
      grad.addColorStop(0, `rgba(217, 70, 239, ${0.28 * fade})`);
      grad.addColorStop(0.55, `rgba(168, 85, 247, ${0.14 * fade})`);
      grad.addColorStop(1, 'rgba(168, 85, 247, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.radius, 0, TAU);
      ctx.fill();

      // Animated dashed radiation ring
      ctx.strokeStyle = `rgba(232, 121, 249, ${0.38 * fade})`;
      ctx.lineWidth = 1.5 / this.zoom;
      ctx.setLineDash([7, 7]);
      ctx.beginPath();
      ctx.arc(
        m.x,
        m.y,
        m.radius * (0.78 + 0.06 * Math.sin(timeSec * 3 + m.phase)),
        0,
        TAU
      );
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  _drawReefs(ctx) {
    const reefs = this.world.reefs;
    if (reefs.length === 0) return;

    ctx.save();
    for (let i = 0; i < reefs.length; i++) {
      const reef = reefs[i];
      const pts = reef.vertices.map((v) => ({
        x: reef.x + Math.cos(v.angle) * reef.radius * v.scale,
        y: reef.y + Math.sin(v.angle) * reef.radius * v.scale,
      }));

      // Soft ambient occlusion shadow
      ctx.beginPath();
      this._traceClosedSmooth(ctx, pts);
      ctx.fillStyle = 'rgba(2, 8, 14, 0.55)';
      ctx.save();
      ctx.translate(4, 6);
      ctx.fill();
      ctx.restore();

      // Mineral coral body gradient
      const grad = ctx.createRadialGradient(
        reef.x - reef.radius * 0.28,
        reef.y - reef.radius * 0.28,
        reef.radius * 0.1,
        reef.x,
        reef.y,
        reef.radius * 1.15
      );
      grad.addColorStop(0, hsla(reef.hue, 32, 24, 0.92));
      grad.addColorStop(0.65, hsla(reef.hue, 30, 14, 0.95));
      grad.addColorStop(1, hsla(reef.hue, 35, 9, 0.98));

      ctx.beginPath();
      this._traceClosedSmooth(ctx, pts);
      ctx.fillStyle = grad;
      ctx.fill();

      // Mineral rim highlight
      ctx.strokeStyle = hsla(reef.hue - 10, 52, 48, 0.34);
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Inner topographic ridge line
      const innerPts = reef.vertices.map((v) => ({
        x: reef.x + Math.cos(v.angle) * reef.radius * v.scale * 0.56,
        y: reef.y + Math.sin(v.angle) * reef.radius * v.scale * 0.56,
      }));
      ctx.beginPath();
      this._traceClosedSmooth(ctx, innerPts);
      ctx.strokeStyle = hsla(reef.hue - 12, 48, 54, 0.14);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawFoods(ctx, timeSec) {
    const foods = this.world.foods;
    ctx.save();
    for (let i = 0; i < foods.length; i++) {
      const f = foods[i];
      const pulse = 0.88 + 0.16 * Math.sin(timeSec * 3.1 + f.phase);
      const r = f.radius * pulse;

      // Soft bioluminescent halo
      ctx.fillStyle = hsla(f.hue, 88, 58, f.kind === 'detritus' ? 0.16 : 0.18);
      ctx.beginPath();
      ctx.arc(f.x, f.y, r * 2.3, 0, TAU);
      ctx.fill();

      // Core nutrient droplet
      ctx.fillStyle = hsla(f.hue, 90, f.kind === 'detritus' ? 66 : 72, 0.92);
      ctx.beginPath();
      ctx.arc(f.x, f.y, r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawEffects(ctx) {
    const effects = this.world.effects;
    if (effects.length === 0) return;

    ctx.save();
    for (let i = 0; i < effects.length; i++) {
      const e = effects[i];
      const t = clamp(e.age / e.duration, 0, 1);
      const alpha = (1 - t) * (1 - t);
      const r = lerp(4, e.maxRadius, 1 - Math.pow(1 - t, 3));

      ctx.strokeStyle = e.color;
      ctx.globalAlpha = alpha * (e.type === 'speciation' ? 0.95 : 0.65);
      ctx.lineWidth = (e.type === 'speciation' ? 2.6 : 1.6) / Math.max(0.7, this.zoom);
      ctx.beginPath();
      ctx.arc(e.x, e.y, r, 0, TAU);
      ctx.stroke();

      if (e.type === 'speciation') {
        ctx.globalAlpha = alpha * 0.45;
        ctx.beginPath();
        ctx.arc(e.x, e.y, r * 0.62, 0, TAU);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _drawCreatures(ctx, selected, timeSec) {
    const creatures = this.world.creatures;
    const highlightSp = this.highlightedSpeciesId;

    for (let i = 0; i < creatures.length; i++) {
      const c = creatures[i];
      const isSelected = selected && c.id === selected.id;
      const isDimmed = highlightSp != null && c.speciesId !== highlightSp && !isSelected;

      // Draw vision overlay underneath creature body
      if (isSelected || this.showVisionAll) {
        this._drawCreatureVision(ctx, c, isSelected);
      }

      this._drawSingleCreature(ctx, c, isSelected, isDimmed, timeSec);
    }

    // Draw crisp microscope target reticle on top of selected specimen
    if (selected && !selected.isDead) {
      this._drawSelectionReticle(ctx, selected, timeSec);
    }
  }

  _drawCreatureVision(ctx, c, isDetailed) {
    const g = c.genome;
    const halfFov = g.visionFov * 0.5;
    ctx.save();

    // Translucent sensory cone
    ctx.beginPath();
    ctx.moveTo(c.x, c.y);
    ctx.arc(c.x, c.y, g.visionRange, c.angle - halfFov, c.angle + halfFov);
    ctx.closePath();
    ctx.fillStyle = isDetailed
      ? hsla(g.hue, 75, 62, 0.075)
      : hsla(g.hue, 75, 62, 0.028);
    ctx.fill();

    if (isDetailed) {
      ctx.strokeStyle = hsla(g.hue, 80, 68, 0.24);
      ctx.lineWidth = 1.1 / this.zoom;
      ctx.stroke();

      // Reef feeler whiskers
      const feelerDist = Math.min(115, g.visionRange * 0.65);
      const drawFeeler = (angOffset, intensity) => {
        const ang = c.angle + angOffset;
        ctx.strokeStyle =
          intensity > 0.05
            ? `rgba(251, 146, 60, ${0.3 + intensity * 0.65})`
            : 'rgba(148, 210, 225, 0.16)';
        ctx.lineWidth = (1.1 + intensity * 1.4) / this.zoom;
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(c.x + Math.cos(ang) * feelerDist, c.y + Math.sin(ang) * feelerDist);
        ctx.stroke();
      };
      drawFeeler(-0.52, c.lastSense.reefLeft);
      drawFeeler(0.52, c.lastSense.reefRight);

      // Sightlines to live detected targets
      ctx.setLineDash([5 / this.zoom, 4 / this.zoom]);
      ctx.lineWidth = 1.4 / this.zoom;

      if (c.lastSense.foodTarget) {
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.72)';
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(c.lastSense.foodTarget.x, c.lastSense.foodTarget.y);
        ctx.stroke();
      }
      if (c.lastSense.preyTarget) {
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.78)';
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(c.lastSense.preyTarget.x, c.lastSense.preyTarget.y);
        ctx.stroke();
      }
      if (c.lastSense.threatTarget) {
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.85)';
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(c.lastSense.threatTarget.x, c.lastSense.threatTarget.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    ctx.restore();
  }

  _drawSingleCreature(ctx, c, isSelected, isDimmed, timeSec) {
    const g = c.genome;
    const r = c.radius;
    const energyRatio = clamp(c.energy / c.maxEnergy, 0, 1);

    ctx.save();
    if (isDimmed) ctx.globalAlpha = 0.22;

    // 1. Undulating flagellum tail (drawn in world coordinates)
    if (c.tail.length > 1) {
      ctx.beginPath();
      ctx.moveTo(c.x - Math.cos(c.angle) * r * 0.55, c.y - Math.sin(c.angle) * r * 0.55);
      for (let i = 0; i < c.tail.length; i++) {
        ctx.lineTo(c.tail[i].x, c.tail[i].y);
      }
      ctx.strokeStyle = hsla(g.hue, 84, 64, 0.55 + c.dashAmount * 0.35);
      ctx.lineWidth = Math.max(1.4, r * 0.24);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Finer inner core of flagellum
      ctx.strokeStyle = hsla(g.hue + 18, 95, 82, 0.45);
      ctx.lineWidth = Math.max(0.7, r * 0.1);
      ctx.stroke();
    }

    // 2. Local creature coordinate frame
    ctx.translate(c.x, c.y);
    ctx.rotate(c.angle);

    // Bioluminescent aura
    const glowRadius = r * (2.05 + c.signalAmount * 0.65 + c.dashAmount * 0.55 + c.eatFlash * 0.5);
    const glowAlpha = 0.14 + c.signalAmount * 0.14 + c.dashAmount * 0.16 + c.birthFlash * 0.22;
    const aura = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, glowRadius);
    const auraHue = c.hurtFlash > 0.2 ? 355 : c.eatFlash > 0.25 ? 152 : g.hue;
    aura.addColorStop(0, hsla(auraHue, 92, 65, clamp(glowAlpha, 0, 0.55)));
    aura.addColorStop(1, hsla(auraHue, 92, 65, 0));
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, glowRadius, 0, TAU);
    ctx.fill();

    // 3. Morphological appendages (fins/cilia vs predator mandibles & armor spines)
    const finFlutter = Math.sin(c.phase * 2.4) * 0.25;
    if (g.diet >= 0.52) {
      // Anterior predatory mandibles / pincers
      const jawOpen = 0.26 + 0.16 * Math.sin(c.phase * 1.6) + c.dashAmount * 0.22;
      ctx.strokeStyle = hsla(g.hue, 92, 74, 0.88);
      ctx.lineWidth = Math.max(1.4, r * 0.17);
      ctx.lineCap = 'round';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(r * 0.65, side * r * 0.34);
        ctx.quadraticCurveTo(
          r * 1.38,
          side * r * (0.48 + jawOpen * 0.45),
          r * 1.48,
          side * r * (0.14 + jawOpen * 0.22)
        );
        ctx.stroke();
      }
    } else {
      // Swept translucent pectoral cilia/fins for agile grazers
      ctx.strokeStyle = hsla(g.hue + 14, 85, 72, 0.58);
      ctx.lineWidth = Math.max(1.2, r * 0.14);
      ctx.lineCap = 'round';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(r * 0.15, side * r * 0.65);
        ctx.quadraticCurveTo(
          -r * 0.3,
          side * r * (1.35 + finFlutter * side),
          -r * 0.85,
          side * r * (1.05 + finFlutter * side)
        );
        ctx.stroke();
      }
    }

    // Armor spines if armored
    if (g.armor > 0.42) {
      const spineLen = r * (0.25 + (g.armor - 0.4) * 0.65);
      ctx.strokeStyle = hsla(g.hue, 70, 78, 0.68);
      ctx.lineWidth = Math.max(1.1, r * 0.11);
      for (const ang of [-2.2, -1.5, 1.5, 2.2]) {
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * r * 0.88, Math.sin(ang) * r * 0.88);
        ctx.lineTo(Math.cos(ang) * (r + spineLen), Math.sin(ang) * (r + spineLen));
        ctx.stroke();
      }
    }

    // 4. Translucent elongated cell membrane body
    const stretchX = 1.18 + g.speed * 0.12 - g.armor * 0.08;
    const stretchY = 0.86 + (1 - g.diet) * 0.1;

    ctx.beginPath();
    ctx.ellipse(0, 0, r * stretchX, r * stretchY, 0, 0, TAU);

    const bodyGrad = ctx.createRadialGradient(
      r * 0.2,
      -r * 0.18,
      r * 0.1,
      0,
      0,
      r * stretchX * 1.1
    );
    const bodyHue = c.hurtFlash > 0.2 ? 355 : g.hue;
    bodyGrad.addColorStop(0, hsla(bodyHue + 10, 90, 74, 0.42 + energyRatio * 0.22));
    bodyGrad.addColorStop(0.6, hsla(bodyHue, 80, 44, 0.45));
    bodyGrad.addColorStop(1, hsla(bodyHue - 8, 86, 28, 0.72));
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    // Crisp luminous membrane rim
    ctx.strokeStyle = hsla(
      bodyHue,
      92,
      isSelected ? 82 : 68,
      0.72 + c.eatFlash * 0.25 + c.dashAmount * 0.2
    );
    ctx.lineWidth = Math.max(1.25, r * 0.16);
    ctx.stroke();

    // 5. Pulsing internal nucleus (reflects energy & neural activity)
    const nucPulse = 0.86 + 0.18 * Math.sin(timeSec * 5 + c.phase);
    const nucR = r * (0.28 + energyRatio * 0.24) * nucPulse;
    ctx.fillStyle = hsla(g.hue + 24, 96, 82, 0.7 + energyRatio * 0.25);
    ctx.beginPath();
    ctx.arc(-r * 0.12, 0, nucR, 0, TAU);
    ctx.fill();

    // 6. Twin glowing eyespots
    const eyeX = r * stretchX * 0.56;
    const eyeY = r * stretchY * 0.42;
    const eyeR = Math.max(1.3, r * 0.16);
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(eyeX, -eyeY, eyeR, 0, TAU);
    ctx.arc(eyeX, eyeY, eyeR, 0, TAU);
    ctx.fill();

    ctx.fillStyle = '#04121b';
    ctx.beginPath();
    ctx.arc(eyeX + eyeR * 0.28, -eyeY, eyeR * 0.46, 0, TAU);
    ctx.arc(eyeX + eyeR * 0.28, eyeY, eyeR * 0.46, 0, TAU);
    ctx.fill();

    ctx.restore();
  }

  _drawSelectionReticle(ctx, c, timeSec) {
    const r = c.radius + 11 + Math.sin(timeSec * 4) * 1.4;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(timeSec * 0.55);

    ctx.strokeStyle = 'rgba(103, 232, 249, 0.92)';
    ctx.lineWidth = 1.6 / this.zoom;

    // Four precision corner arcs
    for (let i = 0; i < 4; i++) {
      const start = i * (Math.PI * 0.5) + 0.28;
      const end = start + 0.92;
      ctx.beginPath();
      ctx.arc(0, 0, r, start, end);
      ctx.stroke();
    }

    ctx.restore();

    // Crisp specimen label pill below creature
    ctx.save();
    const fontSize = clamp(11 / this.zoom, 9, 17);
    ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    const label = `${c.speciesName} · G${c.generation}`;
    const textW = ctx.measureText(label).width;
    const padX = 7 / this.zoom;
    const boxH = 19 / this.zoom;
    const bx = c.x - textW * 0.5 - padX;
    const by = c.y + c.radius + 18 / this.zoom;

    ctx.fillStyle = 'rgba(4, 15, 24, 0.82)';
    this._roundRect(ctx, bx, by, textW + padX * 2, boxH, 6 / this.zoom);
    ctx.fill();
    ctx.strokeStyle = 'rgba(103, 232, 249, 0.45)';
    ctx.lineWidth = 1 / this.zoom;
    ctx.stroke();

    ctx.fillStyle = '#cffafe';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, c.x, by + boxH * 0.52);
    ctx.restore();
  }

  _drawToolCursor(ctx, timeSec) {
    if (!this.cursorWorld || this.activeTool === 'inspect') return;
    const { x, y } = this.cursorWorld;
    const specs = {
      feed: { r: 62, color: 'rgba(52, 211, 153, 0.6)' },
      current: { r: 120, color: 'rgba(56, 189, 248, 0.55)' },
      reef: { r: 40, color: 'rgba(148, 163, 184, 0.65)' },
      mutagen: { r: 118, color: 'rgba(232, 121, 249, 0.65)' },
      spawn: { r: 24, color: 'rgba(251, 191, 36, 0.72)' },
      erase: { r: 72, color: 'rgba(248, 113, 113, 0.68)' },
    };
    const spec = specs[this.activeTool];
    if (!spec) return;

    ctx.save();
    ctx.strokeStyle = spec.color;
    ctx.lineWidth = 1.6 / this.zoom;
    ctx.setLineDash([6 / this.zoom, 5 / this.zoom]);
    ctx.beginPath();
    ctx.arc(x, y, spec.r * (0.97 + 0.03 * Math.sin(timeSec * 5)), 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  _drawMicroscopeOverlay(ctx) {
    // Subtle dark-field optical vignette around viewport edge
    const vig = ctx.createRadialGradient(
      this.viewW * 0.5,
      this.viewH * 0.5,
      Math.min(this.viewW, this.viewH) * 0.36,
      this.viewW * 0.5,
      this.viewH * 0.5,
      Math.max(this.viewW, this.viewH) * 0.72
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(1, 5, 9, 0.44)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    // Calibrated optical scale bar (bottom-left)
    const barWorldUnits = 150;
    const barPx = barWorldUnits * this.zoom;
    const x = 22;
    const y = this.viewH - 22;

    ctx.save();
    ctx.strokeStyle = 'rgba(148, 226, 238, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, y - 4);
    ctx.lineTo(x, y);
    ctx.lineTo(x + barPx, y);
    ctx.lineTo(x + barPx, y - 4);
    ctx.stroke();

    ctx.fillStyle = 'rgba(165, 243, 252, 0.62)';
    ctx.font = '500 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(`${barWorldUnits} μm · ${(this.zoom * 100).toFixed(0)}%`, x, y - 8);
    ctx.restore();
  }

  _traceClosedSmooth(ctx, pts) {
    const n = pts.length;
    if (n < 3) return;
    const firstMidX = (pts[n - 1].x + pts[0].x) * 0.5;
    const firstMidY = (pts[n - 1].y + pts[0].y) * 0.5;
    ctx.moveTo(firstMidX, firstMidY);
    for (let i = 0; i < n; i++) {
      const curr = pts[i];
      const next = pts[(i + 1) % n];
      const midX = (curr.x + next.x) * 0.5;
      const midY = (curr.y + next.y) * 0.5;
      ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
    }
    ctx.closePath();
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
}
