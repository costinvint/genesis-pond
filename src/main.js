import { PondAudio } from './audio.js';
import { PondRenderer } from './renderer.js';
import { clamp, dietCategory } from './utils.js';
import { BrainVisualizer, TelemetryChart } from './visualizers.js';
import { PondWorld } from './world.js';

// --- DOM References ---
const pondCanvas = document.getElementById('pond-canvas');
const brainCanvas = document.getElementById('brain-canvas');
const telemetryCanvas = document.getElementById('telemetry-canvas');
const eventToast = document.getElementById('event-toast');

const biomeSelect = document.getElementById('biome-select');
const statPop = document.getElementById('stat-pop');
const statSpecies = document.getElementById('stat-species');
const statGen = document.getElementById('stat-gen');
const statTime = document.getElementById('stat-time');

const btnPlayPause = document.getElementById('btn-play-pause');
const playIcon = document.getElementById('play-icon');
const speedButtons = document.querySelectorAll('.speed-btn');
const btnVision = document.getElementById('btn-vision');
const btnFlow = document.getElementById('btn-flow');
const btnAudio = document.getElementById('btn-audio');
const btnFit = document.getElementById('btn-fit');
const btnReset = document.getElementById('btn-reset');
const btnHelp = document.getElementById('btn-help');
const helpDialog = document.getElementById('help-dialog');
const btnHelpClose = document.getElementById('btn-help-close');

const toolButtons = document.querySelectorAll('.tool-btn');
const spawnSubbar = document.getElementById('spawn-subbar');
const spawnChips = document.querySelectorAll('.sub-chip');

const drawer = document.getElementById('inspector-drawer');
const btnDrawerToggle = document.getElementById('btn-drawer-toggle');
const drawerToggleIcon = document.getElementById('drawer-toggle-icon');
const tabEcosystem = document.getElementById('tab-ecosystem');
const tabSpecimen = document.getElementById('tab-specimen');
const panelEcosystem = document.getElementById('panel-ecosystem');
const panelSpecimen = document.getElementById('panel-specimen');

const metricBirths = document.getElementById('metric-births');
const metricDeaths = document.getElementById('metric-deaths');
const metricFood = document.getElementById('metric-food');
const metricComplexity = document.getElementById('metric-complexity');
const speciesListEl = document.getElementById('species-list');
const chronicleListEl = document.getElementById('chronicle-list');

const sliderMutation = document.getElementById('slider-mutation');
const sliderFood = document.getElementById('slider-food');
const sliderMetabolism = document.getElementById('slider-metabolism');
const sliderCurrent = document.getElementById('slider-current');
const valMutation = document.getElementById('val-mutation');
const valFood = document.getElementById('val-food');
const valMetabolism = document.getElementById('val-metabolism');
const valCurrent = document.getElementById('val-current');

const specimenEmpty = document.getElementById('specimen-empty');
const specimenContent = document.getElementById('specimen-content');
const btnSelectFittest = document.getElementById('btn-select-fittest');
const specSwatch = document.getElementById('spec-swatch');
const specName = document.getElementById('spec-name');
const specDietBadge = document.getElementById('spec-diet-badge');
const specGenBadge = document.getElementById('spec-gen-badge');
const specStatusBadge = document.getElementById('spec-status-badge');
const btnFollow = document.getElementById('btn-follow');
const btnFeedSpec = document.getElementById('btn-feed-spec');
const btnCloneSpec = document.getElementById('btn-clone-spec');
const btnDeselect = document.getElementById('btn-deselect');
const specEnergyText = document.getElementById('spec-energy-text');
const specEnergyBar = document.getElementById('spec-energy-bar');
const specAge = document.getElementById('spec-age');
const specOffspring = document.getElementById('spec-offspring');
const specEaten = document.getElementById('spec-eaten');
const specKills = document.getElementById('spec-kills');
const specMutDelta = document.getElementById('spec-mut-delta');
const genomeBarsEl = document.getElementById('genome-bars');
const lineageContainer = document.getElementById('lineage-container');

// --- Core Systems ---
const audio = new PondAudio();
const chronicle = [];
let toastTimer = null;

function formatClock(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function pushChronicle(html) {
  chronicle.unshift({
    time: formatClock(world.time),
    html,
  });
  if (chronicle.length > 18) chronicle.pop();
  renderChronicle();
}

function showToast(text) {
  eventToast.textContent = text;
  eventToast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    eventToast.hidden = true;
  }, 3200);
}

const world = new PondWorld({
  onEvent(type, payload) {
    if (type === 'speciation') {
      const { child, parent } = payload;
      audio.playChime('speciation');
      pushChronicle(
        `New species <em>${child.speciesName}</em> diverged from <em>${parent.speciesName}</em> (Gen ${child.generation})`
      );
      if (simSpeed <= 5) {
        showToast(`✦ Speciation: ${child.speciesName} emerged (Gen ${child.generation})`);
      }
    } else if (type === 'mitosis') {
      audio.playChime('mitosis');
    } else if (type === 'predation') {
      audio.playChime('predation');
    }
  },
});

const renderer = new PondRenderer(pondCanvas, world);
const brainViz = new BrainVisualizer(brainCanvas);
const telemetryChart = new TelemetryChart(telemetryCanvas);

// --- App State ---
let isPaused = false;
let simSpeed = 1;
let activeTool = 'inspect';
let spawnArchetype = 'random';
let activeTab = 'ecosystem';
let selectedId = null;

function syncSlidersFromWorld() {
  sliderMutation.value = world.params.mutationScale;
  valMutation.textContent = `${Number(world.params.mutationScale).toFixed(1)}×`;

  sliderFood.value = world.params.foodRate;
  valFood.textContent = Number(world.params.foodRate).toFixed(1);

  sliderMetabolism.value = world.params.metabolismScale;
  valMetabolism.textContent = `${Number(world.params.metabolismScale).toFixed(2)}×`;

  sliderCurrent.value = world.params.currentStrength;
  valCurrent.textContent = `${Number(world.params.currentStrength).toFixed(1)}×`;
}

syncSlidersFromWorld();
pushChronicle(`Initialized <em>Balanced Tidepool</em> with ${world.creatures.length} founder organisms.`);

// --- Tab & Selection Management ---
function setActiveTab(tab) {
  activeTab = tab;
  const isEco = tab === 'ecosystem';
  tabEcosystem.classList.toggle('active', isEco);
  tabEcosystem.setAttribute('aria-selected', String(isEco));
  tabSpecimen.classList.toggle('active', !isEco);
  tabSpecimen.setAttribute('aria-selected', String(!isEco));
  panelEcosystem.hidden = !isEco;
  panelSpecimen.hidden = isEco;
}

function selectCreature(creature, focusCamera = false) {
  if (!creature) {
    selectedId = null;
    renderer.selectedCreatureId = null;
    renderer.followSelected = false;
    btnFollow.setAttribute('aria-pressed', 'false');
    specimenEmpty.hidden = false;
    specimenContent.hidden = true;
    return;
  }

  selectedId = creature.id;
  renderer.selectedCreatureId = creature.id;
  specimenEmpty.hidden = true;
  specimenContent.hidden = false;
  setActiveTab('specimen');

  if (drawer.classList.contains('collapsed')) {
    toggleDrawer(false);
  }
  if (focusCamera) {
    renderer.focusOn(creature.x, creature.y, Math.max(renderer.zoom, 1.25));
  }
  audio.playChime('select');
  updateSpecimenPanel();
}

function toggleDrawer(forceCollapsed = null) {
  const collapsed =
    forceCollapsed !== null ? forceCollapsed : !drawer.classList.contains('collapsed');
  drawer.classList.toggle('collapsed', collapsed);
  btnDrawerToggle.setAttribute('aria-expanded', String(!collapsed));
  drawerToggleIcon.textContent = collapsed ? '‹' : '›';
  setTimeout(() => renderer.resize(), 230);
}

function setTool(tool) {
  activeTool = tool;
  renderer.activeTool = tool;
  toolButtons.forEach((b) => b.classList.toggle('active', b.dataset.tool === tool));
  pondCanvas.classList.toggle('tool-active', tool !== 'inspect');
  spawnSubbar.hidden = tool !== 'spawn';
}

function setSpeed(speed) {
  simSpeed = speed;
  speedButtons.forEach((b) =>
    b.classList.toggle('active', Number(b.dataset.speed) === speed)
  );
  if (isPaused) setPaused(false);
}

function setPaused(paused) {
  isPaused = paused;
  playIcon.textContent = paused ? '▶' : '❚❚';
  btnPlayPause.classList.toggle('active', paused);
}

// --- Pointer / Touch / Wheel Interaction on Pond Canvas ---
let isPointerDown = false;
let isPanning = false;
let lastScreenX = 0;
let lastScreenY = 0;
let lastWorldX = 0;
let lastWorldY = 0;
let dragDistance = 0;
let lastToolTick = 0;

function applyToolAction(wx, wy, prevWx, prevWy, isClick = false) {
  const now = performance.now();
  if (activeTool === 'feed') {
    if (isClick || now - lastToolTick > 55) {
      world.scatterFood(wx, wy, isClick ? 14 : 6, isClick ? 60 : 42, 'plankton');
      audio.playChime('feed');
      lastToolTick = now;
    }
  } else if (activeTool === 'current') {
    world.paintCurrent(wx, wy, wx - prevWx, wy - prevWy, 130);
  } else if (activeTool === 'reef') {
    if (isClick || Math.hypot(wx - prevWx, wy - prevWy) > 18) {
      world.addReef(wx, wy, 36);
    }
  } else if (activeTool === 'mutagen') {
    if (isClick || now - lastToolTick > 140) {
      world.addMutagen(wx, wy, 120);
      lastToolTick = now;
    }
  } else if (activeTool === 'spawn') {
    if (isClick) {
      const born = world.spawnOrganism({ x: wx, y: wy, archetype: spawnArchetype });
      selectCreature(born, false);
    }
  } else if (activeTool === 'erase') {
    world.eraseAt(wx, wy, 72);
  }
}

pondCanvas.addEventListener('contextmenu', (e) => e.preventDefault());

pondCanvas.addEventListener('pointerdown', (e) => {
  pondCanvas.setPointerCapture(e.pointerId);
  const rect = pondCanvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const wp = renderer.screenToWorld(sx, sy);

  isPointerDown = true;
  lastScreenX = sx;
  lastScreenY = sy;
  lastWorldX = wp.x;
  lastWorldY = wp.y;
  dragDistance = 0;

  // Right-click or middle-click always pans regardless of active tool
  if (e.button === 2 || e.button === 1 || activeTool === 'inspect') {
    isPanning = true;
    pondCanvas.classList.add('panning');
  } else {
    isPanning = false;
    applyToolAction(wp.x, wp.y, wp.x, wp.y, true);
  }
});

pondCanvas.addEventListener('pointermove', (e) => {
  const rect = pondCanvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const wp = renderer.screenToWorld(sx, sy);
  renderer.cursorWorld = wp;

  if (!isPointerDown) return;

  const dxScreen = sx - lastScreenX;
  const dyScreen = sy - lastScreenY;
  dragDistance += Math.hypot(dxScreen, dyScreen);

  if (isPanning) {
    if (dragDistance > 3) {
      renderer.panBy(dxScreen, dyScreen);
      btnFollow.setAttribute('aria-pressed', 'false');
    }
  } else {
    applyToolAction(wp.x, wp.y, lastWorldX, lastWorldY, false);
  }

  lastScreenX = sx;
  lastScreenY = sy;
  lastWorldX = wp.x;
  lastWorldY = wp.y;
});

pondCanvas.addEventListener('pointerup', (e) => {
  if (!isPointerDown) return;
  const rect = pondCanvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;

  // Short tap/click in Inspect mode selects an organism
  if (activeTool === 'inspect' && e.button === 0 && dragDistance < 6) {
    const wp = renderer.screenToWorld(sx, sy);
    const hit = world.findCreatureAt(wp.x, wp.y, 14 / renderer.zoom);
    if (hit) {
      selectCreature(hit, false);
    } else {
      selectCreature(null);
      setActiveTab('ecosystem');
    }
  }

  isPointerDown = false;
  isPanning = false;
  pondCanvas.classList.remove('panning');
});

pondCanvas.addEventListener('pointerleave', () => {
  renderer.cursorWorld = null;
});

pondCanvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const rect = pondCanvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const zoomFactor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    renderer.zoomAt(sx, sy, zoomFactor);
  },
  { passive: false }
);

// --- UI Event Listeners ---
btnPlayPause.addEventListener('click', () => setPaused(!isPaused));
speedButtons.forEach((btn) =>
  btn.addEventListener('click', () => setSpeed(Number(btn.dataset.speed)))
);

btnVision.addEventListener('click', () => {
  renderer.showVisionAll = !renderer.showVisionAll;
  btnVision.setAttribute('aria-pressed', String(renderer.showVisionAll));
});

btnFlow.addEventListener('click', () => {
  renderer.showFlowField = !renderer.showFlowField;
  btnFlow.setAttribute('aria-pressed', String(renderer.showFlowField));
});

btnAudio.addEventListener('click', () => {
  const on = audio.toggle();
  btnAudio.setAttribute('aria-pressed', String(on));
});

btnFit.addEventListener('click', () => {
  renderer.followSelected = false;
  btnFollow.setAttribute('aria-pressed', 'false');
  renderer.fitWorld();
});

btnReset.addEventListener('click', () => {
  world.reset(biomeSelect.value);
  syncSlidersFromWorld();
  selectCreature(null);
  setActiveTab('ecosystem');
  renderer.fitWorld();
  chronicle.length = 0;
  pushChronicle(`Reset pond to <em>${biomeSelect.selectedOptions[0].text}</em>.`);
});

biomeSelect.addEventListener('change', () => {
  world.reset(biomeSelect.value);
  syncSlidersFromWorld();
  selectCreature(null);
  setActiveTab('ecosystem');
  renderer.fitWorld();
  chronicle.length = 0;
  pushChronicle(`Switched scenario to <em>${biomeSelect.selectedOptions[0].text}</em>.`);
});

btnHelp.addEventListener('click', () => helpDialog.showModal());
btnHelpClose.addEventListener('click', () => helpDialog.close());
helpDialog.addEventListener('click', (e) => {
  if (e.target === helpDialog) helpDialog.close();
});

toolButtons.forEach((btn) =>
  btn.addEventListener('click', () => setTool(btn.dataset.tool))
);

spawnChips.forEach((chip) =>
  chip.addEventListener('click', () => {
    spawnArchetype = chip.dataset.archetype;
    spawnChips.forEach((c) => c.classList.toggle('active', c === chip));
  })
);

btnDrawerToggle.addEventListener('click', () => toggleDrawer());
tabEcosystem.addEventListener('click', () => setActiveTab('ecosystem'));
tabSpecimen.addEventListener('click', () => setActiveTab('specimen'));

// Sliders
sliderMutation.addEventListener('input', () => {
  world.params.mutationScale = parseFloat(sliderMutation.value);
  valMutation.textContent = `${world.params.mutationScale.toFixed(1)}×`;
});
sliderFood.addEventListener('input', () => {
  world.params.foodRate = parseFloat(sliderFood.value);
  valFood.textContent = world.params.foodRate.toFixed(1);
});
sliderMetabolism.addEventListener('input', () => {
  world.params.metabolismScale = parseFloat(sliderMetabolism.value);
  valMetabolism.textContent = `${world.params.metabolismScale.toFixed(2)}×`;
});
sliderCurrent.addEventListener('input', () => {
  world.params.currentStrength = parseFloat(sliderCurrent.value);
  valCurrent.textContent = `${world.params.currentStrength.toFixed(1)}×`;
});

// Specimen Quick Actions
btnSelectFittest.addEventListener('click', () => {
  const top = world.getActiveSpecies(1);
  if (top.length > 0) {
    selectCreature(top[0].fittest, true);
  }
});

btnFollow.addEventListener('click', () => {
  if (selectedId == null) return;
  renderer.followSelected = !renderer.followSelected;
  btnFollow.setAttribute('aria-pressed', String(renderer.followSelected));
});

btnFeedSpec.addEventListener('click', () => {
  const c = world.getCreatureById(selectedId);
  if (!c || c.isDead) return;
  world.scatterFood(c.x, c.y, 10, 38, 'plankton');
  audio.playChime('feed');
});

btnCloneSpec.addEventListener('click', () => {
  const c = world.getCreatureById(selectedId);
  if (!c) return;
  const clone = world.cloneCreature(c);
  if (clone) {
    showToast(`Cloned ${clone.speciesName} (Gen ${clone.generation})`);
    selectCreature(clone, false);
  }
});

btnDeselect.addEventListener('click', () => {
  selectCreature(null);
  setActiveTab('ecosystem');
});

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.code === 'Space') {
    e.preventDefault();
    setPaused(!isPaused);
  } else if (e.key === '1') setTool('inspect');
  else if (e.key === '2') setTool('feed');
  else if (e.key === '3') setTool('current');
  else if (e.key === '4') setTool('reef');
  else if (e.key === '5') setTool('mutagen');
  else if (e.key === '6') setTool('spawn');
  else if (e.key === '7') setTool('erase');
  else if (e.key.toLowerCase() === 'v') btnVision.click();
  else if (e.key.toLowerCase() === 'c') btnFlow.click();
  else if (e.key.toLowerCase() === 'm') btnAudio.click();
  else if (e.key.toLowerCase() === 'r') btnFit.click();
  else if (e.key.toLowerCase() === 'f' && selectedId != null) btnFollow.click();
  else if (e.key === 'Escape') {
    if (helpDialog.open) helpDialog.close();
    else selectCreature(null);
  }
});

// ResizeObserver for crisp high-DPI canvas sizing
const resizeObserver = new ResizeObserver(() => renderer.resize());
resizeObserver.observe(pondCanvas);

// --- Inspector Panel Rendering ---
function renderChronicle() {
  chronicleListEl.innerHTML = chronicle
    .map(
      (entry) =>
        `<li><span class="chronicle-time">${entry.time}</span>${entry.html}</li>`
    )
    .join('');
}

function updateEcosystemPanel() {
  const activeSpecies = world.getActiveSpecies(8);
  statPop.textContent = String(world.creatures.length);
  statSpecies.textContent = String(activeSpecies.length);
  statGen.textContent = String(world.maxGeneration);
  statTime.textContent = formatClock(world.time);

  metricBirths.textContent = String(world.totalBirths);
  metricDeaths.textContent = String(world.totalDeaths);
  metricFood.textContent = String(world.foods.length);

  const latest = world.history[world.history.length - 1];
  metricComplexity.textContent = latest ? latest.avgComplexity.toFixed(2) : '0.00';

  if (activeTab === 'ecosystem') {
    telemetryChart.render(world.history);

    speciesListEl.innerHTML = '';
    for (const sp of activeSpecies) {
      const li = document.createElement('li');
      li.className = 'species-item';
      const cat = dietCategory(sp.diet);
      const badgeCls = cat === 'herbivore' ? 'herb' : cat === 'omnivore' ? 'omni' : 'pred';
      const badgeShort = cat === 'herbivore' ? 'H' : cat === 'omnivore' ? 'O' : 'P';

      li.innerHTML = `
        <div class="species-left">
          <span class="species-dot" style="color: hsl(${sp.hue}, 85%, 62%); background: hsl(${sp.hue}, 85%, 62%);"></span>
          <span class="species-name">${sp.name}</span>
        </div>
        <div class="species-meta">
          <span class="badge ${badgeCls}">${badgeShort}</span>
          <span>G${sp.maxGen}</span>
          <span class="species-count">${sp.count}</span>
        </div>
      `;

      li.addEventListener('mouseenter', () => {
        renderer.highlightedSpeciesId = sp.id;
      });
      li.addEventListener('mouseleave', () => {
        renderer.highlightedSpeciesId = null;
      });
      li.addEventListener('click', () => {
        renderer.highlightedSpeciesId = null;
        selectCreature(sp.fittest, true);
      });
      speciesListEl.appendChild(li);
    }
  }
}

function updateSpecimenPanel() {
  if (selectedId == null) return;
  const c = world.getCreatureById(selectedId);
  if (!c) return;

  const g = c.genome;
  const cat = c.dietType;
  const badgeCls = cat === 'herbivore' ? 'herb' : cat === 'omnivore' ? 'omni' : 'pred';

  specSwatch.style.background = `hsl(${g.hue}, 85%, 56%)`;
  specSwatch.style.boxShadow = `0 0 12px hsla(${g.hue}, 90%, 60%, 0.6)`;
  specName.textContent = c.speciesName;
  specDietBadge.className = `badge ${badgeCls}`;
  specDietBadge.textContent = cat.charAt(0).toUpperCase() + cat.slice(1);
  specGenBadge.textContent = `Gen ${c.generation}`;

  if (c.isDead) {
    specStatusBadge.className = 'badge dead';
    specStatusBadge.textContent =
      c.deathCause === 'predation'
        ? 'Hunted'
        : c.deathCause === 'old_age'
          ? 'Old Age'
          : 'Starved';
    renderer.followSelected = false;
    btnFollow.setAttribute('aria-pressed', 'false');
  } else {
    specStatusBadge.className = 'badge alive';
    specStatusBadge.textContent = 'Alive';
  }

  const pct = clamp((c.energy / c.maxEnergy) * 100, 0, 100);
  specEnergyText.textContent = `${Math.max(0, c.energy).toFixed(0)} / ${c.maxEnergy.toFixed(0)}`;
  specEnergyBar.style.width = `${pct.toFixed(1)}%`;

  specAge.textContent = `${c.age.toFixed(0)}s`;
  specOffspring.textContent = String(c.offspringCount);
  specEaten.textContent = String(c.foodEaten);
  specKills.textContent = String(c.kills);
  specMutDelta.textContent = `Δ ${c.mutationDelta.toFixed(2)}`;

  // Trait bars
  const traits = [
    { name: 'Body Size', pct: ((g.size - 5.2) / (16.5 - 5.2)) * 100, val: `${g.size.toFixed(1)}μm` },
    { name: 'Swim Speed', pct: ((g.speed - 0.55) / (1.75 - 0.55)) * 100, val: `${g.speed.toFixed(2)}×` },
    { name: 'Agility', pct: ((g.agility - 0.55) / (1.75 - 0.55)) * 100, val: `${g.agility.toFixed(2)}×` },
    { name: 'Vision Range', pct: ((g.visionRange - 70) / (260 - 70)) * 100, val: `${g.visionRange.toFixed(0)}μm` },
    { name: 'Armor Spines', pct: g.armor * 100, val: `${Math.round(g.armor * 100)}%` },
    { name: 'Carnivory', pct: g.diet * 100, val: `${Math.round(g.diet * 100)}%` },
  ];

  genomeBarsEl.innerHTML = traits
    .map(
      (t) => `
      <div class="trait-row">
        <span class="trait-name">${t.name}</span>
        <div class="trait-bar-track"><div class="trait-bar-fill" style="width:${clamp(t.pct, 4, 100).toFixed(1)}%"></div></div>
        <span class="trait-val">${t.val}</span>
      </div>`
    )
    .join('');

  // Lineage & Kin links
  const parent = c.parentId ? world.getCreatureById(c.parentId) : null;
  const children = c.childrenIds
    .map((id) => world.getCreatureById(id))
    .filter(Boolean);

  lineageContainer.innerHTML = '';

  const parentSection = document.createElement('div');
  parentSection.innerHTML = `<div class="lineage-group-label">Ancestor</div>`;
  const parentChips = document.createElement('div');
  parentChips.className = 'lineage-chips';
  if (parent) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `kin-chip ${parent.isDead ? 'deceased' : ''}`;
    chip.textContent = `#${parent.id} · G${parent.generation}${parent.isDead ? ' ✝' : ''}`;
    chip.addEventListener('click', () => selectCreature(parent, !parent.isDead));
    parentChips.appendChild(chip);
  } else {
    parentChips.innerHTML = `<span class="hint-text">Primordial Founder</span>`;
  }
  parentSection.appendChild(parentChips);
  lineageContainer.appendChild(parentSection);

  const childSection = document.createElement('div');
  childSection.innerHTML = `<div class="lineage-group-label">Offspring (${children.length})</div>`;
  const childChips = document.createElement('div');
  childChips.className = 'lineage-chips';
  if (children.length === 0) {
    childChips.innerHTML = `<span class="hint-text">No mitosis divisions yet</span>`;
  } else {
    for (const kid of children) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `kin-chip ${kid.isDead ? 'deceased' : ''}`;
      chip.textContent = `#${kid.id} · G${kid.generation}${kid.isDead ? ' ✝' : ''}`;
      chip.addEventListener('click', () => selectCreature(kid, !kid.isDead));
      childChips.appendChild(chip);
    }
  }
  childSection.appendChild(childChips);
  lineageContainer.appendChild(childSection);
}

// --- Main Animation & Simulation Loop ---
let lastFrameTime = performance.now();
let uiSyncTimer = 0;

function tick(now) {
  const rawDt = Math.min(0.05, (now - lastFrameTime) / 1000);
  lastFrameTime = now;

  if (!isPaused) {
    const stepDt = 1 / 60;
    const steps = simSpeed;
    for (let s = 0; s < steps; s++) {
      world.step(stepDt);
    }
  }

  // Render high-DPI pond canvas
  renderer.render(rawDt, now * 0.001);

  // Render live neural network at full frame rate when inspecting a specimen
  if (activeTab === 'specimen' && selectedId != null) {
    const selected = world.getCreatureById(selectedId);
    if (selected) {
      brainViz.render(selected);
    }
  }

  // Throttle DOM updates (~6 Hz) to keep rendering butter-smooth
  uiSyncTimer += rawDt;
  if (uiSyncTimer >= 0.16) {
    uiSyncTimer = 0;
    updateEcosystemPanel();
    if (activeTab === 'specimen' && selectedId != null) {
      updateSpecimenPanel();
    }
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
