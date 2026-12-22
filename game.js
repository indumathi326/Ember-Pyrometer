(() => {
  'use strict';

  // Logical canvas resolution (16:9 single-screen arcade frame)
  const WIDTH = 960;
  const HEIGHT = 540;
  const HORIZON_Y = 356;

  // Walkable floor boundaries (keeps full sprite, head, boots, and probe inside screen)
  const FLOOR_BOUNDS = {
    minX: 118,
    maxX: 882,
    minY: 382,
    maxY: 506,
    spriteHalfW: 30,
  };

  // Solid elliptical collision footprint for the anvil oak stump
  const ANVIL_COLLIDER = {
    x: 766,
    y: 446,
    rx: 56,
    ry: 22,
  };

  // Interactive bellows geometry and trigger zone
  const BELLOWS = {
    nozzleX: 288,
    nozzleY: 296,
    pivotX: 432,
    pivotY: 282,
    backX: 590,
    handleX: 618,
    handleY: 312,
    interactX: 598,
    interactY: 392,
    interactRadius: 118,
  };

  // Forge firebox center (source of light, embers, and heat)
  const HEARTH = {
    centerX: 210,
    fireY: 308,
    leftX: 128,
    rightX: 292,
    topY: 218,
    baseY: 332,
  };

  // Game balance constants (Pyrometer °C scale)
  const TEMP_MIN = 160;
  const TEMP_MAX = 1400;
  const START_TEMP = 640;
  const TARGET_MIN = 820;
  const TARGET_MAX = 1120;
  const OVERHEAT_WARN = 1180;
  const FREEZE_WARN = 420;
  const STORAGE_KEY = 'ember_pyrometer_high_score_v1';
  const UNLOCK_STORAGE_KEY = 'ember_pyrometer_unlocked_level_v1';

  // Game states
  const MODE = {
    MENU: 'MENU',
    PLAYING: 'PLAYING',
    PAUSED: 'PAUSED',
    VICTORY: 'VICTORY',
    GAMEOVER: 'GAMEOVER',
  };

  // DOM references
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');
  const muteBtn = document.getElementById('btn-mute');
  const muteLabel = document.getElementById('mute-label');
  const pauseBtn = document.getElementById('btn-pause');
  const pauseLabel = document.getElementById('pause-label');

  // Victory overlay DOM references
  const victoryUI = {
    overlay: document.getElementById('victory-overlay'),
    badge: document.getElementById('victory-badge'),
    title: document.getElementById('victory-title'),
    message: document.getElementById('victory-message'),
    score: document.getElementById('victory-score'),
    best: document.getElementById('victory-best'),
    zones: document.getElementById('victory-zones'),
    time: document.getElementById('victory-time'),
    nextBtn: document.getElementById('btn-next-level'),
    nextLabel: document.getElementById('next-level-label'),
    replayBtn: document.getElementById('btn-replay'),
  };

  // Responsive HUD DOM references
  const hud = {
    level: document.getElementById('hud-level'),
    levelZones: document.getElementById('hud-level-zones'),
    playerStatus: document.getElementById('hud-player-status'),
    playerDot: document.getElementById('hud-player-dot'),
    playerZone: document.getElementById('hud-player-zone'),
    tempCard: document.getElementById('hud-temp-card'),
    coreTemp: document.getElementById('hud-core-temp'),
    tempState: document.getElementById('hud-temp-state'),
    forgeTemp: document.getElementById('hud-forge-temp'),
    score: document.getElementById('hud-score'),
    best: document.getElementById('hud-best'),
    stability: document.getElementById('hud-stability'),
    progressPct: document.getElementById('hud-progress-pct'),
    progressFill: document.getElementById('hud-progress-fill'),
    zoneName: document.getElementById('hud-zone-name'),
    objectiveBar: document.getElementById('objective-bar'),
    objective: document.getElementById('hud-objective'),
    lastSyncTime: -1,
  };
  const ZONES_PER_LEVEL = 2;

  // High-DPI scaling helper (keeps logical 960x540 crisp)
  function configureCanvasResolution() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = WIDTH * dpr;
    canvas.height = HEIGHT * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  configureCanvasResolution();
  window.addEventListener('resize', configureCanvasResolution);

  // Utility helpers
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));

  function seededRandom(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function loadHighScore() {
    try {
      const saved = parseInt(localStorage.getItem(STORAGE_KEY) || '0', 10);
      return Number.isFinite(saved) && saved > 0 ? saved : 0;
    } catch {
      return 0;
    }
  }

  function saveHighScore(score) {
    try {
      localStorage.setItem(STORAGE_KEY, String(Math.floor(score)));
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }

  function loadUnlockedLevel() {
    try {
      const saved = parseInt(localStorage.getItem(UNLOCK_STORAGE_KEY) || '1', 10);
      return Number.isFinite(saved) && saved >= 1 ? saved : 1;
    } catch {
      return 1;
    }
  }

  function saveUnlockedLevel(level) {
    try {
      localStorage.setItem(UNLOCK_STORAGE_KEY, String(Math.max(1, Math.floor(level))));
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }

  // Optional lightweight procedural Web Audio SFX
  const audio = {
    ctx: null,
    muted: false,
    unlocked: false,
    unlock() {
      if (this.unlocked) return;
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        if (this.ctx.state === 'suspended') this.ctx.resume();
        this.unlocked = true;
      } catch {
        // Ignore if audio unavailable
      }
    },
    playBellowsWhoosh(intensity = 1) {
      if (this.muted || !this.ctx) return;
      try {
        const now = this.ctx.currentTime;
        const duration = 0.24;
        const bufferSize = Math.floor(this.ctx.sampleRate * duration);
        const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
          data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
        }

        const noise = this.ctx.createBufferSource();
        noise.buffer = buffer;

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(220, now);
        filter.frequency.exponentialRampToValueAtTime(640, now + 0.08);
        filter.frequency.exponentialRampToValueAtTime(180, now + duration);
        filter.Q.value = 1.4;

        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.14 * intensity, now + 0.035);
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

        noise.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        noise.start(now);
      } catch {
        // Ignore playback errors
      }
    },
    playChime(freq = 520, duration = 0.16, vol = 0.07) {
      if (this.muted || !this.ctx) return;
      try {
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.18, now + duration);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(vol, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + duration + 0.02);
      } catch {
        // Ignore playback errors
      }
    },
    playEndTone(victory = false) {
      if (this.muted || !this.ctx) return;
      const base = victory ? 440 : 210;
      this.playChime(base, 0.22, 0.08);
      setTimeout(() => this.playChime(victory ? 660 : 155, 0.34, 0.08), 110);
    },
    playMatchSound(isCorrect) {
      if (this.muted || !this.ctx) return;
      try {
        const now = this.ctx.currentTime;
        if (isCorrect) {
          this.playChime(523.25, 0.16, 0.07);
          setTimeout(() => this.playChime(659.25, 0.2, 0.075), 65);
          setTimeout(() => this.playChime(783.99, 0.28, 0.07), 130);
        } else {
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(165, now);
          osc.frequency.linearRampToValueAtTime(118, now + 0.18);
          const filter = this.ctx.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.value = 520;
          gain.gain.setValueAtTime(0.001, now);
          gain.gain.linearRampToValueAtTime(0.07, now + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
          osc.connect(filter);
          filter.connect(gain);
          gain.connect(this.ctx.destination);
          osc.start(now);
          osc.stop(now + 0.24);
        }
      } catch {
        // Ignore playback errors
      }
    },
    playZoneComplete() {
      if (this.muted || !this.ctx) return;
      this.playChime(587.33, 0.16, 0.075);
      setTimeout(() => this.playChime(783.99, 0.18, 0.075), 90);
      setTimeout(() => this.playChime(1046.5, 0.34, 0.085), 185);
    },
    playGravityShift(step = 0) {
      if (this.muted || !this.ctx) return;
      try {
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        const base = 140 + (step % 4) * 28;
        osc.frequency.setValueAtTime(base, now);
        osc.frequency.exponentialRampToValueAtTime(base * 2.1, now + 0.22);
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 680;
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.085, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.34);
        this.playChime(330 + (step % 4) * 55, 0.24, 0.06);
      } catch {
        // Ignore playback errors
      }
    },
    playDraftWarning() {
      if (this.muted || !this.ctx) return;
      try {
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(196, now);
        osc.frequency.linearRampToValueAtTime(148, now + 0.22);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.06, now + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.32);
      } catch {
        // Ignore playback errors
      }
    },
    playDraftGust(dir = 1) {
      if (this.muted || !this.ctx) return;
      try {
        const now = this.ctx.currentTime;
        const dur = 0.72;
        const bufLen = Math.floor(this.ctx.sampleRate * dur);
        const buf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < bufLen; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.sin((i / bufLen) * Math.PI);
        }
        const noise = this.ctx.createBufferSource();
        noise.buffer = buf;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(dir > 0 ? 180 : 320, now);
        filter.frequency.exponentialRampToValueAtTime(dir > 0 ? 480 : 210, now + dur * 0.45);
        filter.frequency.exponentialRampToValueAtTime(140, now + dur);
        filter.Q.value = 1.8;
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.11, now + 0.14);
        gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
        noise.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        noise.start(now);
      } catch {
        // Ignore playback errors
      }
    },
  };

  // Input tracking
  const input = {
    keys: new Set(),
    justPressed: new Set(),
    pointerX: 0,
    pointerY: 0,
  };

  // Primary game state object
  const state = {
    mode: MODE.MENU,
    time: 0,
    elapsed: 0,
    level: 1,
    unlockedLevel: loadUnlockedLevel(),
    completedLevel: 0,
    score: 0,
    highScore: loadHighScore(),
    temperature: START_TEMP,
    targetMin: TARGET_MIN,
    targetMax: TARGET_MAX,
    stability: 100, // 0..100 furnace integrity
    inOptimalZone: false,
    failReason: '',
    screenShake: 0,
    flashAlpha: 0,
    bellows: {
      compression: 0, // 0 = expanded, 1 = fully compressed
      velocity: 0,
      cooldown: 0,
      pumpCount: 0,
      airPulse: 0,
    },
    pyrometer: createPyrometerState(),
    kiln: createKilnZoneState(0),
    physics: createPhysicsState(1),
    draft: createDraftState(1),
    tutorial: createTutorialState(),
    player: {
      x: 590,
      y: 422,
      vx: 0,
      vy: 0,
      facing: -1, // -1 left toward forge, +1 right
      visualFacing: -1, // smoothly interpolated horizontal flip for crisp turns
      speedX: 255,
      speedY: 146,
      sprintMultiplier: 1.42,
      accelRate: 14.5,
      decelRate: 12.0,
      walkPhase: 0,
      walkBlend: 0, // 0 = idle stance, 1 = full stride
      breathPhase: 0,
      sprintRatio: 0,
      pumpAnim: 0, // 0..1 visual arm/body pump lunge
      animState: 'idle', // 'idle' | 'walk' | 'run' | 'pump'
      blinkTimer: 2.8,
      isBlinking: false,
      nearBellows: true,
      stepDustTimer: 0,
      stepSide: 1,
      moveTarget: null, // optional click-to-walk destination {x, y}
    },
    embers: [],
    smoke: [],
    dustMotes: [],
    airStream: [],
    floorDust: [],
    nodeSparks: [],
  };

  // Initialize ambient particles
  function seedAmbientParticles() {
    state.dustMotes = [];
    for (let i = 0; i < 36; i++) {
      state.dustMotes.push({
        x: Math.random() * WIDTH,
        y: 65 + Math.random() * (HEIGHT - 120),
        r: 0.9 + Math.random() * 1.9,
        vx: -8 + Math.random() * 16,
        vy: -12 - Math.random() * 14,
        alpha: 0.12 + Math.random() * 0.28,
        phase: Math.random() * Math.PI * 2,
      });
    }
    state.embers = [];
    for (let i = 0; i < 18; i++) {
      spawnEmber(true);
    }
    state.smoke = [];
    for (let i = 0; i < 10; i++) {
      spawnSmoke(true);
    }
  }

  function spawnEmber(randomHeight = false, burst = false) {
    const heatNorm = clamp((state.temperature - TEMP_MIN) / (TEMP_MAX - TEMP_MIN), 0, 1);
    state.embers.push({
      x: HEARTH.leftX + 18 + Math.random() * (HEARTH.rightX - HEARTH.leftX - 36),
      y: randomHeight ? HEARTH.topY + Math.random() * 100 : HEARTH.fireY - 4 - Math.random() * 10,
      vx: (Math.random() - 0.5) * (burst ? 110 : 42) - (burst ? 18 : 0),
      vy: -(burst ? 95 + Math.random() * 140 : 28 + Math.random() * (55 + heatNorm * 75)),
      size: burst ? 2.1 + Math.random() * 2.8 : 1.3 + Math.random() * 2.2,
      life: 0,
      maxLife: burst ? 0.55 + Math.random() * 0.75 : 0.8 + Math.random() * 1.4,
      hueShift: Math.random(),
    });
  }

  function spawnSmoke(randomY = false) {
    state.smoke.push({
      x: HEARTH.centerX + (Math.random() - 0.5) * 90,
      y: randomY ? 120 + Math.random() * 170 : HEARTH.fireY - 22,
      vx: (Math.random() - 0.5) * 14,
      vy: -(24 + Math.random() * 22),
      r: 14 + Math.random() * 16,
      growth: 16 + Math.random() * 14,
      life: 0,
      maxLife: 2.0 + Math.random() * 1.5,
      alpha: 0.14 + Math.random() * 0.12,
    });
  }

  function spawnAirPuff() {
    for (let i = 0; i < 12; i++) {
      state.airStream.push({
        x: BELLOWS.nozzleX + 8,
        y: BELLOWS.nozzleY + (Math.random() - 0.5) * 10,
        vx: -(170 + Math.random() * 130),
        vy: (Math.random() - 0.5) * 44 + 18,
        r: 2.5 + Math.random() * 3.8,
        life: 0,
        maxLife: 0.25 + Math.random() * 0.2,
      });
    }
  }

  function spawnFloorDust(x, y, dir) {
    state.floorDust.push({
      x: x - dir * 8,
      y: y + 1,
      vx: -dir * (14 + Math.random() * 22),
      vy: -(6 + Math.random() * 12),
      r: 2.5 + Math.random() * 3.2,
      life: 0,
      maxLife: 0.35 + Math.random() * 0.2,
    });
  }

  // Secondary glowing annealing kiln center (right-mid background)
  const KILN = {
    x: 682,
    y: 232,
    w: 128,
    h: 132,
    mouthX: 746,
    mouthY: 318,
  };

  // Selectable high-temperature optical filament colors for the two-node pyrometer
  const FILAMENT_COLORS = [
    { name: 'AMBER', hex: '#ff9c2e', glow: '#ffd67d', rgb: '255, 156, 46', freq: 523.25 },
    { name: 'CRIMSON', hex: '#ff3d33', glow: '#ff9885', rgb: '255, 61, 51', freq: 440.0 },
    { name: 'COBALT', hex: '#33b5ff', glow: '#a3e3ff', rgb: '51, 181, 255', freq: 659.25 },
    { name: 'VERDANT', hex: '#3de88c', glow: '#a3ffd0', rgb: '61, 232, 140', freq: 587.33 },
  ];

  // Geometry for the two-node cinder-hearth filament mechanism & slab swatch trays
  const PYRO_NODE_RADIUS = 24;
  const SWATCH_RADIUS = 6.8;
  const SWATCH_SPACING = 17;

  // Phase 5 & 11: Kiln Zone recipes (Level 1 uses first 2; Level 2+ requires full 4-node sequence A→B→C→D)
  const KILN_ZONES = [
    { name: 'TEMPER', reqA: 0, reqB: 0, seq: [0, 0, 2, 3], minTemp: 740, maxTemp: 1020 },
    { name: 'ANNEAL', reqA: 2, reqB: 3, seq: [2, 3, 0, 1], minTemp: 800, maxTemp: 1080 },
    { name: 'FORGE', reqA: 1, reqB: 0, seq: [1, 0, 1, 2], minTemp: 880, maxTemp: 1160 },
    { name: 'QUENCH', reqA: 3, reqB: 2, seq: [3, 2, 3, 0], minTemp: 680, maxTemp: 960 },
    { name: 'SCORCH', reqA: 1, reqB: 1, seq: [1, 1, 0, 3], minTemp: 920, maxTemp: 1180 },
  ];

  // Phase 6: Kiln Core Temperature thresholds & fragile core melting limit (°C)
  const KILN_TEMP = {
    MIN: 280,
    DANGER_LOW: 420,
    SAFE_LOW: 560,
    SAFE_MID: 700,
    SAFE_HIGH: 860,
    DANGER_HIGH: 960,
    MELT: 1100,
    START: 680,
  };

  // Phase 9: Level 1 onboarding physics & gentle balancing (normal gravity, no active charcoal drafts)
  const LEVEL_1_CONFIG = {
    gravityScale: 1.0,
    charcoalDrafts: false,
    draftWindX: 0,
    coreHeatRateScale: 0.44, // gentler core buildup while learning two-node matching
    furnaceCoolingScale: 0.72, // easier hearth temperature control
    regulationRateScale: 1.25, // smooth, encouraging first-zone progress
  };

  // Phase 12: 90° clockwise gravity orientations (screen coords: +x right, +y down)
  // Rotating (x, y) by +90° clockwise yields (-y, x)
  const ACTIONS_PER_GRAVITY_SHIFT = 5;
  const GRAVITY_DIRS = [
    { step: 0, angleDeg: 0, label: 'DOWN', arrow: '↓', gx: 0, gy: 1 },
    { step: 1, angleDeg: 90, label: 'LEFT', arrow: '←', gx: -1, gy: 0 },
    { step: 2, angleDeg: 180, label: 'UP', arrow: '↑', gx: 0, gy: -1 },
    { step: 3, angleDeg: 270, label: 'RIGHT', arrow: '→', gx: 1, gy: 0 },
  ];

  function createPhysicsState(level = 1) {
    const isLevel1 = level === 1;
    const draftStrength = isLevel1 ? 0 : Math.min(28, 12 + (level - 2) * 6);
    return {
      gravityScale: isLevel1 ? LEVEL_1_CONFIG.gravityScale : 1.0,
      gravityStep: 0, // 0=DOWN(0°), 1=LEFT(90°), 2=UP(180°), 3=RIGHT(270°)
      gravityAngleDeg: 0,
      visualGravityAngle: 0, // smoothly interpolated angle (radians)
      gx: 0,
      gy: 1,
      gravityLabel: 'DOWN (0°)',
      gravityArrow: '↓',
      actionCount: 0, // actions since last rotation (0..4)
      totalActions: 0,
      rotationCount: 0,
      rotateFlash: 0,
      rotateBannerText: '',
      charcoalDrafts: !isLevel1,
      draftWindX: draftStrength,
      draftLabel: isLevel1 ? 'OFF' : 'LIGHT',
    };
  }

  function rotateVectorCW90(vx, vy, steps) {
    const s = ((steps % 4) + 4) % 4;
    if (s === 0) return { x: vx, y: vy };
    if (s === 1) return { x: -vy, y: vx };
    if (s === 2) return { x: -vx, y: -vy };
    return { x: vy, y: -vx };
  }

  function rotateGravityClockwise() {
    const ph = state.physics;
    const nextStep = (ph.gravityStep + 1) % 4;
    const dir = GRAVITY_DIRS[nextStep];
    ph.gravityStep = nextStep;
    ph.gravityAngleDeg = dir.angleDeg;
    ph.gx = dir.gx;
    ph.gy = dir.gy;
    ph.gravityLabel = `${dir.label} (${dir.angleDeg}°)`;
    ph.gravityArrow = dir.arrow;
    ph.rotationCount += 1;
    ph.rotateFlash = 1.0;
    ph.rotateBannerText = `GRAVITY SHIFT 90° CW → ${dir.arrow} ${dir.label} (${dir.angleDeg}°)`;

    // Kick up dust/sparks & gentle impulse to sell the 90° shift physically
    state.screenShake = Math.min(9, state.screenShake + 5.2);
    state.flashAlpha = Math.max(state.flashAlpha, 0.14);
    for (let i = 0; i < 12; i++) {
      state.nodeSparks.push({
        x: state.player.x + (Math.random() - 0.5) * 38,
        y: state.player.y - 26 + (Math.random() - 0.5) * 28,
        vx: dir.gx * (45 + Math.random() * 55) + (Math.random() - 0.5) * 36,
        vy: dir.gy * (45 + Math.random() * 55) + (Math.random() - 0.5) * 36,
        r: 1.6 + Math.random() * 2.0,
        life: 0,
        maxLife: 0.4 + Math.random() * 0.35,
        color: '#9ee8ff',
      });
    }
    // Re-verify player boundaries immediately after orientation change
    resolvePlayerBounds(state.player);
    audio.playGravityShift(nextStep);
    showKilnFeedback(`GRAVITY → ${dir.label} (${dir.angleDeg}°)`, '#8be2ff', 1.7);
  }

  function registerPlayerAction(actionName = 'ACTION') {
    if (state.mode !== MODE.PLAYING) return;
    const ph = state.physics;
    ph.totalActions += 1;
    ph.actionCount += 1;
    if (ph.actionCount >= ACTIONS_PER_GRAVITY_SHIFT) {
      ph.actionCount = 0;
      rotateGravityClockwise();
    }
    void actionName;
  }

  function createDraftState(level = 1) {
    return {
      enabled: level >= 2,
      phase: 'IDLE', // 'IDLE' | 'WARNING' | 'ACTIVE' | 'COOLDOWN'
      timer: level >= 2 ? Math.max(2.6, 5.2 - (level - 2) * 0.45) : 0,
      duration: 2.2,
      dir: Math.random() < 0.5 ? 1 : -1, // +1 left→right, -1 right→left
      strength: 0, // 0..1 smooth gust intensity envelope
      pushSpeed: 118 + Math.max(0, level - 2) * 24,
      turbulencePhase: 0,
      particles: [],
      count: 0,
    };
  }

  function createTutorialState() {
    return {
      active: true,
      dismissed: false,
      completed: false,
      step: 1, // 1=Match Node B, 2=Pump Bellows, 3=Regulate TEMPER, 4=Complete ANNEAL
      pumpedDuringStep: false,
      stepFlash: 0,
    };
  }

  function createKilnZoneState(zoneIndex = 0) {
    const z = KILN_ZONES[zoneIndex % KILN_ZONES.length];
    return {
      zoneIndex: zoneIndex % KILN_ZONES.length,
      name: z.name,
      reqA: z.reqA,
      reqB: z.reqB,
      reqSeq: z.seq.slice(0, 2),
      regulation: 0, // 0..100 progress toward regulating current kiln zone
      zonesCompleted: 0,
      matchStatus: 'wrong', // 'matched' | 'partial' | 'wrong'
      nodeMatches: [false, false, false, false],
      matchedCount: 0,
      nodeAMatch: false,
      nodeBMatch: false,
      isSwapped: false,
      isOrderWrong: false,
      matchFlash: 0,
      mismatchFlash: 0,
      buzzTimer: 0,
      zoneCompleteFlash: 0,
      feedbackText: '',
      feedbackColor: '#ffe066',
      feedbackTimer: 0,
      signalPhase: 0,
      driftPenaltyAccum: 0,
      // Phase 6 fragile core thermal state
      coreTemp: KILN_TEMP.START,
      peakCoreTemp: KILN_TEMP.START,
      coreIntegrity: 100, // 0..100 integrity outside safe band
      tempState: 'SAFE', // 'COLD' | 'COOL' | 'SAFE' | 'DANGER' | 'CRITICAL'
      tempDeltaFlash: 0,
      tempDeltaText: '',
      tempDeltaColor: '#7dffb2',
      meltWarnPulse: 0,
    };
  }

  function createPyrometerState(nodeCount = 2) {
    const isQuad = nodeCount >= 4;
    if (isQuad) {
      return {
        nodeCount: 4,
        activeNode: 0,
        hoveredNode: -1,
        hoveredSwatch: null,
        resonance: false,
        resonancePulse: 0,
        nodes: [
          {
            id: 'A',
            keyHint: '1',
            x: 112,
            y: 278,
            trayX: 90,
            trayY: 326,
            trayW: 114,
            trayH: 25,
            swatchStartX: 138,
            swatchY: 338.5,
            colorIndex: 0,
            pulse: 0,
          },
          {
            id: 'B',
            keyHint: '2',
            x: 177,
            y: 278,
            trayX: 216,
            trayY: 326,
            trayW: 114,
            trayH: 25,
            swatchStartX: 264,
            swatchY: 338.5,
            colorIndex: 2,
            pulse: 0,
          },
          {
            id: 'C',
            keyHint: '3',
            x: 243,
            y: 278,
            trayX: 90,
            trayY: 355,
            trayW: 114,
            trayH: 25,
            swatchStartX: 138,
            swatchY: 367.5,
            colorIndex: 1,
            pulse: 0,
          },
          {
            id: 'D',
            keyHint: '4',
            x: 308,
            y: 278,
            trayX: 216,
            trayY: 355,
            trayW: 114,
            trayH: 25,
            swatchStartX: 264,
            swatchY: 367.5,
            colorIndex: 3,
            pulse: 0,
          },
        ],
      };
    }
    return {
      nodeCount: 2,
      activeNode: 0, // 0 = Node A, 1 = Node B
      hoveredNode: -1,
      hoveredSwatch: null, // { nodeIndex, colorIndex }
      resonance: false,
      resonancePulse: 0,
      nodes: [
        {
          id: 'A',
          keyHint: '1',
          x: 158,
          y: 280,
          trayX: 90,
          trayY: 334,
          trayW: 106,
          trayH: 30,
          swatchStartX: 132,
          swatchY: 349,
          colorIndex: 0, // Amber default
          pulse: 0,
        },
        {
          id: 'B',
          keyHint: '2',
          x: 262,
          y: 280,
          trayX: 224,
          trayY: 334,
          trayW: 106,
          trayH: 30,
          swatchStartX: 266,
          swatchY: 349,
          colorIndex: 2, // Cobalt default (contrasting initial colors)
          pulse: 0,
        },
      ],
    };
  }

  // Pre-rendered static dark-industrial blacksmith bellows room background
  const bgCanvas = document.createElement('canvas');
  bgCanvas.width = WIDTH;
  bgCanvas.height = HEIGHT;
  const bgCtx = bgCanvas.getContext('2d');

  function buildWorkshopBackground() {
    const g = bgCtx;
    const rand = seededRandom(40219);

    // 1. Deep dark-industrial charcoal-soot wall gradient
    const wallGrad = g.createLinearGradient(0, 0, 0, HORIZON_Y);
    wallGrad.addColorStop(0, '#090707');
    wallGrad.addColorStop(0.28, '#141111');
    wallGrad.addColorStop(0.72, '#1d1716');
    wallGrad.addColorStop(1, '#171211');
    g.fillStyle = wallGrad;
    g.fillRect(0, 0, WIDTH, HORIZON_Y);

    // 2. Staggered soot-darkened slate masonry blocks
    const rows = 13;
    const rowH = HORIZON_Y / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rowH;
      const offset = r % 2 === 0 ? 0 : -28;
      let x = offset;
      while (x < WIDTH) {
        const w = 48 + Math.floor(rand() * 34);
        const shade = Math.floor(rand() * 14) - 7;
        const soot = Math.max(0, 1 - r / 5) * 10;
        const red = clamp(32 + shade - soot, 14, 52);
        const green = clamp(27 + Math.floor(shade * 0.85) - soot, 12, 44);
        const blue = clamp(26 + Math.floor(shade * 0.85) - soot, 12, 42);

        g.fillStyle = `rgb(${red}, ${green}, ${blue})`;
        roundRectPath(g, x + 2, y + 2, w - 4, rowH - 4, 2);
        g.fill();

        // Subtle cool-slate top bevel & dark mortar bottom
        g.fillStyle = 'rgba(200, 185, 175, 0.032)';
        g.fillRect(x + 4, y + 3, w - 8, 1.5);
        g.fillStyle = 'rgba(0, 0, 0, 0.36)';
        g.fillRect(x + 4, y + rowH - 4, w - 8, 2);

        // Occasional weathered crack
        if (rand() < 0.2) {
          g.strokeStyle = 'rgba(0, 0, 0, 0.42)';
          g.lineWidth = 1;
          g.beginPath();
          const cx = x + 10 + rand() * (w - 20);
          const cy = y + 6 + rand() * (rowH - 12);
          g.moveTo(cx, cy);
          g.lineTo(cx + (rand() - 0.5) * 14, cy + 5 + rand() * 8);
          g.stroke();
        }
        x += w;
      }
    }

    // 3. Riveted dark steel wall wainscoting panels behind lower machinery
    g.fillStyle = '#151313';
    g.fillRect(0, HORIZON_Y - 76, WIDTH, 76);
    g.strokeStyle = '#292322';
    g.lineWidth = 2;
    for (let px = 0; px < WIDTH; px += 64) {
      g.strokeRect(px + 2, HORIZON_Y - 74, 60, 70);
      g.fillStyle = '#38302e';
      g.beginPath();
      g.arc(px + 8, HORIZON_Y - 68, 1.6, 0, Math.PI * 2);
      g.arc(px + 56, HORIZON_Y - 68, 1.6, 0, Math.PI * 2);
      g.fill();
    }

    // 4. Cool slate-blue industrial barred factory vent (contrasts orange forge glow)
    g.save();
    g.fillStyle = '#09090b';
    roundRectPath(g, 838, 76, 70, 78, 8);
    g.fill();
    const ventGrad = g.createLinearGradient(838, 76, 838, 154);
    ventGrad.addColorStop(0, '#223142');
    ventGrad.addColorStop(1, '#10161e');
    g.fillStyle = ventGrad;
    roundRectPath(g, 844, 82, 58, 66, 6);
    g.fill();
    g.fillStyle = '#1b1919';
    for (let i = 0; i < 4; i++) {
      g.fillRect(842, 92 + i * 14, 62, 3.5);
    }
    for (let i = 0; i < 2; i++) {
      g.fillRect(862 + i * 22, 80, 4, 70);
    }
    g.strokeStyle = '#332f2e';
    g.lineWidth = 4;
    roundRectPath(g, 838, 76, 70, 78, 8);
    g.stroke();
    g.restore();

    // 5. Overhead steel girder roof beam & bolted rafters
    g.fillStyle = '#0d0b0b';
    g.fillRect(0, 0, WIDTH, 34);
    const girderGrad = g.createLinearGradient(0, 32, 0, 62);
    girderGrad.addColorStop(0, '#3a3432');
    girderGrad.addColorStop(0.2, '#211d1c');
    girderGrad.addColorStop(0.82, '#1a1616');
    girderGrad.addColorStop(1, '#332c29');
    g.fillStyle = girderGrad;
    g.fillRect(0, 32, WIDTH, 30);
    // Steel girder rivets
    g.fillStyle = '#534945';
    for (let rx = 20; rx < WIDTH; rx += 36) {
      g.beginPath();
      g.arc(rx, 38, 1.5, 0, Math.PI * 2);
      g.arc(rx, 56, 1.5, 0, Math.PI * 2);
      g.fill();
    }

    // Diagonal steel roof truss braces
    g.strokeStyle = '#231f1e';
    g.lineWidth = 6;
    for (const rx of [90, 310, 520, 740]) {
      g.beginPath();
      g.moveTo(rx, 0);
      g.lineTo(rx + 42, 34);
      g.moveTo(rx + 42, 0);
      g.lineTo(rx, 34);
      g.stroke();
    }

    // Vertical riveted steel I-beam structural columns
    for (const px of [12, 342, 620, 924]) {
      const colGrad = g.createLinearGradient(px, 0, px + 24, 0);
      colGrad.addColorStop(0, '#141111');
      colGrad.addColorStop(0.22, '#3a3331');
      colGrad.addColorStop(0.55, '#201c1b');
      colGrad.addColorStop(0.85, '#352e2c');
      colGrad.addColorStop(1, '#120f0f');
      g.fillStyle = colGrad;
      g.fillRect(px, 56, 24, HORIZON_Y - 54);
      // Bolted flange rivets
      g.fillStyle = '#544a46';
      for (let ry = 80; ry < HORIZON_Y - 12; ry += 40) {
        g.beginPath();
        g.arc(px + 5, ry, 1.5, 0, Math.PI * 2);
        g.arc(px + 19, ry, 1.5, 0, Math.PI * 2);
        g.fill();
      }
    }

    // 6. Dark industrial steel/concrete & worn flagstone floor
    const floorGrad = g.createLinearGradient(0, HORIZON_Y, 0, HEIGHT);
    floorGrad.addColorStop(0, '#1f1917');
    floorGrad.addColorStop(0.42, '#171312');
    floorGrad.addColorStop(1, '#0d0a09');
    g.fillStyle = floorGrad;
    g.fillRect(0, HORIZON_Y, WIDTH, HEIGHT - HORIZON_Y);

    const floorRows = 6;
    let fy = HORIZON_Y;
    for (let r = 0; r < floorRows; r++) {
      const rowHeight = 22 + r * 7.2;
      let fx = -20 + (r % 2) * 32;
      while (fx < WIDTH + 40) {
        const fw = 70 + r * 14 + Math.floor(rand() * 34);
        const shade = Math.floor(rand() * 12) - 6;
        const fr = clamp(32 + shade - r * 2.2, 14, 46);
        const fg = clamp(27 + shade - r * 2.0, 12, 39);
        const fb = clamp(26 + shade - r * 1.8, 12, 37);
        g.fillStyle = `rgb(${fr}, ${fg}, ${fb})`;
        roundRectPath(g, fx + 2, fy + 2, fw - 4, rowHeight - 3, 3);
        g.fill();

        g.fillStyle = 'rgba(255, 190, 140, 0.032)';
        g.fillRect(fx + 5, fy + 3, fw - 10, 1.5);
        g.fillStyle = 'rgba(0, 0, 0, 0.42)';
        g.fillRect(fx + 4, fy + rowHeight - 4, fw - 8, 2);
        fx += fw;
      }
      fy += rowHeight;
    }

    // Subtle bolted steel expansion seam strips across floor
    g.fillStyle = '#24201f';
    g.fillRect(360, HORIZON_Y, 6, HEIGHT - HORIZON_Y);
    g.fillRect(664, HORIZON_Y, 6, HEIGHT - HORIZON_Y);
    g.fillStyle = '#473e3a';
    for (let sy = HORIZON_Y + 20; sy < HEIGHT; sy += 34) {
      g.beginPath();
      g.arc(363, sy, 1.3, 0, Math.PI * 2);
      g.arc(667, sy, 1.3, 0, Math.PI * 2);
      g.fill();
    }

    // Ash scatter patch near furnace grate
    const ashGrad = g.createRadialGradient(210, 396, 12, 210, 400, 130);
    ashGrad.addColorStop(0, 'rgba(64, 52, 46, 0.36)');
    ashGrad.addColorStop(0.65, 'rgba(42, 34, 30, 0.16)');
    ashGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = ashGrad;
    g.beginPath();
    g.ellipse(210, 400, 134, 38, 0, 0, Math.PI * 2);
    g.fill();

    // Baseboard shadow seam along wall/floor horizon
    const seamGrad = g.createLinearGradient(0, HORIZON_Y - 12, 0, HORIZON_Y + 22);
    seamGrad.addColorStop(0, 'rgba(0,0,0,0)');
    seamGrad.addColorStop(0.55, 'rgba(0,0,0,0.58)');
    seamGrad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = seamGrad;
    g.fillRect(0, HORIZON_Y - 12, WIDTH, 34);

    // 7. Industrial Pipe Network, Exhaust Flues & Valves (behind furnace/kiln/catwalk)
    drawIndustrialPipes(g);

    // 8. Heavy Metal Platforms, Catwalk Grating, Railings, Ladder & Floor Grate
    drawMetalPlatforms(g);

    // 9. Compact Wall Tool Rack (tucked neatly above bellows on mid-wall)
    drawToolRack(g, 396, 198);

    // 10. Riveted Cast-Iron & Firebrick Industrial Furnace (Left-Center)
    drawForgeStructure(g);

    // 11. Steel A-frame support behind giant leather bellows
    drawBellowsFrameBack(g);

    // 12. Glowing Domed Annealing Kiln (Right-Center-Back)
    drawKilnStructure(g);

    // 13. Gunmetal Pyrometer Machine Cabinet (Right wall on metal plinth)
    drawPyrometerCabinetStatic(g);

    // 14. Left Industrial Quench Tank & Charcoal Bin (outside walk zone minX:118)
    drawQuenchingTrough(g, 16, 336);
    drawCharcoalCrate(g, 18, 394);
  }

  function drawIndustrialPipes(g) {
    // 1. Horizontal twin pressure pipes beneath upper catwalk
    const drawHorizontalPipe = (y, thickness, topColor, midColor, botColor, flanges) => {
      const grad = g.createLinearGradient(0, y, 0, y + thickness);
      grad.addColorStop(0, topColor);
      grad.addColorStop(0.35, midColor);
      grad.addColorStop(1, botColor);
      g.fillStyle = grad;
      g.fillRect(320, y, 608, thickness);
      g.fillStyle = 'rgba(255, 196, 136, 0.08)';
      g.fillRect(320, y + 1.5, 608, 1.5);
      for (const fx of flanges) {
        g.fillStyle = '#2c2725';
        g.fillRect(fx - 4, y - 3, 8, thickness + 6);
        g.fillStyle = '#5c504a';
        g.fillRect(fx - 2, y - 2, 2, thickness + 4);
      }
    };

    // Thick oxidized iron steam/air main pipe
    drawHorizontalPipe(188, 13, '#4c4440', '#2b2625', '#151212', [370, 494, 616, 756, 876]);
    // Smaller brushed copper/brass pressure return pipe
    drawHorizontalPipe(207, 7, '#a8743d', '#6d4522', '#2f1b0d', [420, 560, 690, 822]);

    // 2. Curved heavy overhead exhaust flue duct joining Furnace & Kiln to ceiling
    g.fillStyle = '#262221';
    g.fillRect(284, 62, 540, 26);
    const ductGrad = g.createLinearGradient(0, 62, 0, 88);
    ductGrad.addColorStop(0, '#443c39');
    ductGrad.addColorStop(0.45, '#252020');
    ductGrad.addColorStop(1, '#131010');
    g.fillStyle = ductGrad;
    g.fillRect(284, 62, 540, 26);
    // Duct bolted collar bands
    for (const dx of [340, 470, 600, 742]) {
      g.fillStyle = '#1b1716';
      g.fillRect(dx, 59, 9, 32);
      g.fillStyle = '#5e524b';
      g.fillRect(dx + 2, 61, 2, 28);
    }

    // 3. Vertical iron flue stack rising from Domed Kiln dome into exhaust duct
    const kFlueX = KILN.x + KILN.w * 0.5 - 16;
    const kfGrad = g.createLinearGradient(kFlueX, 0, kFlueX + 32, 0);
    kfGrad.addColorStop(0, '#181414');
    kfGrad.addColorStop(0.35, '#463d39');
    kfGrad.addColorStop(0.7, '#272221');
    kfGrad.addColorStop(1, '#120f0f');
    g.fillStyle = kfGrad;
    g.fillRect(kFlueX, 82, 32, KILN.y - 72);
    // Kiln flue collar rings
    g.fillStyle = '#1f1a19';
    g.fillRect(kFlueX - 4, 118, 40, 7);
    g.fillRect(kFlueX - 4, 198, 40, 7);

    // 4. Vertical iron drop pipe feeding compressed air beside bellows & wall
    const dpGrad = g.createLinearGradient(352, 0, 364, 0);
    dpGrad.addColorStop(0, '#1b1716');
    dpGrad.addColorStop(0.4, '#4d443f');
    dpGrad.addColorStop(1, '#191514');
    g.fillStyle = dpGrad;
    g.fillRect(352, 188, 12, 106);

    // 5. Copper thermocouple conduit running from Kiln & Furnace across wall into Pyrometer Machine
    g.strokeStyle = '#996534';
    g.lineWidth = 4;
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(312, 240);
    g.lineTo(312, 219);
    g.lineTo(848, 219);
    g.lineTo(848, 244);
    g.stroke();
    g.strokeStyle = '#e0a968';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(312, 218);
    g.lineTo(848, 218);
    g.stroke();

    // 6. Cast-iron red/brass pressure valve handwheels
    const drawValveWheel = (vx, vy, r, color) => {
      // Stem
      g.fillStyle = '#2d2624';
      g.fillRect(vx - 3, vy - r - 2, 6, 10);
      // Outer ring
      g.strokeStyle = color;
      g.lineWidth = 4;
      g.beginPath();
      g.arc(vx, vy, r, 0, Math.PI * 2);
      g.stroke();
      // Spokes
      g.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + 0.4;
        g.beginPath();
        g.moveTo(vx + Math.cos(a) * r, vy + Math.sin(a) * r);
        g.lineTo(vx - Math.cos(a) * r, vy - Math.sin(a) * r);
        g.stroke();
      }
      // Hub nut
      g.fillStyle = '#d3a556';
      g.beginPath();
      g.arc(vx, vy, 3, 0, Math.PI * 2);
      g.fill();
    };
    drawValveWheel(358, 194, 11, '#8c3123');
    drawValveWheel(690, 210, 9, '#b87c32');
    drawValveWheel(822, 194, 10, '#8c3123');

    // 7. Pipe wall mounting clamp brackets
    g.fillStyle = '#231e1d';
    for (const bx of [456, 594, 728, 868]) {
      g.fillRect(bx, 184, 6, 36);
    }
  }

  function drawMetalPlatforms(g) {
    // 1. Upper Steel Catwalk Platform spanning across back wall (behind bellows & kiln flue)
    const platX = 334;
    const platY = 162;
    const platW = 594;
    const platH = 18;

    // Angled steel truss support brackets beneath catwalk
    g.strokeStyle = '#2c2625';
    g.lineWidth = 6;
    for (const bx of [372, 628, 892]) {
      g.beginPath();
      g.moveTo(bx, platY + platH);
      g.lineTo(bx - 18, platY + platH + 26);
      g.stroke();
    }

    // Steel I-beam deck edge
    const deckGrad = g.createLinearGradient(0, platY, 0, platY + platH);
    deckGrad.addColorStop(0, '#4a423e');
    deckGrad.addColorStop(0.28, '#2b2524');
    deckGrad.addColorStop(0.8, '#1a1615');
    deckGrad.addColorStop(1, '#3b322e');
    g.fillStyle = deckGrad;
    g.fillRect(platX, platY, platW, platH);

    // Perforated diamond-grate slots along deck face
    g.fillStyle = '#110e0d';
    for (let gx = platX + 8; gx < platX + platW - 10; gx += 14) {
      g.fillRect(gx, platY + 5, 8, 7);
    }
    // Warm ember highlight sheen along bottom edge of steel catwalk
    g.fillStyle = 'rgba(255, 134, 48, 0.2)';
    g.fillRect(platX, platY + platH - 2, platW, 2);

    // Deck flange rivets
    g.fillStyle = '#6c5f57';
    for (let rx = platX + 14; rx < platX + platW - 8; rx += 32) {
      g.beginPath();
      g.arc(rx, platY + 3, 1.3, 0, Math.PI * 2);
      g.arc(rx, platY + 15, 1.3, 0, Math.PI * 2);
      g.fill();
    }

    // Catwalk steel safety railings & balusters
    const railTopY = platY - 34;
    const railMidY = platY - 17;
    g.strokeStyle = '#3d3633';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(platX + 2, railTopY);
    g.lineTo(platX + platW - 2, railTopY);
    g.moveTo(platX + 2, railMidY);
    g.lineTo(platX + platW - 2, railMidY);
    g.stroke();

    // Subtle top rail metallic highlight
    g.strokeStyle = 'rgba(255, 210, 170, 0.14)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(platX + 2, railTopY - 1);
    g.lineTo(platX + platW - 2, railTopY - 1);
    g.stroke();

    // Vertical railing stanchions
    g.fillStyle = '#2d2726';
    for (let sx = platX + 8; sx <= platX + platW - 6; sx += 58) {
      g.fillRect(sx, railTopY - 1, 4, 36);
    }

    // 2. Industrial Steel Access Ladder descending from catwalk to floor (between bellows & kiln)
    const ladX = 640;
    const ladW = 28;
    const ladTop = platY + 6;
    const ladBot = HORIZON_Y + 4;
    // Shadow behind ladder
    g.fillStyle = 'rgba(0, 0, 0, 0.48)';
    g.fillRect(ladX + 4, ladTop, ladW, ladBot - ladTop);
    // Steel side rails
    g.fillStyle = '#3d3533';
    g.fillRect(ladX, ladTop, 4.5, ladBot - ladTop);
    g.fillRect(ladX + ladW, ladTop, 4.5, ladBot - ladTop);
    // Rungs
    for (let ry = ladTop + 14; ry < ladBot - 8; ry += 20) {
      g.fillStyle = '#4e4440';
      g.fillRect(ladX + 4, ry, ladW - 4, 3.5);
      g.fillStyle = 'rgba(255, 160, 84, 0.16)';
      g.fillRect(ladX + 4, ry + 2.5, ladW - 4, 1);
    }

    // 3. Raised Steel Platform Plinth under Pyrometer Machine Cabinet (right wall)
    const plX = 816;
    const plY = 348;
    const plW = 108;
    const plH = 18;
    g.fillStyle = '#2a2423';
    g.fillRect(plX, plY, plW, plH);
    g.fillStyle = '#433a36';
    g.fillRect(plX, plY, plW, 4);
    g.fillStyle = '#141110';
    for (let gx = plX + 8; gx < plX + plW - 8; gx += 12) {
      g.fillRect(gx, plY + 7, 6, 7);
    }
    // Hazard-stripe amber/black edge corner trim
    g.save();
    g.beginPath();
    g.rect(plX, plY + 14, plW, 4);
    g.clip();
    g.fillStyle = '#9e6022';
    for (let hx = plX - 6; hx < plX + plW + 10; hx += 14) {
      g.beginPath();
      g.moveTo(hx, plY + 18);
      g.lineTo(hx + 7, plY + 14);
      g.lineTo(hx + 14, plY + 14);
      g.lineTo(hx + 7, plY + 18);
      g.closePath();
      g.fill();
    }
    g.restore();

    // 4. Embedded Steel Floor Grate directly in front of the furnace hearth
    const fgX = 128;
    const fgY = 374;
    const fgW = 166;
    const fgH = 26;
    g.fillStyle = '#120906';
    roundRectPath(g, fgX, fgY, fgW, fgH, 3);
    g.fill();
    g.strokeStyle = '#38302d';
    g.lineWidth = 3;
    g.stroke();
    // Iron grate bars
    g.fillStyle = '#2a2423';
    for (let bx = fgX + 12; bx < fgX + fgW - 6; bx += 12) {
      g.fillRect(bx, fgY + 2, 4, fgH - 4);
    }
    g.fillRect(fgX + 2, fgY + 11, fgW - 4, 3);
  }

  function drawKilnStructure(g) {
    const { x, y, w, h } = KILN;
    const cx = x + w * 0.5;
    const domeR = w * 0.5;

    // Ground contact shadow
    g.fillStyle = 'rgba(0, 0, 0, 0.55)';
    g.beginPath();
    g.ellipse(cx, y + h + 4, w * 0.58, 13, 0, 0, Math.PI * 2);
    g.fill();

    // Heavy stone base plinth
    g.fillStyle = '#2a2220';
    roundRectPath(g, x - 6, y + h - 18, w + 12, 22, 3);
    g.fill();

    // Curved refractory-brick domed kiln body
    const bodyGrad = g.createLinearGradient(x, y, x + w, y);
    bodyGrad.addColorStop(0, '#291e1a');
    bodyGrad.addColorStop(0.45, '#47332b');
    bodyGrad.addColorStop(1, '#231815');
    g.fillStyle = bodyGrad;
    g.beginPath();
    g.moveTo(x, y + h - 16);
    g.lineTo(x, y + 36);
    g.arc(cx, y + 36, domeR, Math.PI, 0, false);
    g.lineTo(x + w, y + h - 16);
    g.closePath();
    g.fill();

    // Subtle firebrick course seams
    g.strokeStyle = 'rgba(0, 0, 0, 0.36)';
    g.lineWidth = 1.6;
    for (let by = y + 38; by < y + h - 20; by += 18) {
      g.beginPath();
      g.moveTo(x + 2, by);
      g.lineTo(x + w - 2, by);
      g.stroke();
    }

    // Iron tension strap bands with rivets
    g.fillStyle = '#201c1b';
    g.fillRect(x - 2, y + 34, w + 4, 8);
    g.fillRect(x - 2, y + 76, w + 4, 8);
    g.fillStyle = '#685950';
    for (let rx = x + 10; rx < x + w - 6; rx += 22) {
      g.beginPath();
      g.arc(rx, y + 38, 1.6, 0, Math.PI * 2);
      g.arc(rx, y + 80, 1.6, 0, Math.PI * 2);
      g.fill();
    }

    // Cast-iron arched kiln mouth door surround
    g.fillStyle = '#1b1615';
    g.beginPath();
    g.moveTo(cx - 34, y + h - 16);
    g.lineTo(cx - 34, y + 76);
    g.arc(cx, y + 76, 34, Math.PI, 0, false);
    g.lineTo(cx + 34, y + h - 16);
    g.closePath();
    g.fill();
    g.strokeStyle = '#473e3b';
    g.lineWidth = 3;
    g.stroke();

    // Small brass kiln badge plate above mouth
    g.fillStyle = '#8b622a';
    roundRectPath(g, cx - 22, y + 14, 44, 12, 2);
    g.fill();
    g.fillStyle = '#24170c';
    g.font = 'bold 7.5px "Trebuchet MS", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('KILN II', cx, y + 20.5);
  }

  function drawPyrometerCabinetStatic(g) {
    const cx = 824;
    const cy = 228;
    const cw = 90;
    const ch = 122;

    // Ground shadow onto steel plinth
    g.fillStyle = 'rgba(0, 0, 0, 0.45)';
    g.fillRect(cx + 4, cy + ch - 4, cw - 2, 7);

    // Riveted gunmetal steel cabinet chassis
    const cabGrad = g.createLinearGradient(cx, cy, cx + cw, cy);
    cabGrad.addColorStop(0, '#3a3533');
    cabGrad.addColorStop(0.18, '#282423');
    cabGrad.addColorStop(0.86, '#1c1919');
    cabGrad.addColorStop(1, '#312b29');
    g.fillStyle = cabGrad;
    roundRectPath(g, cx, cy, cw, ch, 5);
    g.fill();
    g.strokeStyle = '#534945';
    g.lineWidth = 2;
    g.stroke();

    // Recessed instrument panel plate
    g.fillStyle = '#141111';
    roundRectPath(g, cx + 8, cy + 12, cw - 16, ch - 24, 3);
    g.fill();
    g.strokeStyle = '#393230';
    g.lineWidth = 1.5;
    g.stroke();

    // Corner chassis rivets
    g.fillStyle = '#736459';
    for (const [rx, ry] of [
      [cx + 6, cy + 6],
      [cx + cw - 6, cy + 6],
      [cx + 6, cy + ch - 6],
      [cx + cw - 6, cy + ch - 6],
    ]) {
      g.beginPath();
      g.arc(rx, ry, 1.8, 0, Math.PI * 2);
      g.fill();
    }

    // Brass machine nameplate
    g.fillStyle = '#b48238';
    roundRectPath(g, cx + 16, cy + 16, cw - 32, 11, 2);
    g.fill();
    g.fillStyle = '#1c1208';
    g.font = 'bold 6.5px "Trebuchet MS", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('PYRO-UNIT IV', cx + cw * 0.5, cy + 21.5);

    // Lower toggle switches & brass dials
    for (let i = 0; i < 3; i++) {
      const sx = cx + 22 + i * 23;
      const sy = cy + 92;
      g.fillStyle = '#332d2b';
      g.beginPath();
      g.arc(sx, sy, 5.5, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#a07539';
      g.lineWidth = 1.2;
      g.stroke();
      g.strokeStyle = '#d9b573';
      g.beginPath();
      g.moveTo(sx, sy);
      g.lineTo(sx + (i === 1 ? -3 : 3), sy - 3);
      g.stroke();
    }

    // Braided copper cable looping from cabinet bottom into steel deck
    g.strokeStyle = '#8d5b2b';
    g.lineWidth = 3.5;
    g.beginPath();
    g.moveTo(cx + 16, cy + ch);
    g.quadraticCurveTo(cx - 10, cy + ch + 10, cx - 18, cy + ch - 2);
    g.stroke();
  }

  function drawToolRack(g, x, y) {
    // Timber plank backing
    g.fillStyle = '#180f0a';
    roundRectPath(g, x + 3, y + 4, 162, 18, 3);
    g.fill();
    g.fillStyle = '#3f2a1d';
    roundRectPath(g, x, y, 162, 18, 3);
    g.fill();
    g.fillStyle = 'rgba(255, 220, 170, 0.1)';
    g.fillRect(x + 4, y + 2, 154, 2);

    // Iron pegs & blacksmith tools
    const pegs = [20, 52, 86, 118, 144];
    for (const px of pegs) {
      g.fillStyle = '#24201f';
      g.beginPath();
      g.arc(x + px, y + 9, 3, 0, Math.PI * 2);
      g.fill();
    }

    // Tool 1: Forge Tongs
    g.strokeStyle = '#3e3a38';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(x + 20, y + 10);
    g.lineTo(x + 15, y + 66);
    g.moveTo(x + 20, y + 10);
    g.lineTo(x + 25, y + 68);
    g.stroke();
    g.strokeStyle = '#5c5551';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x + 19, y + 10);
    g.lineTo(x + 15, y + 65);
    g.stroke();

    // Tool 2: Cross-peen Hammer
    g.fillStyle = '#5a3b22';
    g.fillRect(x + 49, y + 12, 6, 56);
    g.fillStyle = '#3a3736';
    roundRectPath(g, x + 38, y + 62, 28, 13, 3);
    g.fill();
    g.fillStyle = '#5b5653';
    g.fillRect(x + 41, y + 63, 22, 3);

    // Tool 3: Flat Coal Poker / Rake
    g.strokeStyle = '#332f2e';
    g.lineWidth = 3.5;
    g.beginPath();
    g.moveTo(x + 86, y + 12);
    g.lineTo(x + 86, y + 78);
    g.stroke();
    g.fillStyle = '#474240';
    g.fillRect(x + 76, y + 76, 20, 6);

    // Tool 4: Heavy Sledge
    g.fillStyle = '#604026';
    g.fillRect(x + 115, y + 12, 7, 72);
    g.fillStyle = '#2d2b2b';
    roundRectPath(g, x + 106, y + 74, 25, 17, 3);
    g.fill();

    // Tool 5: Hanging brass spare ring / calipers
    g.strokeStyle = '#9c7134';
    g.lineWidth = 2.5;
    g.beginPath();
    g.arc(x + 144, y + 34, 14, 0.35 * Math.PI, 2.2 * Math.PI);
    g.stroke();
  }

  function drawForgeStructure(g) {
    // Tapered stone chimney flue above hood
    const chimneyGrad = g.createLinearGradient(120, 0, 300, 0);
    chimneyGrad.addColorStop(0, '#2a201c');
    chimneyGrad.addColorStop(0.45, '#473932');
    chimneyGrad.addColorStop(1, '#261d19');
    g.fillStyle = chimneyGrad;
    g.beginPath();
    g.moveTo(132, 0);
    g.lineTo(288, 0);
    g.lineTo(324, 180);
    g.lineTo(96, 180);
    g.closePath();
    g.fill();

    // Iron chimney tension bands & riveted armor plates
    g.fillStyle = '#1b1818';
    g.fillRect(118, 66, 184, 11);
    g.fillRect(102, 134, 216, 12);
    // Steel vertical side flange strips on hood
    g.fillStyle = '#2c2625';
    g.beginPath();
    g.moveTo(132, 0);
    g.lineTo(142, 0);
    g.lineTo(106, 178);
    g.lineTo(96, 178);
    g.closePath();
    g.fill();
    g.beginPath();
    g.moveTo(278, 0);
    g.lineTo(288, 0);
    g.lineTo(324, 178);
    g.lineTo(314, 178);
    g.closePath();
    g.fill();
    // Rivets
    g.fillStyle = '#6e6056';
    for (const rx of [128, 170, 210, 250, 290]) {
      g.beginPath();
      g.arc(rx, 71.5, 2.1, 0, Math.PI * 2);
      g.arc(rx, 140, 2.1, 0, Math.PI * 2);
      g.fill();
    }

    // Small steel bellows-pressure regulator box bolted to right furnace pier
    g.fillStyle = '#24201f';
    roundRectPath(g, 292, 224, 34, 42, 3);
    g.fill();
    g.strokeStyle = '#5a4e48';
    g.lineWidth = 1.5;
    g.stroke();

    // Hearth hood lintel slab
    g.fillStyle = '#4e4038';
    roundRectPath(g, 82, 176, 256, 24, 5);
    g.fill();
    g.fillStyle = 'rgba(255, 224, 188, 0.1)';
    g.fillRect(88, 178, 244, 3);
    g.fillStyle = '#211814';
    g.fillRect(82, 196, 256, 5);

    // Hearth left & right stone piers
    const pierGrad = g.createLinearGradient(88, 200, 140, 200);
    pierGrad.addColorStop(0, '#312621');
    pierGrad.addColorStop(0.55, '#4b3d35');
    pierGrad.addColorStop(1, '#2d221d');
    g.fillStyle = pierGrad;
    g.fillRect(92, 200, 44, 132);
    g.fillRect(284, 200, 44, 132);

    // Stone brick mortar lines on piers
    g.strokeStyle = 'rgba(0,0,0,0.4)';
    g.lineWidth = 2;
    for (let y = 222; y < 330; y += 22) {
      g.beginPath();
      g.moveTo(92, y);
      g.lineTo(136, y);
      g.moveTo(284, y);
      g.lineTo(328, y);
      g.stroke();
    }

    // Deep recessed firebox chamber
    const boxGrad = g.createLinearGradient(136, 204, 136, 332);
    boxGrad.addColorStop(0, '#0c0806');
    boxGrad.addColorStop(0.65, '#190d09');
    boxGrad.addColorStop(1, '#2a120a');
    g.fillStyle = boxGrad;
    g.fillRect(136, 200, 148, 132);

    // Curved brick arch over firebox opening
    g.strokeStyle = '#5c463a';
    g.lineWidth = 14;
    g.beginPath();
    g.arc(210, 260, 74, Math.PI * 1.06, Math.PI * 1.94);
    g.stroke();

    // Inner firebrick highlights
    g.strokeStyle = '#1f1512';
    g.lineWidth = 2;
    for (let i = 1; i < 8; i++) {
      const ang = Math.PI + (i / 8) * Math.PI;
      g.beginPath();
      g.moveTo(210 + Math.cos(ang) * 66, 260 + Math.sin(ang) * 66);
      g.lineTo(210 + Math.cos(ang) * 82, 260 + Math.sin(ang) * 82);
      g.stroke();
    }

    // Iron tuyere collar hole on right wall of firebox (where bellows feeds in)
    g.fillStyle = '#1c1817';
    g.beginPath();
    g.ellipse(292, 296, 12, 16, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#4e4541';
    g.lineWidth = 3;
    g.stroke();

    // Heavy stone hearth base platform / apron
    const baseGrad = g.createLinearGradient(76, 326, 76, 376);
    baseGrad.addColorStop(0, '#5a4b42');
    baseGrad.addColorStop(0.28, '#3f332c');
    baseGrad.addColorStop(1, '#261d18');
    g.fillStyle = baseGrad;
    roundRectPath(g, 76, 326, 268, 48, 4);
    g.fill();

    // Hearth base brick courses
    g.strokeStyle = 'rgba(0, 0, 0, 0.42)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(76, 344);
    g.lineTo(344, 344);
    for (let x = 122; x < 330; x += 50) {
      g.moveTo(x, 326);
      g.lineTo(x, 344);
      g.moveTo(x + 25, 344);
      g.lineTo(x + 25, 374);
    }
    g.stroke();

    // Shadow grounded below hearth base
    g.fillStyle = 'rgba(0, 0, 0, 0.48)';
    g.fillRect(72, 372, 276, 8);
  }

  function drawBellowsFrameBack(g) {
    // Riveted dark steel industrial A-frame supporting the giant leather bellows
    g.fillStyle = '#24201f';
    // Left steel stanchion
    g.fillRect(388, 272, 16, 98);
    // Right steel stanchion
    g.fillRect(540, 262, 16, 108);
    // Cross I-beam brace
    g.fillRect(382, 336, 180, 12);
    // Bolted gusset highlights
    g.fillStyle = '#473e3a';
    g.fillRect(388, 272, 3, 98);
    g.fillRect(540, 262, 3, 108);
    g.fillStyle = '#706055';
    for (const rx of [396, 444, 498, 548]) {
      g.beginPath();
      g.arc(rx, 342, 1.8, 0, Math.PI * 2);
      g.fill();
    }
    // Ground shadows
    g.fillStyle = 'rgba(0, 0, 0, 0.5)';
    g.beginPath();
    g.ellipse(474, 370, 122, 12, 0, 0, Math.PI * 2);
    g.fill();
    // Hanging rope pulley bracket on overhead steel catwalk
    g.fillStyle = '#3b332f';
    g.fillRect(606, 174, 10, 14);
  }

  function drawQuenchingTrough(g, x, y) {
    // Compact steel-banded quenching barrel resized nicely for left flank
    const w = 78;
    const h = 42;
    g.fillStyle = 'rgba(0, 0, 0, 0.48)';
    g.beginPath();
    g.ellipse(x + w * 0.5, y + h + 2, w * 0.54, 10, 0, 0, Math.PI * 2);
    g.fill();

    const woodGrad = g.createLinearGradient(x, y, x + w, y);
    woodGrad.addColorStop(0, '#1f1816');
    woodGrad.addColorStop(0.5, '#3b2b23');
    woodGrad.addColorStop(1, '#1b1412');
    g.fillStyle = woodGrad;
    roundRectPath(g, x, y, w, h, 5);
    g.fill();

    // Iron hoops
    g.fillStyle = '#222020';
    g.fillRect(x - 2, y + 11, w + 4, 5);
    g.fillRect(x - 2, y + 29, w + 4, 5);

    // Top rim oval
    g.fillStyle = '#2e221d';
    g.beginPath();
    g.ellipse(x + w * 0.5, y + 3, w * 0.5, 10, 0, 0, Math.PI * 2);
    g.fill();
  }

  function drawCharcoalCrate(g, x, y) {
    // Shadow
    g.fillStyle = 'rgba(0, 0, 0, 0.45)';
    g.fillRect(x - 4, y + 54, 72, 10);

    // Crate wood body
    g.fillStyle = '#3c2719';
    roundRectPath(g, x, y + 12, 64, 46, 3);
    g.fill();
    g.strokeStyle = '#22150c';
    g.lineWidth = 2;
    g.stroke();

    // Horizontal slat lines
    g.fillStyle = '#26180f';
    g.fillRect(x, y + 27, 64, 3);
    g.fillRect(x, y + 43, 64, 3);

    // Mound of dark charcoal lumps on top
    const lumps = [
      [14, 12, 11],
      [30, 8, 13],
      [48, 12, 10],
      [22, 15, 9],
      [40, 14, 10],
    ];
    for (const [lx, ly, lr] of lumps) {
      g.fillStyle = '#181515';
      g.beginPath();
      g.arc(x + lx, y + ly, lr, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255, 160, 90, 0.14)';
      g.beginPath();
      g.arc(x + lx - 2, y + ly - 2, lr * 0.42, 0, Math.PI * 2);
      g.fill();
    }
  }

  function roundRectPath(c, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rr, y);
    c.lineTo(x + w - rr, y);
    c.quadraticCurveTo(x + w, y, x + w, y + rr);
    c.lineTo(x + w, y + h - rr);
    c.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    c.lineTo(x + rr, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - rr);
    c.lineTo(x, y + rr);
    c.quadraticCurveTo(x, y, x + rr, y);
    c.closePath();
  }

  // Interactive actions
  function startGame() {
    audio.unlock();
    state.mode = MODE.PLAYING;
    state.elapsed = 0;
    state.level = 1;
    state.completedLevel = 0;
    state.score = 0;
    state.temperature = START_TEMP;
    state.stability = 100;
    state.inOptimalZone = false;
    state.failReason = '';
    state.screenShake = 0;
    state.flashAlpha = 0.18;
    state.bellows.compression = 0;
    state.bellows.velocity = 0;
    state.bellows.cooldown = 0;
    state.bellows.pumpCount = 0;
    state.bellows.airPulse = 0;
    state.pyrometer = createPyrometerState();
    state.kiln = createKilnZoneState(0);
    state.physics = createPhysicsState(1);
    state.draft = createDraftState(1);
    state.tutorial = createTutorialState();
    applyKilnZoneTargets(0);
    evaluateKilnColorMatch(false);
    state.nodeSparks = [];
    hideVictoryModal();
    syncDomHud(true);
    state.player.x = 590;
    state.player.y = 422;
    state.player.vx = 0;
    state.player.vy = 0;
    state.player.facing = -1;
    state.player.visualFacing = -1;
    state.player.walkBlend = 0;
    state.player.walkPhase = 0;
    state.player.sprintRatio = 0;
    state.player.pumpAnim = 0;
    state.player.animState = 'idle';
    state.player.moveTarget = null;
    updateControlLabels();
    audio.playChime(440, 0.18, 0.08);
  }

  function togglePause() {
    if (state.mode === MODE.PLAYING) {
      state.mode = MODE.PAUSED;
      updateControlLabels();
      syncDomHud(true);
    } else if (state.mode === MODE.PAUSED) {
      state.mode = MODE.PLAYING;
      updateControlLabels();
      syncDomHud(true);
    }
  }

  function toggleMute() {
    audio.unlock();
    audio.muted = !audio.muted;
    updateControlLabels();
  }

  function updateControlLabels() {
    muteLabel.textContent = audio.muted ? 'SFX OFF' : 'SFX ON';
    muteBtn.classList.toggle('is-muted', audio.muted);
    pauseLabel.textContent = state.mode === MODE.PAUSED ? 'RESUME' : 'PAUSE';
    pauseBtn.style.visibility =
      state.mode === MODE.PLAYING || state.mode === MODE.PAUSED ? 'visible' : 'hidden';
  }

  function spawnNodeSparks(node, color) {
    for (let i = 0; i < 10; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 28 + Math.random() * 68;
      state.nodeSparks.push({
        x: node.x,
        y: node.y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 22,
        r: 1.5 + Math.random() * 2.1,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.35,
        color: color.glow,
      });
    }
  }

  function applyKilnZoneTargets(zoneIndex) {
    const z = KILN_ZONES[zoneIndex % KILN_ZONES.length];
    const count = state.pyrometer ? state.pyrometer.nodeCount : 2;
    state.kiln.zoneIndex = zoneIndex % KILN_ZONES.length;
    state.kiln.name = z.name;
    state.kiln.reqA = z.reqA;
    state.kiln.reqB = z.reqB;
    state.kiln.reqSeq = z.seq.slice(0, count);
    state.targetMin = z.minTemp;
    state.targetMax = z.maxTemp;
  }

  function showKilnFeedback(text, color, duration = 1.35) {
    state.kiln.feedbackText = text;
    state.kiln.feedbackColor = color;
    state.kiln.feedbackTimer = duration;
  }

  function recordKilnTempDelta(delta, color) {
    const k = state.kiln;
    const prev = k.coreTemp;
    k.coreTemp = clamp(k.coreTemp + delta, KILN_TEMP.MIN, KILN_TEMP.MELT);
    if (k.coreTemp > k.peakCoreTemp) k.peakCoreTemp = k.coreTemp;
    const actual = Math.round(k.coreTemp - prev);
    if (actual !== 0) {
      k.tempDeltaText = `${actual > 0 ? '+' : ''}${actual}°C`;
      k.tempDeltaColor = color;
      k.tempDeltaFlash = 1.05;
    }
  }

  function classifyKilnTemp(temp) {
    if (temp >= KILN_TEMP.DANGER_HIGH) return 'CRITICAL';
    if (temp > KILN_TEMP.SAFE_HIGH) return 'DANGER';
    if (temp >= KILN_TEMP.SAFE_LOW) return 'SAFE';
    if (temp <= KILN_TEMP.DANGER_LOW) return 'COLD';
    return 'COOL';
  }

  function evaluateKilnColorMatch(triggerEffects = true) {
    const k = state.kiln;
    const nodes = state.pyrometer.nodes;
    const count = state.pyrometer.nodeCount;
    const req = k.reqSeq && k.reqSeq.length === count ? k.reqSeq : KILN_ZONES[k.zoneIndex].seq.slice(0, count);
    const prevStatus = k.matchStatus;

    let matchedCount = 0;
    for (let i = 0; i < count; i++) {
      const ok = nodes[i].colorIndex === req[i];
      k.nodeMatches[i] = ok;
      if (ok) matchedCount += 1;
    }
    k.matchedCount = matchedCount;
    k.nodeAMatch = Boolean(k.nodeMatches[0]);
    k.nodeBMatch = Boolean(k.nodeMatches[1]);

    // Check if player selected the right colors in the wrong order
    const actualSorted = nodes.slice(0, count).map((n) => n.colorIndex).sort().join(',');
    const reqSorted = req.slice().sort().join(',');
    const allMatched = matchedCount === count;
    const orderWrong = !allMatched && actualSorted === reqSorted;
    k.isOrderWrong = orderWrong;
    k.isSwapped =
      count === 2
        ? orderWrong
        : orderWrong;

    if (allMatched) {
      k.matchStatus = 'matched';
      state.pyrometer.resonance = true;
      if (triggerEffects && prevStatus !== 'matched') {
        k.matchFlash = 1;
        state.pyrometer.resonancePulse = 1;
        for (let i = 0; i < count; i++) {
          spawnNodeSparks(nodes[i], FILAMENT_COLORS[nodes[i].colorIndex]);
        }
        if (k.coreTemp > KILN_TEMP.SAFE_HIGH) {
          recordKilnTempDelta(-52, '#7dffb2');
          showKilnFeedback('SEQUENCE LOCKED · COOLING -52°C', '#7dffb2', 1.65);
        } else if (k.coreTemp < KILN_TEMP.SAFE_LOW) {
          recordKilnTempDelta(32, '#ffd87a');
          showKilnFeedback('SEQUENCE LOCKED · WARMING +32°C', '#7dffb2', 1.65);
        } else {
          recordKilnTempDelta(-18, '#7dffb2');
          showKilnFeedback(
            count === 4 ? '4-NODE SEQUENCE LOCKED!' : 'MATCHED · CORE STABILIZED',
            '#7dffb2',
            1.6
          );
        }
        audio.playMatchSound(true);
      }
    } else if (orderWrong) {
      k.matchStatus = 'partial';
      state.pyrometer.resonance = false;
      if (triggerEffects) {
        k.mismatchFlash = 0.72;
        k.buzzTimer = 0.3;
        const surge = count === 4 ? 34 : 26;
        recordKilnTempDelta(surge, '#ffd166');
        showKilnFeedback(
          count === 4 ? `WRONG ORDER · +${surge}°C` : `SWAPPED · +${surge}°C SURGE`,
          '#ffd166',
          1.4
        );
        audio.playMatchSound(false);
      }
    } else if (matchedCount > 0) {
      k.matchStatus = 'partial';
      state.pyrometer.resonance = false;
      if (triggerEffects) {
        k.mismatchFlash = 0.48;
        k.buzzTimer = 0.18;
        const surge = count === 4 ? 20 : 14;
        recordKilnTempDelta(surge, '#ffca6e');
        showKilnFeedback(
          count === 4
            ? `${matchedCount}/${count} NODES OK (+${surge}°C)`
            : k.nodeAMatch
              ? `A OK · B OFF (+${surge}°C)`
              : `B OK · A OFF (+${surge}°C)`,
          '#ffca6e',
          1.25
        );
      }
    } else {
      k.matchStatus = 'wrong';
      state.pyrometer.resonance = false;
      if (triggerEffects) {
        k.mismatchFlash = 1;
        k.buzzTimer = 0.42;
        const warnCol = { glow: '#ff6b57' };
        for (let i = 0; i < count; i++) {
          spawnNodeSparks(nodes[i], warnCol);
        }
        const spike = count === 4 ? 66 : 58;
        recordKilnTempDelta(spike, '#ff5c48');
        state.screenShake = Math.min(7, state.screenShake + 3.0);
        showKilnFeedback(`MISMATCH · +${spike}°C CORE SPIKE!`, '#ff6454', 1.45);
        audio.playMatchSound(false);
      }
    }
    k.tempState = classifyKilnTemp(k.coreTemp);
  }

  function hideVictoryModal() {
    if (victoryUI.overlay) {
      victoryUI.overlay.hidden = true;
    }
  }

  function showVictoryModal(clearedLevel, nextLevel) {
    if (!victoryUI.overlay) return;
    victoryUI.badge.textContent = clearedLevel === 1 ? 'LEVEL 1 CLEARED · KILN REGULATED' : `LEVEL ${clearedLevel} CLEARED`;
    victoryUI.title.textContent = `LEVEL ${clearedLevel} COMPLETE!`;
    victoryUI.message.textContent =
      clearedLevel === 1
        ? `Outstanding work! Level ${nextLevel} is now unlocked with a 4-node sequence pyrometer challenge.`
        : `Kiln mastered! All 4-node thermal sequences locked with the core intact. Ready for Level ${nextLevel}?`;
    victoryUI.score.textContent = String(Math.floor(state.score)).padStart(4, '0');
    victoryUI.best.textContent = String(Math.floor(state.highScore)).padStart(4, '0');
    victoryUI.zones.textContent = String(state.kiln.zonesCompleted);
    victoryUI.time.textContent = `${state.elapsed.toFixed(1)}s`;
    victoryUI.nextLabel.textContent = `NEXT LEVEL → LEVEL ${nextLevel}`;
    victoryUI.overlay.hidden = false;
    if (victoryUI.nextBtn) {
      victoryUI.nextBtn.focus();
    }
  }

  function triggerLevelVictory(clearedLevel) {
    const k = state.kiln;
    const nextLevel = clearedLevel + 1;
    state.completedLevel = clearedLevel;
    state.mode = MODE.VICTORY;
    state.score += 100;
    state.flashAlpha = 0.24;

    if (state.score > state.highScore) {
      state.highScore = Math.floor(state.score);
      saveHighScore(state.highScore);
    }

    // Unlock the next level persistently
    if (nextLevel > state.unlockedLevel) {
      state.unlockedLevel = nextLevel;
      saveUnlockedLevel(state.unlockedLevel);
    }

    // Complete Level 1 onboarding cleanly
    if (clearedLevel === 1) {
      state.tutorial.active = false;
      state.tutorial.completed = true;
    }

    // Prepare next kiln recipe behind the victory dialog
    const nextIdx = (state.kiln.zoneIndex + 1) % KILN_ZONES.length;
    applyKilnZoneTargets(nextIdx);
    evaluateKilnColorMatch(false);

    // Extra golden celebration spark shower from Kiln II
    for (let i = 0; i < 24; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 55 + Math.random() * 130;
      state.nodeSparks.push({
        x: KILN.mouthX + (Math.random() - 0.5) * 32,
        y: KILN.mouthY - 8,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 52,
        r: 2.0 + Math.random() * 2.8,
        life: 0,
        maxLife: 0.65 + Math.random() * 0.55,
        color: i % 2 === 0 ? '#ffe88a' : '#7dffb2',
      });
    }

    updateControlLabels();
    syncDomHud(true);
    showVictoryModal(clearedLevel, nextLevel);
    audio.playZoneComplete();
  }

  function startNextLevel() {
    if (state.mode !== MODE.VICTORY) return;
    audio.unlock();
    const nextLevel = Math.max(state.completedLevel + 1, state.level + 1);
    state.level = nextLevel;
    state.physics = createPhysicsState(nextLevel);
    state.draft = createDraftState(nextLevel);
    state.mode = MODE.PLAYING;
    state.flashAlpha = 0.2;
    state.screenShake = 0;
    state.bellows.compression = 0;
    state.bellows.cooldown = 0;
    state.bellows.airPulse = 0;

    // Safely stabilize core & forge entering the unlocked level
    state.kiln.regulation = 0;
    state.kiln.coreTemp = KILN_TEMP.SAFE_MID;
    state.kiln.coreIntegrity = Math.max(state.kiln.coreIntegrity, 85);
    state.kiln.tempState = classifyKilnTemp(state.kiln.coreTemp);
    state.kiln.driftPenaltyAccum = 0;
    state.stability = Math.max(state.stability, 85);
    state.temperature = clamp(state.temperature, state.targetMin - 40, state.targetMax);
    // Prepare next level's pyrometer node count (Level 1 = 2 nodes, Level 2+ = 4-node sequence!)
    const nextNodeCount = nextLevel >= 2 ? 4 : 2;
    state.pyrometer = createPyrometerState(nextNodeCount);
    const nextIdx = (state.kiln.zoneIndex + 1) % KILN_ZONES.length;
    applyKilnZoneTargets(nextIdx);
    // Ensure players always start a 4-node zone with an active puzzle to solve
    if (nextNodeCount === 4) {
      state.pyrometer.nodes[0].colorIndex = state.kiln.reqSeq[0];
      state.pyrometer.nodes[1].colorIndex = (state.kiln.reqSeq[1] + 1) % FILAMENT_COLORS.length;
      state.pyrometer.nodes[2].colorIndex = (state.kiln.reqSeq[2] + 2) % FILAMENT_COLORS.length;
      state.pyrometer.nodes[3].colorIndex = (state.kiln.reqSeq[3] + 1) % FILAMENT_COLORS.length;
    }
    evaluateKilnColorMatch(false);
    showKilnFeedback(
      nextNodeCount === 4
        ? `LEVEL ${nextLevel} · 4-NODE SEQUENCE ACTIVE`
        : `LEVEL ${nextLevel} UNLOCKED · ${state.kiln.name}`,
      '#ffe066',
      2.4
    );

    hideVictoryModal();
    updateControlLabels();
    syncDomHud(true);
    canvas.focus();
    audio.playChime(587.33, 0.22, 0.08);
  }

  function advanceKilnZone() {
    const k = state.kiln;
    k.zonesCompleted += 1;
    k.regulation = 0;
    k.zoneCompleteFlash = 1;
    state.score += state.pyrometer.nodeCount === 4 ? 250 : 150;
    state.stability = clamp(state.stability + 16, 0, 100);
    state.screenShake = Math.min(8, state.screenShake + 4.5);

    // Burst golden sparks at active hearth nodes and kiln mouth
    const gold = { glow: '#ffe07d' };
    for (let i = 0; i < state.pyrometer.nodeCount; i++) {
      spawnNodeSparks(state.pyrometer.nodes[i], gold);
    }
    for (let i = 0; i < 16; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 45 + Math.random() * 95;
      state.nodeSparks.push({
        x: KILN.mouthX + (Math.random() - 0.5) * 26,
        y: KILN.mouthY - 6,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 40,
        r: 1.8 + Math.random() * 2.5,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.45,
        color: i % 2 === 0 ? '#ffe07d' : '#ff9b42',
      });
    }

    // Safely vent excess core heat between zones
    if (k.coreTemp > KILN_TEMP.SAFE_HIGH - 60) {
      recordKilnTempDelta(-62, '#7dffb2');
    } else if (k.coreTemp < KILN_TEMP.SAFE_LOW + 30) {
      recordKilnTempDelta(34, '#ffe07d');
    }
    k.coreIntegrity = clamp(k.coreIntegrity + 12, 0, 100);

    // Trigger Victory Screen when level quota (ZONES_PER_LEVEL) is completed!
    if (k.zonesCompleted >= state.level * ZONES_PER_LEVEL) {
      triggerLevelVictory(state.level);
      return;
    }

    if (state.level === 1 && k.zonesCompleted === 1) {
      state.tutorial.step = 4;
      state.tutorial.stepFlash = 1;
    }

    // Pick next distinct kiln zone recipe inside the current level
    const nextIdx = (state.kiln.zoneIndex + 1) % KILN_ZONES.length;
    applyKilnZoneTargets(nextIdx);
    showKilnFeedback(`ZONE LOCKED! +150 · NEXT: ${k.name}`, '#ffe066', 2.0);
    audio.playZoneComplete();
    // Re-evaluate against the new zone without triggering mismatch buzz
    evaluateKilnColorMatch(false);
    syncDomHud(true);
  }

  function setFilamentNodeColor(nodeIndex, colorIndex) {
    const node = state.pyrometer.nodes[nodeIndex];
    if (!node) return;
    audio.unlock();
    const wrapped =
      ((colorIndex % FILAMENT_COLORS.length) + FILAMENT_COLORS.length) %
      FILAMENT_COLORS.length;
    state.pyrometer.activeNode = nodeIndex;
    node.colorIndex = wrapped;
    node.pulse = 1;

    const col = FILAMENT_COLORS[wrapped];
    spawnNodeSparks(node, col);
    audio.playChime(col.freq, 0.12, 0.055);

    // Phase 5: Evaluate color match against active Kiln Zone recipe
    evaluateKilnColorMatch(true);
    // Phase 12: Count node change toward every-5th-action 90° CW gravity rotation
    registerPlayerAction('NODE');
    syncDomHud(true);
  }

  function cycleFilamentNode(nodeIndex) {
    const node = state.pyrometer.nodes[nodeIndex];
    if (!node) return;
    setFilamentNodeColor(nodeIndex, node.colorIndex + 1);
  }

  function hitTestPyrometer(px, py) {
    const count = state.pyrometer.nodeCount || 2;
    const isQuad = count === 4;
    const orbR = isQuad ? 6.0 : SWATCH_RADIUS;
    const orbGap = isQuad ? 16.5 : SWATCH_SPACING;
    const hitR = isQuad ? 19 : PYRO_NODE_RADIUS;

    // 1. Direct color swatch orbs in hearth-slab tray(s)
    for (let ni = 0; ni < count; ni++) {
      const node = state.pyrometer.nodes[ni];
      for (let ci = 0; ci < FILAMENT_COLORS.length; ci++) {
        const sx = node.swatchStartX + ci * orbGap;
        const sy = node.swatchY;
        if (Math.hypot(px - sx, py - sy) <= orbR + 3.5) {
          return { type: 'swatch', nodeIndex: ni, colorIndex: ci };
        }
      }
    }
    // 2. Filament node housings inside cinder hearth
    for (let ni = 0; ni < count; ni++) {
      const node = state.pyrometer.nodes[ni];
      if (Math.hypot(px - node.x, py - node.y) <= hitR + 4) {
        return { type: 'node', nodeIndex: ni };
      }
    }
    // 3. Clicking anywhere on a hearth-slab tray focuses & cycles that node
    for (let ni = 0; ni < count; ni++) {
      const node = state.pyrometer.nodes[ni];
      if (
        px >= node.trayX &&
        px <= node.trayX + node.trayW &&
        py >= node.trayY &&
        py <= node.trayY + node.trayH
      ) {
        return { type: 'node', nodeIndex: ni };
      }
    }
    return null;
  }

  function triggerBellowsPump() {
    if (state.mode !== MODE.PLAYING) return;
    if (state.bellows.cooldown > 0) return;

    audio.unlock();
    state.bellows.compression = 1;
    state.bellows.velocity = -2.2;
    state.bellows.cooldown = 0.24;
    state.bellows.pumpCount += 1;
    state.bellows.airPulse = 1;
    if (state.level === 1 && state.tutorial.active) {
      state.tutorial.pumpedDuringStep = true;
    }

    state.player.pumpAnim = 1;
    state.player.facing = -1;

    // Temperature surge from bellows oxygen blast
    const surge = 92 + (state.temperature < TARGET_MIN ? 26 : 0);
    state.temperature = clamp(state.temperature + surge, TEMP_MIN, TEMP_MAX);
    state.screenShake = Math.min(7, state.screenShake + 3.8);

    spawnAirPuff();
    const burstCount = 12 + Math.floor(Math.random() * 6);
    for (let i = 0; i < burstCount; i++) {
      spawnEmber(false, true);
    }

    audio.playBellowsWhoosh(0.95 + Math.random() * 0.2);
    // Phase 12: Count bellows pump toward every-5th-action 90° CW gravity rotation
    registerPlayerAction('PUMP');
    syncDomHud(true);
  }

  // Event listeners
  window.addEventListener('keydown', (e) => {
    const code = e.code;
    const navKeys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'];
    if (navKeys.includes(code)) {
      e.preventDefault();
    }

    if (!input.keys.has(code)) {
      input.justPressed.add(code);
    }
    input.keys.add(code);

    if (code === 'KeyM') {
      toggleMute();
    } else if (code === 'KeyP' || code === 'Escape') {
      if (state.mode === MODE.PLAYING || state.mode === MODE.PAUSED) {
        togglePause();
      }
    } else if (code === 'Enter' || code === 'Space') {
      if (state.mode === MODE.VICTORY) {
        startNextLevel();
      } else if (state.mode === MODE.MENU || state.mode === MODE.GAMEOVER) {
        startGame();
      }
    } else if (code === 'KeyR' && (state.mode === MODE.GAMEOVER || state.mode === MODE.VICTORY)) {
      startGame();
    } else if (state.mode === MODE.PLAYING) {
      if (code === 'Digit1' || code === 'Numpad1') {
        cycleFilamentNode(0);
      } else if (code === 'Digit2' || code === 'Numpad2') {
        cycleFilamentNode(1);
      } else if ((code === 'Digit3' || code === 'Numpad3' || code === 'KeyG') && state.pyrometer.nodeCount >= 3) {
        cycleFilamentNode(2);
      } else if ((code === 'Digit4' || code === 'Numpad4' || code === 'KeyV') && state.pyrometer.nodeCount >= 4) {
        cycleFilamentNode(3);
      } else if (code === 'Tab') {
        state.pyrometer.activeNode = (state.pyrometer.activeNode + 1) % state.pyrometer.nodeCount;
        const active = state.pyrometer.nodes[state.pyrometer.activeNode];
        active.pulse = Math.max(active.pulse, 0.55);
        audio.unlock();
        audio.playChime(392 + state.pyrometer.activeNode * 66, 0.08, 0.04);
      } else if (code === 'KeyC') {
        cycleFilamentNode(state.pyrometer.activeNode);
      } else if (code === 'KeyQ') {
        cycleFilamentNode(0);
      } else if (code === 'KeyF') {
        cycleFilamentNode(1);
      } else if (code === 'KeyH' && state.level === 1 && !state.tutorial.completed) {
        state.tutorial.dismissed = !state.tutorial.dismissed;
        syncDomHud(true);
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    input.keys.delete(e.code);
  });

  window.addEventListener('blur', () => {
    input.keys.clear();
  });

  function getCanvasCoords(evt) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((evt.clientX - rect.left) / rect.width) * WIDTH,
      y: ((evt.clientY - rect.top) / rect.height) * HEIGHT,
    };
  }

  canvas.addEventListener('pointermove', (e) => {
    const pt = getCanvasCoords(e);
    input.pointerX = pt.x;
    input.pointerY = pt.y;
    const hit = hitTestPyrometer(pt.x, pt.y);
    if (hit && hit.type === 'swatch') {
      state.pyrometer.hoveredSwatch = {
        nodeIndex: hit.nodeIndex,
        colorIndex: hit.colorIndex,
      };
      state.pyrometer.hoveredNode = hit.nodeIndex;
      canvas.style.cursor = 'pointer';
    } else if (hit && hit.type === 'node') {
      state.pyrometer.hoveredSwatch = null;
      state.pyrometer.hoveredNode = hit.nodeIndex;
      canvas.style.cursor = 'pointer';
    } else {
      state.pyrometer.hoveredSwatch = null;
      state.pyrometer.hoveredNode = -1;
      canvas.style.cursor = state.mode === MODE.PLAYING ? 'default' : 'pointer';
    }
  });

  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus();
    audio.unlock();
    const pt = getCanvasCoords(e);
    input.pointerX = pt.x;
    input.pointerY = pt.y;

    if (state.mode === MODE.MENU || state.mode === MODE.GAMEOVER) {
      startGame();
      return;
    }

    if (state.mode === MODE.PAUSED) {
      togglePause();
      return;
    }

    if (state.mode === MODE.PLAYING) {
      // Check two-node cinder-hearth pyrometer & color swatches first
      const pyroHit = hitTestPyrometer(pt.x, pt.y);
      if (pyroHit) {
        if (pyroHit.type === 'swatch') {
          setFilamentNodeColor(pyroHit.nodeIndex, pyroHit.colorIndex);
        } else {
          cycleFilamentNode(pyroHit.nodeIndex);
        }
        return;
      }

      // Clicking bellows pumps directly; clicking the floor sets a smooth walk target
      const distToBellows = Math.hypot(pt.x - 498, pt.y - 294);
      if (distToBellows < 165) {
        state.player.moveTarget = null;
        triggerBellowsPump();
      } else if (pt.y >= FLOOR_BOUNDS.minY - 24) {
        let tx = clamp(pt.x, FLOOR_BOUNDS.minX, FLOOR_BOUNDS.maxX);
        let ty = clamp(pt.y, FLOOR_BOUNDS.minY, FLOOR_BOUNDS.maxY);
        const adx = tx - ANVIL_COLLIDER.x;
        const ady = ty - ANVIL_COLLIDER.y;
        const aNorm =
          (adx * adx) / (ANVIL_COLLIDER.rx * ANVIL_COLLIDER.rx) +
          (ady * ady) / (ANVIL_COLLIDER.ry * ANVIL_COLLIDER.ry);
        if (aNorm < 1 && aNorm > 0.0001) {
          const push = 1.04 / Math.sqrt(aNorm);
          tx = clamp(ANVIL_COLLIDER.x + adx * push, FLOOR_BOUNDS.minX, FLOOR_BOUNDS.maxX);
          ty = clamp(ANVIL_COLLIDER.y + ady * push, FLOOR_BOUNDS.minY, FLOOR_BOUNDS.maxY);
        }
        state.player.moveTarget = { x: tx, y: ty };
      } else if (state.player.nearBellows && pt.y > 120) {
        state.player.moveTarget = null;
        triggerBellowsPump();
      } else {
        state.player.facing = pt.x >= state.player.x ? 1 : -1;
      }
    }
  });

  muteBtn.addEventListener('click', () => {
    toggleMute();
    canvas.focus();
  });

  pauseBtn.addEventListener('click', () => {
    togglePause();
    canvas.focus();
  });

  if (victoryUI.nextBtn) {
    victoryUI.nextBtn.addEventListener('click', () => {
      startNextLevel();
    });
  }

  if (victoryUI.replayBtn) {
    victoryUI.replayBtn.addEventListener('click', () => {
      startGame();
      canvas.focus();
    });
  }

  // Update simulation
  function update(dt) {
    state.time += dt;
    state.flashAlpha = Math.max(0, state.flashAlpha - dt * 0.9);
    state.screenShake = Math.max(0, state.screenShake - dt * 18);

    // Update ambient dust motes even on menu/pause? Keep moving in menu & playing
    if (state.mode !== MODE.PAUSED) {
      updateAmbientParticles(dt);
    }

    if (state.mode === MODE.MENU) {
      // Gentle living forge idle pulse on title screen
      state.temperature = 890 + Math.sin(state.time * 0.9) * 95;
      state.bellows.compression = (Math.sin(state.time * 1.4) * 0.5 + 0.5) * 0.35;
      state.player.breathPhase += dt * 2.2;
      state.player.facing = -1;
      state.player.visualFacing = -1;
      state.player.walkBlend = 0;
      state.player.animState = 'idle';
      updatePlayerBlink(state.player, dt);
      state.player.nearBellows = true;
      input.justPressed.clear();
      return;
    }

    if (state.mode === MODE.PAUSED || state.mode === MODE.GAMEOVER || state.mode === MODE.VICTORY) {
      input.justPressed.clear();
      return;
    }

    // --- PLAYING STATE ---
    state.elapsed += dt;

    // 1. Smooth Player Movement, Boundaries & Animation State
    updatePlayerMovement(dt);

    // 2. Bellows Input & Spring Physics
    state.bellows.cooldown = Math.max(0, state.bellows.cooldown - dt);
    state.bellows.airPulse = Math.max(0, state.bellows.airPulse - dt * 2.6);

    if (
      (input.justPressed.has('Space') || input.justPressed.has('KeyE')) &&
      p.nearBellows
    ) {
      triggerBellowsPump();
    }

    // Spring-return bellows smoothly back to expanded position
    if (state.bellows.compression > 0) {
      state.bellows.compression = Math.max(0, state.bellows.compression - dt * 2.15);
    }

    // 3. Forge Temperature, Kiln Zone Color Regulation & Pyrometer Scoring Logic
    const k = state.kiln;
    const isLevel1 = state.level === 1;
    const difficultyScale = isLevel1 ? 1 : Math.min(1.65, 1 + (state.level - 1) * 0.16);
    const isMatched = k.matchStatus === 'matched';
    const coolingBase =
      (52 + (state.temperature - TEMP_MIN) * 0.055) *
      (isLevel1 ? LEVEL_1_CONFIG.furnaceCoolingScale : 1 + Math.min(0.32, (state.level - 1) * 0.1));
    state.temperature = clamp(state.temperature - coolingBase * dt, TEMP_MIN, TEMP_MAX);

    const wasOptimal = state.inOptimalZone;
    state.inOptimalZone =
      state.temperature >= state.targetMin && state.temperature <= state.targetMax;

    // Phase 9: Progress Level 1 guided tutorial steps cleanly from player actions
    if (isLevel1 && state.tutorial.active && !state.tutorial.completed) {
      const tut = state.tutorial;
      tut.stepFlash = Math.max(0, tut.stepFlash - dt * 1.4);
      if (k.zonesCompleted >= 1) {
        if (tut.step < 4) {
          tut.step = 4;
          tut.stepFlash = 1;
        }
      } else if (!isMatched) {
        tut.step = 1;
      } else if (state.temperature < state.targetMin && !tut.pumpedDuringStep) {
        if (tut.step !== 2) {
          tut.step = 2;
          tut.stepFlash = 1;
        }
      } else if (tut.step < 3) {
        tut.step = 3;
        tut.stepFlash = 1;
      }
    }

    const regScale = isLevel1 ? LEVEL_1_CONFIG.regulationRateScale : 1;

    if (isMatched) {
      // Correct filament color combination unlocks Kiln Zone regulation!
      k.driftPenaltyAccum = Math.max(0, k.driftPenaltyAccum - dt * 2);
      if (state.inOptimalZone) {
        if (!wasOptimal) {
          audio.playChime(587, 0.14, 0.05);
        }
        k.regulation = clamp(k.regulation + dt * 22 * regScale, 0, 100);
        state.score += dt * (state.pyrometer.nodeCount === 4 ? 48 : 36);
        state.stability = clamp(state.stability + dt * 6.5, 0, 100);
      } else {
        // Still regulates steadily outside optimal band so color matching always feels rewarding
        k.regulation = clamp(k.regulation + dt * 6.5 * regScale, 0, 100);
        state.score += dt * 10;
        if (state.temperature > OVERHEAT_WARN) {
          const severity = (state.temperature - OVERHEAT_WARN) / (TEMP_MAX - OVERHEAT_WARN);
          state.stability -= dt * (10 + severity * 18);
          if (state.stability <= 0) triggerGameOver('FORGE OVERHEATED');
        } else if (state.temperature < FREEZE_WARN) {
          const severity = (FREEZE_WARN - state.temperature) / (FREEZE_WARN - TEMP_MIN);
          state.stability -= dt * (8 + severity * 14);
          if (state.stability <= 0) triggerGameOver('EMBERS EXTINGUISHED');
        } else {
          state.stability = clamp(state.stability + dt * 1.8, 0, 100);
        }
      }

      if (k.regulation >= 100) {
        advanceKilnZone();
      }
    } else {
      // Incorrect color combination prevents kiln regulation and slowly drains progress
      k.regulation = Math.max(0, k.regulation - dt * (k.matchStatus === 'wrong' ? 5.2 : 2.6));
      if (state.inOptimalZone) {
        k.driftPenaltyAccum += dt;
        // Mild hint/nudge toward matching the colors when heat is already right
        state.score += dt * 3;
        if (k.driftPenaltyAccum > 2.2) {
          state.stability = clamp(state.stability - dt * 1.8, 0, 100);
        }
      }
      if (state.temperature > OVERHEAT_WARN) {
        const severity = (state.temperature - OVERHEAT_WARN) / (TEMP_MAX - OVERHEAT_WARN);
        state.stability -= dt * (12 + severity * 20);
        if (state.stability <= 0) triggerGameOver('FORGE OVERHEATED');
      } else if (state.temperature < FREEZE_WARN) {
        const severity = (FREEZE_WARN - state.temperature) / (FREEZE_WARN - TEMP_MIN);
        state.stability -= dt * (10 + severity * 16);
        if (state.stability <= 0) triggerGameOver('EMBERS EXTINGUISHED');
      } else if (k.matchStatus === 'wrong' && k.driftPenaltyAccum > 3.5 && state.stability <= 0) {
        triggerGameOver('KILN UNREGULATED');
      }
    }

    // 4. Phase 6 & 7: Kiln Fragile Core Temperature & Melting Protection
    if (state.mode === MODE.PLAYING) {
      const furnaceHeatBias = Math.max(0, (state.temperature - OVERHEAT_WARN) * 0.14);
      if (k.matchStatus === 'matched') {
        // Active regulator pulls the fragile core smoothly back toward SAFE_MID (700 °C)
        const target = KILN_TEMP.SAFE_MID + (state.temperature > OVERHEAT_WARN ? 90 : 0);
        const pullRate = k.coreTemp > KILN_TEMP.SAFE_HIGH ? 46 : 32;
        if (k.coreTemp > target) {
          k.coreTemp = Math.max(target, k.coreTemp - pullRate * dt);
        } else {
          k.coreTemp = Math.min(target, k.coreTemp + pullRate * dt);
        }
      } else if (k.matchStatus === 'wrong') {
        // Unregulated wrong combination pushes core rapidly upward toward MELT (scaled by level)
        const heatRate =
          (42 + furnaceHeatBias) *
          (isLevel1 ? LEVEL_1_CONFIG.coreHeatRateScale : difficultyScale);
        k.coreTemp = clamp(k.coreTemp + heatRate * dt, KILN_TEMP.MIN, KILN_TEMP.MELT);
      } else {
        // Partial / wrong-order combination creeps upward dangerously (scaled by level)
        const partialRate =
          (18 + furnaceHeatBias * 0.6) *
          (isLevel1 ? LEVEL_1_CONFIG.coreHeatRateScale : difficultyScale);
        k.coreTemp = clamp(k.coreTemp + partialRate * dt, KILN_TEMP.MIN, KILN_TEMP.MELT);
      }

      if (k.coreTemp > k.peakCoreTemp) k.peakCoreTemp = k.coreTemp;
      k.tempState = classifyKilnTemp(k.coreTemp);

      if (k.tempState === 'SAFE') {
        k.coreIntegrity = clamp(k.coreIntegrity + dt * 6, 0, 100);
        k.meltWarnPulse = Math.max(0, k.meltWarnPulse - dt * 2.5);
      } else if (k.tempState === 'CRITICAL') {
        k.coreIntegrity = Math.max(0, k.coreIntegrity - dt * 13);
        k.meltWarnPulse = Math.min(1, k.meltWarnPulse + dt * 3);
        state.screenShake = Math.max(state.screenShake, 2.2);
      } else if (k.tempState === 'DANGER') {
        k.coreIntegrity = Math.max(0, k.coreIntegrity - dt * 5.2);
        k.meltWarnPulse = Math.min(0.55, k.meltWarnPulse + dt * 1.4);
      } else if (k.tempState === 'COLD') {
        k.coreIntegrity = Math.max(0, k.coreIntegrity - dt * 6.5);
        k.meltWarnPulse = Math.max(0, k.meltWarnPulse - dt * 2);
      }

      if (k.coreTemp >= KILN_TEMP.MELT) {
        triggerCoreOverheatEnd('FRAGILE CORE OVERHEATED!');
      } else if (k.coreIntegrity <= 0) {
        triggerCoreOverheatEnd('CORE OVERHEATED · SHATTERED!');
      }
    }

    // 4b. Active dying charcoal drafts (Level 2+ environmental hazards)
    updateCharcoalDrafts(dt);

    // Keep responsive HTML HUD synchronized at ~12 Hz during play
    syncDomHud(false);
    input.justPressed.clear();
  }

  function updateCharcoalDrafts(dt) {
    const dr = state.draft;
    const ph = state.physics;
    if (!dr) return;

    if (!dr.enabled) {
      dr.phase = 'IDLE';
      dr.strength = 0;
      ph.draftLabel = 'OFF';
      ph.draftWindX = 0;
      if (dr.particles.length > 0) dr.particles.length = 0;
      return;
    }

    dr.turbulencePhase += dt;
    dr.timer -= dt;

    if (dr.phase === 'IDLE') {
      dr.strength = damp(dr.strength, 0, 8, dt);
      ph.draftLabel = 'CALM';
      ph.draftWindX = dr.dir * 12;
      if (dr.timer <= 0) {
        dr.phase = 'WARNING';
        dr.dir = dr.count % 2 === 0 ? -1 : 1;
        dr.duration = 2.1; // clear 2.1s telegraph warning before gust hits!
        dr.timer = dr.duration;
        ph.draftLabel = 'WARN!';
        audio.playDraftWarning();
      }
    } else if (dr.phase === 'WARNING') {
      dr.strength = damp(dr.strength, 0.06, 6, dt);
      ph.draftLabel = 'WARN!';
      ph.draftWindX = dr.dir * 26;
      // Precursor swirling soot embers warn the player of direction
      if (Math.random() < dt * 16) {
        dr.particles.push({
          x: dr.dir > 0 ? 18 : WIDTH - 18,
          y: 260 + Math.random() * 240,
          vx: dr.dir * (110 + Math.random() * 90),
          vy: (Math.random() - 0.5) * 28,
          len: 10 + Math.random() * 14,
          size: 1.5 + Math.random() * 1.8,
          life: 0,
          maxLife: 0.75 + Math.random() * 0.45,
          isEmber: Math.random() < 0.45,
          isWarn: true,
        });
      }
      if (dr.timer <= 0) {
        dr.phase = 'ACTIVE';
        dr.duration = Math.min(3.8, 2.7 + (state.level - 2) * 0.25);
        dr.timer = dr.duration;
        dr.count += 1;
        ph.draftLabel = 'GUST!';
        state.screenShake = Math.min(7, state.screenShake + 2.6);
        audio.playDraftGust(dr.dir);
        showKilnFeedback(
          `CHARCOAL DRAFT ${dr.dir > 0 ? '→' : '←'} · BRACE!`,
          '#ffaa5c',
          1.5
        );
      }
    } else if (dr.phase === 'ACTIVE') {
      dr.strength = damp(dr.strength, 1.0, 5.5, dt);
      ph.draftLabel = dr.dir > 0 ? 'GUST →' : 'GUST ←';
      ph.draftWindX = dr.dir * (85 + Math.max(0, state.level - 2) * 18);
      // Dying charcoal drafts slightly chill the hearth forge and nudge core embers
      state.temperature = clamp(state.temperature - 14 * dt * dr.strength, TEMP_MIN, TEMP_MAX);

      // Dense soot streaks and dying crimson-orange charcoal ember flecks
      if (Math.random() < dt * 42) {
        dr.particles.push({
          x: dr.dir > 0 ? -20 : WIDTH + 20,
          y: 120 + Math.random() * (HEIGHT - 145),
          vx: dr.dir * (310 + Math.random() * 210),
          vy: (Math.random() - 0.5) * 44,
          len: 18 + Math.random() * 34,
          size: 1.6 + Math.random() * 2.5,
          life: 0,
          maxLife: 1.1 + Math.random() * 0.65,
          isEmber: Math.random() < 0.42,
          isWarn: false,
        });
      }
      if (dr.timer <= 0) {
        dr.phase = 'COOLDOWN';
        dr.timer = 0.9;
        ph.draftLabel = 'EASING';
      }
    } else {
      dr.strength = damp(dr.strength, 0, 4.2, dt);
      ph.draftLabel = 'EASING';
      ph.draftWindX = dr.dir * 20 * dr.strength;
      if (dr.timer <= 0) {
        dr.phase = 'IDLE';
        dr.timer = Math.max(2.6, 5.0 - (state.level - 2) * 0.45);
        ph.draftLabel = 'CALM';
      }
    }

    // Update draft soot & dying charcoal ember particles
    for (let i = dr.particles.length - 1; i >= 0; i--) {
      const pt = dr.particles[i];
      pt.life += dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt + Math.sin(dr.turbulencePhase * 8 + i) * 14 * dt;
      if (pt.life >= pt.maxLife || pt.x < -60 || pt.x > WIDTH + 60) {
        dr.particles.splice(i, 1);
      }
    }
  }

  function getObjectiveText() {
    const k = state.kiln;
    const reqA = FILAMENT_COLORS[k.reqA].name;
    const reqB = FILAMENT_COLORS[k.reqB].name;
    if (state.mode === MODE.MENU) {
      return 'Press ENTER or click to start. Match filament nodes to regulate the kiln and protect the fragile core.';
    }
    if (state.mode === MODE.PAUSED) {
      return 'Game paused — press P or click to resume.';
    }
    if (state.mode === MODE.VICTORY) {
      return `Level ${state.completedLevel} complete! Click NEXT LEVEL (or press ENTER) to unlock Level ${state.completedLevel + 1}.`;
    }
    if (state.mode === MODE.GAMEOVER) {
      return `${state.failReason || 'Shift ended'} — Press ENTER or R to restart.`;
    }
    if (state.draft && state.draft.enabled && state.draft.phase === 'WARNING') {
      return `⚠ DRAFT INCOMING (${state.draft.dir > 0 ? '→ RIGHT' : '← LEFT'} in ${state.draft.timer.toFixed(1)}s)! Brace movement & hold filament lock.`;
    }
    if (k.tempState === 'CRITICAL') {
      const seqLabel = (k.reqSeq || [k.reqA, k.reqB])
        .map((ci, idx) => `${['A', 'B', 'C', 'D'][idx]}:${FILAMENT_COLORS[ci].name}`)
        .join(' → ');
      return `CRITICAL! Core at ${Math.round(k.coreTemp)}°C (melt ${KILN_TEMP.MELT}°C) — Match ${seqLabel} NOW!`;
    }
    if (state.pyrometer.nodeCount === 4 && k.matchStatus !== 'matched') {
      const seqText = (k.reqSeq || []).map((ci) => FILAMENT_COLORS[ci].name[0]).join('→');
      const fullSeq = (k.reqSeq || [])
        .map((ci, idx) => `${['A', 'B', 'C', 'D'][idx]}:${FILAMENT_COLORS[ci].name}`)
        .join(' → ');
      if (k.isOrderWrong) {
        return `Right colors, wrong order! Match sequence ${fullSeq} (keys 1–4 or click orbs).`;
      }
      return `LVL ${state.level} · Match 4-node sequence ${fullSeq} [${seqText}] (${k.matchedCount}/4 OK) to protect the core.`;
    }
    if (state.level === 1 && state.tutorial.active && !state.tutorial.completed) {
      if (state.tutorial.step === 1) {
        return `LVL 1 · STEP 1/4: Press [2] or click the ${reqB} swatch under Node B to match A:${reqA} + B:${reqB}.`;
      }
      if (state.tutorial.step === 2) {
        return `LVL 1 · STEP 2/4: Great match! Press SPACE (or click bellows) to heat the hearth to ${state.targetMin}–${state.targetMax}°C.`;
      }
      if (state.tutorial.step === 3) {
        return `LVL 1 · STEP 3/4: Hold steady! Kiln Zone ${k.name} regulates to 100% while colors stay matched (${Math.round(k.regulation)}%).`;
      }
      return `LVL 1 · STEP 4/4: Final zone! Set Node A to ${reqA} [1] and Node B to ${reqB} [2] to clear Level 1.`;
    }
    if (k.matchStatus !== 'matched') {
      if (k.isSwapped) {
        return `Swapped! Flip A to ${reqA} and B to ${reqB} (keys 1 / 2 or click swatches) to regulate ${k.name}.`;
      }
      return `Match A:${reqA} + B:${reqB} (keys 1 / 2 or click swatches) to regulate Kiln Zone ${k.name}.`;
    }
    if (state.temperature < state.targetMin) {
      return `Colors locked! Pump the bellows (SPACE / E) to bring the hearth into ${state.targetMin}–${state.targetMax}°C.`;
    }
    if (state.temperature > state.targetMax) {
      return `Colors locked! Let the hearth cool back into ${state.targetMin}–${state.targetMax}°C while ${k.name} regulates.`;
    }
    return `Optimal heat & colors locked! Hold steady to complete Kiln Zone ${k.name} (${Math.round(k.regulation)}%).`;
  }

  function syncDomHud(force) {
    if (!hud.level) return;
    if (!force && state.time - hud.lastSyncTime < 0.085) return;
    hud.lastSyncTime = state.time;

    const k = state.kiln;
    const p = state.player;
    const zonesInLevel =
      state.mode === MODE.VICTORY
        ? ZONES_PER_LEVEL
        : k.zonesCompleted % ZONES_PER_LEVEL;

    hud.level.textContent = String(state.level);
    hud.levelZones.textContent = `${zonesInLevel}/${ZONES_PER_LEVEL} ZONES`;

    // Player live status
    const statusMap = {
      idle: 'READY',
      walk: 'WALKING',
      run: 'SPRINTING',
      pump: 'PUMPING',
    };
    const pLabel =
      state.mode === MODE.PAUSED
        ? 'PAUSED'
        : state.mode === MODE.VICTORY
          ? 'VICTORY'
          : state.mode === MODE.GAMEOVER
            ? 'OFFLINE'
            : statusMap[p.animState] || 'READY';
    hud.playerStatus.textContent = pLabel;
    hud.playerDot.className = 'status-dot';
    if (p.animState === 'pump') {
      hud.playerDot.classList.add('is-pump');
    } else if (p.animState === 'walk' || p.animState === 'run') {
      hud.playerDot.classList.add('is-active');
    }
    const ph = state.physics;
    hud.playerZone.textContent =
      state.mode === MODE.PLAYING
        ? `GRAV ${ph.gravityArrow}${ph.gravityAngleDeg}° · ${ph.actionCount}/${ACTIONS_PER_GRAVITY_SHIFT}`
        : p.nearBellows
          ? 'AT BELLOWS'
          : `POS ${Math.round(p.x)},${Math.round(p.y)}`;

    // Core & Forge temperatures
    hud.coreTemp.textContent = `${Math.round(k.coreTemp)}°C`;
    hud.forgeTemp.textContent = `FORGE ${Math.round(state.temperature)}°C`;
    hud.tempState.textContent = k.tempState;

    const badgeClass =
      k.tempState === 'CRITICAL'
        ? 'is-critical'
        : k.tempState === 'DANGER'
          ? 'is-danger'
          : k.tempState === 'SAFE'
            ? 'is-safe'
            : 'is-cold';
    hud.tempState.className = `hud-badge ${badgeClass}`;
    hud.tempCard.className =
      k.tempState === 'CRITICAL'
        ? 'hud-card hud-temp is-critical'
        : k.tempState === 'DANGER'
          ? 'hud-card hud-temp is-danger'
          : 'hud-card hud-temp';

    // Score, Best & Core Stability
    hud.score.textContent = String(Math.floor(state.score)).padStart(4, '0');
    hud.best.textContent = `BEST ${String(Math.floor(state.highScore)).padStart(4, '0')}`;
    hud.stability.textContent = `CORE STAB ${Math.round(k.coreIntegrity)}%`;

    // Progress toward next Level (combines completed zones in level + active zone regulation)
    const overallPct =
      state.mode === MODE.VICTORY
        ? 100
        : Math.round(clamp(((zonesInLevel + k.regulation / 100) / ZONES_PER_LEVEL) * 100, 0, 100));
    hud.progressPct.textContent = `${overallPct}%`;
    hud.progressFill.style.width = `${overallPct}%`;
    hud.progressFill.className =
      k.matchStatus === 'matched' ? 'hud-bar-fill is-matched' : 'hud-bar-fill';
    hud.zoneName.textContent = `ZONE · ${k.name} (${Math.round(k.regulation)}%)`;

    // Dynamic Objective Ribbon
    hud.objective.textContent = getObjectiveText();
    hud.objectiveBar.className = 'objective-bar';
    if (state.mode === MODE.PLAYING && k.tempState === 'CRITICAL') {
      hud.objectiveBar.classList.add('is-critical');
    } else if (state.mode === MODE.VICTORY || (state.mode === MODE.PLAYING && k.matchStatus === 'matched')) {
      hud.objectiveBar.classList.add('is-matched');
    }
  }

  function updatePlayerBlink(p, dt) {
    p.blinkTimer -= dt;
    if (p.blinkTimer <= 0) {
      if (p.isBlinking) {
        p.isBlinking = false;
        p.blinkTimer = 2.6 + Math.random() * 2.8;
      } else {
        p.isBlinking = true;
        p.blinkTimer = 0.13;
      }
    }
  }

  function resolvePlayerBounds(p) {
    // 1. Keep player cleanly inside playable floor & viewport margins
    // Account for gravity orientation so sprite never clips out at 0°, 90°, 180°, or 270°
    const depthScale =
      0.92 + ((p.y - FLOOR_BOUNDS.minY) / (FLOOR_BOUNDS.maxY - FLOOR_BOUNDS.minY)) * 0.16;
    const gSideways = state.physics && (state.physics.gravityStep === 1 || state.physics.gravityStep === 3);
    const padX = (gSideways ? FLOOR_BOUNDS.spriteHalfW + 10 : FLOOR_BOUNDS.spriteHalfW) * depthScale;
    const padTopY = state.physics && state.physics.gravityStep === 2 ? 12 : 0;
    const minScreenX = Math.max(FLOOR_BOUNDS.minX, padX);
    const maxScreenX = Math.min(FLOOR_BOUNDS.maxX, WIDTH - padX);
    const minScreenY = FLOOR_BOUNDS.minY + padTopY;
    const maxScreenY = FLOOR_BOUNDS.maxY;

    if (p.x < minScreenX) {
      p.x = minScreenX;
      if (p.vx < 0) p.vx = 0;
    } else if (p.x > maxScreenX) {
      p.x = maxScreenX;
      if (p.vx > 0) p.vx = 0;
    }

    if (p.y < minScreenY) {
      p.y = minScreenY;
      if (p.vy < 0) p.vy = 0;
    } else if (p.y > maxScreenY) {
      p.y = maxScreenY;
      if (p.vy > 0) p.vy = 0;
    }

    // 2. Smooth elliptical collision push-out around the oak stump / anvil
    const dx = p.x - ANVIL_COLLIDER.x;
    const dy = p.y - ANVIL_COLLIDER.y;
    const rx = gSideways ? ANVIL_COLLIDER.rx + 4 : ANVIL_COLLIDER.rx;
    const ry = gSideways ? ANVIL_COLLIDER.ry + 4 : ANVIL_COLLIDER.ry;
    const normDistSq = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
    if (normDistSq < 1 && normDistSq > 0.0001) {
      const scale = 1 / Math.sqrt(normDistSq);
      p.x = ANVIL_COLLIDER.x + dx * scale;
      p.y = ANVIL_COLLIDER.y + dy * scale;
      // Gently re-clamp inside outer screen walls after push-out
      p.x = clamp(p.x, minScreenX, maxScreenX);
      p.y = clamp(p.y, minScreenY, maxScreenY);
      // Cancel inward velocity component along collision normal
      const nx = dx / (rx * rx);
      const ny = dy / (ry * ry);
      const nLen = Math.hypot(nx, ny) || 1;
      const vn = (p.vx * nx + p.vy * ny) / nLen;
      if (vn < 0) {
        p.vx -= (vn * nx) / nLen;
        p.vy -= (vn * ny) / nLen;
      }
    }
  }

  function updatePlayerMovement(dt) {
    const p = state.player;
    let moveX = 0;
    let moveY = 0;

    // Keyboard input: both Arrow keys and WASD
    if (input.keys.has('ArrowLeft') || input.keys.has('KeyA')) moveX -= 1;
    if (input.keys.has('ArrowRight') || input.keys.has('KeyD')) moveX += 1;
    if (input.keys.has('ArrowUp') || input.keys.has('KeyW')) moveY -= 1;
    if (input.keys.has('ArrowDown') || input.keys.has('KeyS')) moveY += 1;

    const usingKeyboard = moveX !== 0 || moveY !== 0;
    if (usingKeyboard) {
      p.moveTarget = null;
      // Phase 12: Rotate keyboard movement direction 90° CW per gravity step
      if (state.physics && state.physics.gravityStep !== 0) {
        const rot = rotateVectorCW90(moveX, moveY, state.physics.gravityStep);
        moveX = rot.x;
        moveY = rot.y;
      }
    } else if (p.moveTarget) {
      // Optional click-to-walk on the workshop floor (always uses world coordinates)
      const tx = p.moveTarget.x - p.x;
      const ty = p.moveTarget.y - p.y;
      const dist = Math.hypot(tx, ty);
      if (dist < 10) {
        p.moveTarget = null;
      } else {
        moveX = tx / dist;
        moveY = ty / dist;
      }
    }

    // Normalize diagonal movement so speed stays uniform in all directions
    const moveMag = Math.hypot(moveX, moveY);
    if (moveMag > 1) {
      moveX /= moveMag;
      moveY /= moveMag;
    }

    const isSprinting =
      (input.keys.has('ShiftLeft') || input.keys.has('ShiftRight')) && moveMag > 0.05;
    const speedMult = isSprinting ? p.sprintMultiplier : 1;
    p.sprintRatio = damp(p.sprintRatio, isSprinting ? 1 : 0, 10, dt);

    // Subtle environmental gravity pull when gravity is rotated away from DOWN (0°)
    const ph = state.physics;
    const pullMag = ph.gravityStep === 0 ? 0 : 28 + ph.rotateFlash * 64;
    const pullX = ph.gx * pullMag;
    const pullY = ph.gy * pullMag;

    // Active dying charcoal draft push affecting player movement & repositioning
    const dr = state.draft;
    let draftForceX = 0;
    let draftForceY = 0;
    if (dr && dr.enabled && dr.strength > 0.01) {
      const gustOsc = 0.85 + Math.sin(dr.turbulencePhase * 7.5) * 0.15;
      draftForceX = dr.dir * dr.pushSpeed * dr.strength * gustOsc;
      draftForceY = Math.sin(dr.turbulencePhase * 5.2) * 28 * dr.strength;
      // If gravity is sideways, rotate part of draft force so it feels anchored to room physics
      if (ph.gravityStep === 1 || ph.gravityStep === 3) {
        draftForceX *= 0.8;
        draftForceY += dr.dir * 20 * dr.strength;
      }
    }

    // Frame-rate-independent acceleration and deceleration damping
    const targetVx = moveX * p.speedX * speedMult + pullX + draftForceX;
    const targetVy = moveY * p.speedY * speedMult + pullY + draftForceY;
    const rateX = Math.abs(targetVx) > Math.abs(p.vx) ? p.accelRate : p.decelRate;
    const rateY = Math.abs(targetVy) > Math.abs(p.vy) ? p.accelRate : p.decelRate;
    p.vx = damp(p.vx, targetVx, rateX, dt);
    p.vy = damp(p.vy, targetVy, rateY, dt);

    // Snap tiny residual velocity to zero for crisp stops
    if (Math.abs(p.vx) < 1.5 && targetVx === 0) p.vx = 0;
    if (Math.abs(p.vy) < 1.5 && targetVy === 0) p.vy = 0;

    // Integrate position and resolve screen/prop boundaries
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    resolvePlayerBounds(p);

    // Smooth visual facing flip when changing horizontal direction
    if (moveX > 0.12) {
      p.facing = 1;
    } else if (moveX < -0.12) {
      p.facing = -1;
    }
    p.visualFacing = damp(p.visualFacing, p.facing, 18, dt);

    // Animation state, stride blending, breathing, and alternating footstep dust
    const speed = Math.hypot(p.vx, p.vy);
    const maxWalk = p.speedX * speedMult;
    const movingBlendTarget = clamp(speed / 65, 0, 1);
    p.walkBlend = damp(p.walkBlend, movingBlendTarget, 12, dt);

    if (p.pumpAnim > 0.08) {
      p.animState = 'pump';
    } else if (isSprinting && speed > 45) {
      p.animState = 'run';
    } else if (speed > 20) {
      p.animState = 'walk';
    } else {
      p.animState = 'idle';
    }

    if (speed > 18) {
      const freq = 7.6 + (speed / maxWalk) * (isSprinting ? 7.4 : 4.8);
      p.walkPhase += dt * freq;
      p.stepDustTimer -= dt;
      if (p.stepDustTimer <= 0) {
        p.stepSide *= -1;
        spawnFloorDust(p.x + p.stepSide * 5, p.y, p.vx >= 0 ? 1 : -1);
        p.stepDustTimer = isSprinting ? 0.15 : 0.23;
      }
    } else {
      p.breathPhase += dt * 2.5;
    }

    updatePlayerBlink(p, dt);
    p.pumpAnim = Math.max(0, p.pumpAnim - dt * 3.8);

    // Distance check to bellows handle zone
    const distToBellows = Math.hypot(p.x - BELLOWS.interactX, (p.y - BELLOWS.interactY) * 1.15);
    p.nearBellows = distToBellows <= BELLOWS.interactRadius;
  }

  function triggerCoreOverheatEnd(reason) {
    // Burst molten orange-white sparks outward from the kiln mouth on core failure
    for (let i = 0; i < 28; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 60 + Math.random() * 145;
      state.nodeSparks.push({
        x: KILN.mouthX + (Math.random() - 0.5) * 20,
        y: KILN.y + 102,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 45,
        r: 2.0 + Math.random() * 3.0,
        life: 0,
        maxLife: 0.55 + Math.random() * 0.55,
        color: i % 2 === 0 ? '#fff0c4' : '#ff5233',
      });
    }
    state.kiln.zoneCompleteFlash = 1;
    state.kiln.tempState = 'CRITICAL';
    triggerGameOver(reason);
  }

  function triggerGameOver(reason) {
    state.stability = 0;
    state.mode = MODE.GAMEOVER;
    state.failReason = reason;
    state.screenShake = 9;
    state.flashAlpha = 0.28;
    if (state.score > state.highScore) {
      state.highScore = Math.floor(state.score);
      saveHighScore(state.highScore);
    }
    updateControlLabels();
    syncDomHud(true);
    audio.playEndTone(false);
  }

  function updateAmbientParticles(dt) {
    const heatNorm = clamp((state.temperature - TEMP_MIN) / (TEMP_MAX - TEMP_MIN), 0, 1);
    const ph = state.physics;
    // Decay gravity shift flash and smoothly interpolate compass/lantern angle
    ph.rotateFlash = Math.max(0, ph.rotateFlash - dt * 1.15);
    const targetRad = (ph.rotationCount * Math.PI) / 2;
    ph.visualGravityAngle = damp(ph.visualGravityAngle, targetRad, 8.5, dt);

    // Spawn rising embers proportional to forge heat (buoyancy opposes current gravity direction)
    const draftX = ph.charcoalDrafts ? ph.draftWindX : 0;
    const emberSpawnRate = (state.level === 1 ? 5.5 : 7) + heatNorm * (state.level === 1 ? 14 : 22);
    if (Math.random() < dt * emberSpawnRate) {
      spawnEmber(false, false);
    }
    for (let i = state.embers.length - 1; i >= 0; i--) {
      const e = state.embers[i];
      e.life += dt;
      const buoySpeed = Math.abs(e.vy) || 60;
      const rotVel = rotateVectorCW90(e.vx, -buoySpeed, ph.gravityStep);
      e.x += (rotVel.x + draftX) * dt + Math.sin(state.time * 6 + e.hueShift * 10) * 10 * dt;
      e.y += rotVel.y * dt;
      e.vx *= 0.985;
      if (e.life >= e.maxLife || e.y < 120 || e.y > HEIGHT - 8 || e.x < 8 || e.x > WIDTH - 8) {
        state.embers.splice(i, 1);
      }
    }

    // Smoke wisps rising opposite gravity
    if (Math.random() < dt * (4 + (1 - heatNorm) * 4)) {
      spawnSmoke(false);
    }
    for (let i = state.smoke.length - 1; i >= 0; i--) {
      const s = state.smoke[i];
      s.life += dt;
      const smokeSpd = Math.abs(s.vy) || 30;
      const rotS = rotateVectorCW90(s.vx, -smokeSpd, ph.gravityStep);
      s.x += rotS.x * dt + Math.sin(state.time * 1.5 + i) * 5 * dt;
      s.y += rotS.y * dt;
      s.r += s.growth * dt;
      if (s.life >= s.maxLife || s.y < 16 || s.y > HEIGHT + 20 || s.x < -30 || s.x > WIDTH + 30) {
        state.smoke.splice(i, 1);
      }
    }

    // Workshop floating dust motes
    for (const d of state.dustMotes) {
      d.x += d.vx * dt + Math.sin(state.time + d.phase) * 8 * dt;
      d.y += d.vy * dt;
      if (d.y < 52) {
        d.y = HEIGHT - 28;
        d.x = Math.random() * WIDTH;
      }
      if (d.x < -10) d.x = WIDTH + 10;
      if (d.x > WIDTH + 10) d.x = -10;
    }

    // Bellows air stream particles
    for (let i = state.airStream.length - 1; i >= 0; i--) {
      const a = state.airStream[i];
      a.life += dt;
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.r += dt * 10;
      if (a.life >= a.maxLife) {
        state.airStream.splice(i, 1);
      }
    }

    // Decay pyrometer node pulse & kiln match feedback timers
    for (const node of state.pyrometer.nodes) {
      node.pulse = Math.max(0, node.pulse - dt * 2.8);
    }
    state.pyrometer.resonancePulse = Math.max(0, state.pyrometer.resonancePulse - dt * 2.0);
    state.kiln.matchFlash = Math.max(0, state.kiln.matchFlash - dt * 1.8);
    state.kiln.mismatchFlash = Math.max(0, state.kiln.mismatchFlash - dt * 2.0);
    state.kiln.buzzTimer = Math.max(0, state.kiln.buzzTimer - dt);
    state.kiln.zoneCompleteFlash = Math.max(0, state.kiln.zoneCompleteFlash - dt * 1.4);
    state.kiln.feedbackTimer = Math.max(0, state.kiln.feedbackTimer - dt);
    state.kiln.tempDeltaFlash = Math.max(0, state.kiln.tempDeltaFlash - dt * 1.15);
    if (state.kiln.matchStatus === 'matched') {
      state.kiln.signalPhase = (state.kiln.signalPhase + dt * 1.35) % 1;
    }

    // Update colored filament node sparks (accelerated along rotated gravity vector)
    for (let i = state.nodeSparks.length - 1; i >= 0; i--) {
      const sp = state.nodeSparks[i];
      sp.life += dt;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vx += ph.gx * 90 * dt;
      sp.vy += ph.gy * 90 * dt;
      if (sp.life >= sp.maxLife) {
        state.nodeSparks.splice(i, 1);
      }
    }

    // Emit subtle warning sparks from fragile core while DANGER or CRITICAL
    if (
      state.mode === MODE.PLAYING &&
      (k.tempState === 'CRITICAL' || k.tempState === 'DANGER') &&
      Math.random() < dt * (k.tempState === 'CRITICAL' ? 14 : 4.5)
    ) {
      state.nodeSparks.push({
        x: KILN.mouthX + (Math.random() - 0.5) * 18,
        y: KILN.y + 102 + (Math.random() - 0.5) * 12,
        vx: (Math.random() - 0.5) * 58,
        vy: -(32 + Math.random() * 68),
        r: 1.4 + Math.random() * 2.0,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.35,
        color: k.tempState === 'CRITICAL' ? '#ff644a' : '#ffbf59',
      });
    }

    // Player footstep dust puffs (drift subtly with gravity)
    for (let i = state.floorDust.length - 1; i >= 0; i--) {
      const fd = state.floorDust[i];
      fd.life += dt;
      fd.x += (fd.vx + ph.gx * 16) * dt;
      fd.y += (fd.vy + ph.gy * 16) * dt;
      fd.r += dt * 8;
      if (fd.life >= fd.maxLife) {
        state.floorDust.splice(i, 1);
      }
    }
  }

  // Rendering pipeline
  function render() {
    ctx.save();

    // Subtle micro screen shake when pumping bellows / overheating
    if (state.screenShake > 0.1) {
      const sx = (Math.random() - 0.5) * state.screenShake;
      const sy = (Math.random() - 0.5) * state.screenShake;
      ctx.translate(sx, sy);
    }

    // 1. Pre-rendered static blacksmith bellows room
    ctx.drawImage(bgCanvas, 0, 0);

    // 2. Dynamic forge light glow wash over walls & flagstones
    const heatNorm = clamp((state.temperature - TEMP_MIN) / (TEMP_MAX - TEMP_MIN), 0, 1);
    const flicker =
      Math.sin(state.time * 13.7) * 0.04 +
      Math.sin(state.time * 27.3) * 0.025 +
      state.bellows.airPulse * 0.18;
    const glowPower = clamp(0.18 + heatNorm * 0.68 + flicker, 0.12, 1.0);

    drawForgeAmbientGlow(ctx, glowPower, heatNorm);

    // 3. Water shimmer inside left industrial quenching tank
    drawQuenchWater(ctx, 16, 336, glowPower);

    // 4. Firebox coals, flames, smoke wisps & rising embers
    drawFireboxContents(ctx, heatNorm, glowPower);

    // 4b. Two-Node Cinder-Hearth Pyrometer Filament Mechanism & Color Swatch Trays
    drawCinderHearthNodes(ctx, heatNorm, glowPower);

    // 5. Glowing annealing kiln interior, bars & live pyrometer machines
    drawKilnGlow(ctx, heatNorm, glowPower);
    drawPyrometerMachinesLive(ctx, heatNorm, glowPower);

    // 6. Giant leather bellows (animated compression + rope lever + tuyere air blast)
    drawAnimatedBellows(ctx, state.bellows.compression, glowPower);

    // 7. Air stream blast particles
    drawAirStream(ctx);

    // 8. Hanging iron lantern (gently swinging beneath upper steel catwalk)
    drawHangingLantern(ctx, 514, 178);

    // 8. Footstep dust puffs
    drawFloorDust(ctx);

    // 9. Depth-sorted foreground entities: Player Sprite & Anvil on Oak Stump
    const anvilY = 446;
    if (state.player.y < anvilY) {
      drawPlayerSprite(ctx, state.player, glowPower, heatNorm);
      drawAnvilAssembly(ctx, 766, anvilY, glowPower);
    } else {
      drawAnvilAssembly(ctx, 766, anvilY, glowPower);
      drawPlayerSprite(ctx, state.player, glowPower, heatNorm);
    }

    // 10. Floating workshop dust motes
    drawDustMotes(ctx, glowPower);

    // 10b. Active dying charcoal draft warnings, wind lanes & rushing ash/ember gusts
    drawCharcoalDrafts(ctx);

    // 11. Subtle diegetic vignette + overheating tint
    drawAtmosphereOverlay(ctx, heatNorm);

    // 12. Diegetic bellows interact prompt during gameplay (avoid duplicate during Step 2 tutorial pointer)
    const showTutPump =
      state.level === 1 &&
      state.tutorial.active &&
      !state.tutorial.completed &&
      !state.tutorial.dismissed &&
      state.tutorial.step === 2;
    if (state.mode === MODE.PLAYING && state.player.nearBellows && !showTutPump) {
      drawBellowsPrompt(ctx);
    }

    // 13. Brass Ember Pyrometer gauge, Kiln Zone Recipe plaque, status plaque & Level 1 guide
    drawPyrometerGauge(ctx, heatNorm);
    drawKilnZonePlaque(ctx);
    drawStatusPlaque(ctx);
    drawLevel1Tutorial(ctx);

    // 14. Modal overlays for Menu, Paused, and Game Over
    if (state.mode === MODE.MENU) {
      drawMenuOverlay(ctx);
    } else if (state.mode === MODE.PAUSED) {
      drawPausedOverlay(ctx);
    } else if (state.mode === MODE.GAMEOVER) {
      drawGameOverOverlay(ctx);
    }

    // Brief warm screen flash on start/gameover
    if (state.flashAlpha > 0.01) {
      ctx.fillStyle = `rgba(255, 165, 80, ${state.flashAlpha})`;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }

    ctx.restore();
  }

  function drawForgeAmbientGlow(g, glowPower, heatNorm) {
    g.save();
    g.globalCompositeOperation = 'lighter';

    // Warm wall & room illumination radiating out from hearth
    const roomGrad = g.createRadialGradient(
      HEARTH.centerX,
      HEARTH.fireY - 6,
      20,
      HEARTH.centerX + 40,
      HEARTH.fireY + 20,
      460
    );
    const r = 255;
    const gr = Math.floor(lerp(90, 148, heatNorm));
    const b = Math.floor(lerp(24, 52, heatNorm));
    roomGrad.addColorStop(0, `rgba(${r}, ${gr + 35}, ${b + 35}, ${0.28 * glowPower})`);
    roomGrad.addColorStop(0.32, `rgba(${r}, ${gr}, ${b}, ${0.18 * glowPower})`);
    roomGrad.addColorStop(0.7, `rgba(215, 72, 20, ${0.07 * glowPower})`);
    roomGrad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = roomGrad;
    g.fillRect(0, 0, WIDTH, HEIGHT);

    // Flagstone bounce pool right beneath forge opening
    const floorPool = g.createRadialGradient(
      HEARTH.centerX + 12,
      392,
      14,
      HEARTH.centerX + 20,
      412,
      270
    );
    floorPool.addColorStop(0, `rgba(255, 138, 46, ${0.38 * glowPower})`);
    floorPool.addColorStop(0.55, `rgba(220, 74, 18, ${0.15 * glowPower})`);
    floorPool.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = floorPool;
    g.beginPath();
    g.ellipse(HEARTH.centerX + 20, 412, 272, 82, 0, 0, Math.PI * 2);
    g.fill();

    // Warm ember glow seeping up through embedded steel floor grate
    const grateGlow = g.createRadialGradient(211, 387, 6, 211, 387, 94);
    grateGlow.addColorStop(0, `rgba(255, 118, 28, ${0.28 * glowPower})`);
    grateGlow.addColorStop(0.6, `rgba(220, 64, 14, ${0.12 * glowPower})`);
    grateGlow.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grateGlow;
    g.fillRect(126, 372, 170, 32);

    // Secondary orange & ember wash radiating from the Glowing Annealing Kiln
    const kilnGlow = g.createRadialGradient(
      KILN.mouthX,
      KILN.mouthY,
      12,
      KILN.mouthX - 10,
      KILN.mouthY + 18,
      250
    );
    kilnGlow.addColorStop(0, `rgba(255, 152, 48, ${0.34 * glowPower})`);
    kilnGlow.addColorStop(0.42, `rgba(240, 88, 22, ${0.17 * glowPower})`);
    kilnGlow.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = kilnGlow;
    g.fillRect(460, 120, 500, 420);

    // Floor bounce reflection spilling forward out of kiln mouth
    const kilnFloor = g.createRadialGradient(KILN.mouthX, 374, 8, KILN.mouthX, 392, 138);
    kilnFloor.addColorStop(0, `rgba(255, 136, 40, ${0.32 * glowPower})`);
    kilnFloor.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = kilnFloor;
    g.beginPath();
    g.ellipse(KILN.mouthX, 390, 142, 44, 0, 0, Math.PI * 2);
    g.fill();

    g.restore();
  }

  function drawQuenchWater(g, x, y, glowPower) {
    const cx = x + 39;
    const cy = y + 3;
    const waterGrad = g.createRadialGradient(cx - 8, cy, 3, cx, cy, 34);
    waterGrad.addColorStop(0, '#2c485c');
    waterGrad.addColorStop(0.7, '#162733');
    waterGrad.addColorStop(1, '#0c151c');
    g.fillStyle = waterGrad;
    g.beginPath();
    g.ellipse(cx, cy, 32, 6.8, 0, 0, Math.PI * 2);
    g.fill();

    // Subtle warm forge reflection ripple
    const rippleOffset = Math.sin(state.time * 2.5) * 3;
    g.strokeStyle = `rgba(255, 156, 74, ${0.22 + glowPower * 0.28})`;
    g.lineWidth = 1.3;
    g.beginPath();
    g.ellipse(cx - 6 + rippleOffset * 0.25, cy, 12 + rippleOffset * 0.35, 2.4, 0, 0, Math.PI * 2);
    g.stroke();
  }

  function drawKilnGlow(g, heatNorm, glowPower) {
    const { x, y, w, h } = KILN;
    const cx = x + w * 0.5;
    const mouthBottom = y + h - 18;
    const pulse = 0.86 + Math.sin(state.time * 7.2) * 0.08 + Math.sin(state.time * 15.1) * 0.06;
    const intensity = clamp((0.35 + heatNorm * 0.65) * pulse, 0.22, 1);

    // Incandescent arched kiln interior chamber
    g.save();
    g.beginPath();
    g.moveTo(cx - 28, mouthBottom);
    g.lineTo(cx - 28, y + 78);
    g.arc(cx, y + 78, 28, Math.PI, 0, false);
    g.lineTo(cx + 28, mouthBottom);
    g.closePath();

    const kilnGrad = g.createRadialGradient(cx, mouthBottom - 18, 4, cx, y + 84, 52);
    kilnGrad.addColorStop(0, `rgba(255, 244, 180, ${0.95 * intensity})`);
    kilnGrad.addColorStop(0.45, `rgba(255, 134, 30, ${0.9 * intensity})`);
    kilnGrad.addColorStop(0.85, `rgba(176, 42, 10, ${0.85 * intensity})`);
    kilnGrad.addColorStop(1, 'rgba(65, 16, 8, 0.92)');
    g.fillStyle = kilnGrad;
    g.fill();

    // Subtle rising internal flame tongues inside kiln
    for (let i = -1; i <= 1; i++) {
      const fx = cx + i * 13;
      const fh = (22 + heatNorm * 22) + Math.sin(state.time * (9 + i * 2) + i * 3) * 6;
      g.fillStyle = `rgba(255, 214, 96, ${0.42 * intensity})`;
      g.beginPath();
      g.moveTo(fx - 7, mouthBottom);
      g.quadraticCurveTo(fx + Math.sin(state.time * 11 + i) * 4, mouthBottom - fh * 0.6, fx, mouthBottom - fh);
      g.quadraticCurveTo(fx + 6, mouthBottom - fh * 0.5, fx + 7, mouthBottom);
      g.closePath();
      g.fill();
    }

    // Cast-iron protective cross-bars silhouetted in front of the glowing kiln mouth
    // Phase 6: Fragile glowing crystal core suspended inside kiln chamber
    const coreTemp = state.kiln.coreTemp;
    const coreNorm = clamp((coreTemp - KILN_TEMP.MIN) / (KILN_TEMP.MELT - KILN_TEMP.MIN), 0, 1);
    const coreIsCrit = state.kiln.tempState === 'CRITICAL';
    const coreIsDanger = state.kiln.tempState === 'DANGER';
    const coreJitter = coreIsCrit
      ? Math.sin(state.time * 62) * 2.4
      : coreIsDanger
        ? Math.sin(state.time * 28) * 1.0
        : 0;
    const coreY = y + 102 + Math.sin(state.time * 2.6) * 2.2;
    const coreR = 11.5 + coreNorm * 4 + (coreIsCrit ? Math.sin(state.time * 18) * 1.8 : 0);

    g.save();
    g.translate(cx + coreJitter, coreY);
    const cHalo = g.createRadialGradient(0, 0, 2, 0, 0, coreR * 2.1);
    if (coreIsCrit) {
      cHalo.addColorStop(0, 'rgba(255, 250, 232, 0.98)');
      cHalo.addColorStop(0.45, 'rgba(255, 72, 42, 0.72)');
      cHalo.addColorStop(1, 'rgba(255, 36, 18, 0)');
    } else if (coreIsDanger) {
      cHalo.addColorStop(0, 'rgba(255, 238, 170, 0.92)');
      cHalo.addColorStop(0.5, 'rgba(255, 134, 34, 0.62)');
      cHalo.addColorStop(1, 'rgba(255, 92, 22, 0)');
    } else if (state.kiln.tempState === 'COLD') {
      cHalo.addColorStop(0, 'rgba(205, 238, 255, 0.85)');
      cHalo.addColorStop(0.5, 'rgba(72, 168, 232, 0.55)');
      cHalo.addColorStop(1, 'rgba(42, 118, 188, 0)');
    } else {
      cHalo.addColorStop(0, 'rgba(232, 255, 220, 0.9)');
      cHalo.addColorStop(0.5, 'rgba(110, 236, 162, 0.5)');
      cHalo.addColorStop(1, 'rgba(62, 200, 128, 0)');
    }
    g.fillStyle = cHalo;
    g.beginPath();
    g.arc(0, 0, coreR * 2.1, 0, Math.PI * 2);
    g.fill();

    // Diamond fragile core crystal body with containment ring & fracture cracks
    const integrityPct = clamp(state.kiln.coreIntegrity / 100, 0, 1);
    const orbitRot = state.time * (coreIsCrit ? 3.8 : coreIsDanger ? 2.1 : 1.0);

    // Rotating delicate brass containment halo ring around fragile core
    g.save();
    g.rotate(orbitRot);
    g.strokeStyle = coreIsCrit
      ? 'rgba(255, 118, 92, 0.92)'
      : coreIsDanger
        ? 'rgba(255, 198, 96, 0.78)'
        : 'rgba(182, 255, 214, 0.62)';
    g.lineWidth = 1.4;
    g.beginPath();
    g.ellipse(0, 0, coreR * 1.42, coreR * 0.52, 0, 0, Math.PI * 2);
    g.stroke();
    // Tiny orbiting containment bead
    g.fillStyle = coreIsCrit ? '#fff2d8' : '#ffe49e';
    g.beginPath();
    g.arc(coreR * 1.42, 0, 2.0, 0, Math.PI * 2);
    g.fill();
    g.restore();

    g.fillStyle = coreIsCrit
      ? '#fff2e8'
      : coreIsDanger
        ? '#ffd98a'
        : state.kiln.tempState === 'COLD'
          ? '#a3dcff'
          : '#c8ffe0';
    g.beginPath();
    g.moveTo(0, -coreR);
    g.lineTo(coreR * 0.78, 0);
    g.lineTo(0, coreR);
    g.lineTo(-coreR * 0.78, 0);
    g.closePath();
    g.fill();

    // Inner bright crystal facet reflection
    g.fillStyle = 'rgba(255, 255, 255, 0.58)';
    g.beginPath();
    g.moveTo(0, -coreR * 0.78);
    g.lineTo(coreR * 0.34, -coreR * 0.08);
    g.lineTo(0, coreR * 0.14);
    g.lineTo(-coreR * 0.28, -coreR * 0.1);
    g.closePath();
    g.fill();

    // Dynamic thermal fracture lines appear when core stability drops below 78%
    if (integrityPct < 0.78) {
      g.strokeStyle = coreIsCrit ? '#ff2b1c' : '#ff7b3b';
      g.lineWidth = integrityPct < 0.38 ? 1.8 : 1.2;
      g.beginPath();
      g.moveTo(-coreR * 0.22, -coreR * 0.42);
      g.lineTo(coreR * 0.08, -coreR * 0.04);
      g.lineTo(-coreR * 0.18, coreR * 0.36);
      if (integrityPct < 0.48) {
        g.moveTo(coreR * 0.08, -coreR * 0.04);
        g.lineTo(coreR * 0.42, coreR * 0.22);
      }
      g.stroke();
    }

    g.strokeStyle = coreIsCrit ? '#ff3824' : coreIsDanger ? '#ff8b2e' : '#3de88c';
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(0, -coreR);
    g.lineTo(coreR * 0.78, 0);
    g.lineTo(0, coreR);
    g.lineTo(-coreR * 0.78, 0);
    g.closePath();
    g.stroke();
    g.restore();

    g.fillStyle = '#1b1514';
    g.fillRect(cx - 12, y + 52, 4, mouthBottom - (y + 52));
    g.fillRect(cx + 8, y + 52, 4, mouthBottom - (y + 52));
    g.fillRect(cx - 30, y + 86, 60, 4.5);

    // Hot orange rim light hugging kiln iron arch & side bands
    g.strokeStyle = `rgba(255, 164, 72, ${0.22 + glowPower * 0.36})`;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(cx, y + 76, 33, Math.PI, 0, false);
    g.stroke();

    // Small glowing upper vent slit above kiln mouth (tracks color match state)
    const kState = state.kiln;
    const isMatched = kState.matchStatus === 'matched';
    g.fillStyle = isMatched
      ? `rgba(110, 240, 168, ${0.65 + intensity * 0.35})`
      : kState.matchStatus === 'wrong' && Math.sin(state.time * 10) > 0
        ? 'rgba(255, 76, 56, 0.92)'
        : `rgba(255, 148, 42, ${0.5 + intensity * 0.45})`;
    g.fillRect(cx - 14, y + 36, 28, 3);

    // Live Kiln Zone Regulation progress bar mounted across Kiln II iron band
    if (state.mode !== MODE.MENU) {
      const regX = x + 16;
      const regY = y + 76;
      const regW = w - 32;
      const regH = 6.5;
      g.fillStyle = 'rgba(12, 8, 7, 0.85)';
      roundRectPath(g, regX, regY, regW, regH, 3);
      g.fill();
      const fillPct = clamp(kState.regulation / 100, 0, 1);
      if (fillPct > 0.01) {
        g.fillStyle = isMatched ? '#62f0a0' : '#f0a642';
        roundRectPath(g, regX + 1, regY + 1, (regW - 2) * fillPct, regH - 2, 2.5);
        g.fill();
      }
      g.strokeStyle = isMatched ? 'rgba(110, 240, 168, 0.8)' : 'rgba(220, 140, 62, 0.45)';
      g.lineWidth = 1;
      roundRectPath(g, regX, regY, regW, regH, 3);
      g.stroke();

      // Golden zone-complete halo burst around kiln mouth
      if (kState.zoneCompleteFlash > 0.02) {
        g.save();
        g.globalCompositeOperation = 'lighter';
        const burst = g.createRadialGradient(cx, y + 92, 6, cx, y + 92, 95);
        burst.addColorStop(0, `rgba(255, 232, 128, ${kState.zoneCompleteFlash * 0.65})`);
        burst.addColorStop(1, 'rgba(255, 160, 48, 0)');
        g.fillStyle = burst;
        g.beginPath();
        g.arc(cx, y + 92, 95, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }

      // Animated energy pulse traveling along thermocouple conduit from hearth to Kiln II when matched
      if (isMatched) {
        const t = kState.signalPhase;
        const px = lerp(312, KILN.mouthX, t);
        const py = 219;
        g.save();
        g.globalCompositeOperation = 'lighter';
        const pGrad = g.createRadialGradient(px, py, 1, px, py, 14);
        pGrad.addColorStop(0, 'rgba(130, 255, 186, 0.95)');
        pGrad.addColorStop(1, 'rgba(60, 232, 140, 0)');
        g.fillStyle = pGrad;
        g.beginPath();
        g.arc(px, py, 14, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
    }
    g.restore();

    // Phase 6: Vertical brass & glass Fragile Core Thermometer bolted to Kiln II left face
    drawKilnCoreThermometer(g, x + 12, y + 18);
  }

  function drawKilnCoreThermometer(g, tx, ty) {
    const k = state.kiln;
    const tw = 10;
    const th = 92;
    const tempToY = (temp) =>
      ty + th - clamp((temp - KILN_TEMP.MIN) / (KILN_TEMP.MELT - KILN_TEMP.MIN), 0, 1) * th;

    g.save();
    // Dark riveted housing bezel
    g.fillStyle = 'rgba(16, 12, 11, 0.92)';
    roundRectPath(g, tx - 4, ty - 14, tw + 8, th + 32, 5);
    g.fill();
    g.strokeStyle =
      k.tempState === 'CRITICAL'
        ? '#ff523d'
        : k.tempState === 'DANGER'
          ? '#ff9d3b'
          : k.tempState === 'SAFE'
            ? '#62f0a0'
            : '#6bb8e8';
    g.lineWidth = k.tempState === 'CRITICAL' ? 2 : 1.4;
    g.stroke();

    // Top "MELT" cap label
    g.font = 'bold 6px "Trebuchet MS", sans-serif';
    g.fillStyle = k.tempState === 'CRITICAL' ? '#ff7c6e' : '#ff9982';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('MELT', tx + tw * 0.5, ty - 7);

    // Colored safe / danger background scale bands inside glass tube
    g.fillStyle = 'rgba(72, 156, 224, 0.28)'; // Cold
    g.fillRect(tx, tempToY(KILN_TEMP.SAFE_LOW), tw, tempToY(KILN_TEMP.MIN) - tempToY(KILN_TEMP.SAFE_LOW));
    g.fillStyle = 'rgba(61, 232, 140, 0.32)'; // Safe band
    g.fillRect(tx, tempToY(KILN_TEMP.SAFE_HIGH), tw, tempToY(KILN_TEMP.SAFE_LOW) - tempToY(KILN_TEMP.SAFE_HIGH));
    g.fillStyle = 'rgba(255, 148, 42, 0.32)'; // Danger
    g.fillRect(tx, tempToY(KILN_TEMP.DANGER_HIGH), tw, tempToY(KILN_TEMP.SAFE_HIGH) - tempToY(KILN_TEMP.DANGER_HIGH));
    g.fillStyle = 'rgba(255, 58, 40, 0.42)'; // Critical / Melt
    g.fillRect(tx, ty, tw, tempToY(KILN_TEMP.DANGER_HIGH) - ty);

    // Live mercury/plasma temperature column
    const fillY = tempToY(k.coreTemp);
    const fillH = ty + th - fillY;
    const fillColor =
      k.tempState === 'CRITICAL'
        ? '#ff3d2e'
        : k.tempState === 'DANGER'
          ? '#ff942e'
          : k.tempState === 'SAFE'
            ? '#4ef09c'
            : '#6ec4ff';
    if (fillH > 1) {
      g.fillStyle = fillColor;
      roundRectPath(g, tx + 2, fillY, tw - 4, fillH, 2);
      g.fill();
    }

    // Crisp horizontal MELT limit line
    g.strokeStyle = '#fff0ea';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(tx - 1, ty + 1);
    g.lineTo(tx + tw + 1, ty + 1);
    g.stroke();

    // Numeric core °C readout at bottom
    g.font = 'bold 7px "Consolas", monospace';
    g.fillStyle = '#fff2d8';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(`${Math.round(k.coreTemp)}°`, tx + tw * 0.5, ty + th + 9);

    // Floating +58°C / -48°C delta popup next to thermometer
    if (k.tempDeltaFlash > 0.04 && k.tempDeltaText) {
      g.globalAlpha = Math.min(1, k.tempDeltaFlash * 1.3);
      g.font = 'bold 10px "Consolas", monospace';
      g.fillStyle = k.tempDeltaColor;
      g.textAlign = 'right';
      g.fillText(k.tempDeltaText, tx - 7, fillY - (1 - k.tempDeltaFlash) * 14);
    }

    g.restore();
  }

  function drawPyrometerMachinesLive(g, heatNorm, glowPower) {
    // --- A. Main Floor-Deck Cabinet (PYRO-UNIT IV at x=824..914, y=228..350) ---
    const cx = 824;
    const cy = 228;
    const cw = 90;

    // 1. Twin analog brass dial gauges
    const drawMiniDial = (dx, dy, r, norm, color) => {
      g.fillStyle = '#120c0a';
      g.beginPath();
      g.arc(dx, dy, r, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#c49242';
      g.lineWidth = 2;
      g.stroke();

      // Warm backlit dial face arc
      g.strokeStyle = color;
      g.lineWidth = 2.4;
      g.beginPath();
      g.arc(dx, dy, r - 4, Math.PI * 0.8, Math.PI * 2.2);
      g.stroke();

      // Live jittering needle
      const jitter = Math.sin(state.time * 22 + dx) * 0.04 * (0.4 + norm);
      const ang = Math.PI * 0.8 + clamp(norm, 0, 1) * (Math.PI * 1.4) + jitter;
      g.strokeStyle = '#ffeed0';
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(dx, dy);
      g.lineTo(dx + Math.cos(ang) * (r - 4), dy + Math.sin(ang) * (r - 4));
      g.stroke();
      g.fillStyle = '#e0ae5c';
      g.beginPath();
      g.arc(dx, dy, 2, 0, Math.PI * 2);
      g.fill();
    };

    const pressureNorm = clamp(0.18 + state.bellows.compression * 0.72 + state.bellows.airPulse * 0.25, 0, 1);
    drawMiniDial(cx + 28, cy + 48, 13.5, heatNorm, heatNorm > 0.8 ? '#ff5233' : '#f2b84b');
    drawMiniDial(cx + 62, cy + 48, 13.5, pressureNorm, '#d98c3f');

    // 2. Glowing amber Nixie/tube temperature readout strip
    const barX = cx + 16;
    const barY = cy + 69;
    const segs = 10;
    const litSegs = Math.round(clamp(heatNorm, 0, 1) * segs);
    for (let i = 0; i < segs; i++) {
      const lit = i < litSegs;
      g.fillStyle = lit
        ? i >= 8
          ? '#ff4e2a'
          : i >= 5
            ? '#ffb53d'
            : '#e08232'
        : '#221a18';
      roundRectPath(g, barX + i * 6, barY, 4.5, 11, 1);
      g.fill();
    }

    // 3. Status / alarm pilot lamps at bottom bezel (left=healthy, mid=optimal/resonance, right=overheat)
    const isCritical = state.temperature > OVERHEAT_WARN;
    const isCold = state.temperature < FREEZE_WARN;
    const alarmPulse = Math.sin(state.time * 12) > 0;
    const nodeACol = FILAMENT_COLORS[state.pyrometer.nodes[0].colorIndex];
    const nodeBCol = FILAMENT_COLORS[state.pyrometer.nodes[1].colorIndex];
    const lamps = [
      { x: cx + 22, on: !isCritical && !isCold, color: '#6fd87c', dim: '#1f3322' },
      { x: cx + 45, on: state.inOptimalZone || state.pyrometer.resonance, color: state.pyrometer.resonance ? nodeACol.glow : '#ffd859', dim: '#382d16' },
      { x: cx + 68, on: isCritical && alarmPulse, color: '#ff4830', dim: '#381915' },
    ];
    // Mini filament sync indicator dots flanking the nameplate (2 on Level 1, 4 on Level 2+)
    const cabCount = state.pyrometer.nodeCount || 2;
    if (cabCount === 4) {
      const dotXs = [cx + 9, cx + 15, cx + cw - 15, cx + cw - 9];
      for (let i = 0; i < 4; i++) {
        g.fillStyle = FILAMENT_COLORS[state.pyrometer.nodes[i].colorIndex].hex;
        g.beginPath();
        g.arc(dotXs[i], cy + 21.5, 2.0, 0, Math.PI * 2);
        g.fill();
      }
    } else {
      g.fillStyle = nodeACol.hex;
      g.beginPath();
      g.arc(cx + 12, cy + 21.5, 2.5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = nodeBCol.hex;
      g.beginPath();
      g.arc(cx + cw - 12, cy + 21.5, 2.5, 0, Math.PI * 2);
      g.fill();
    }
    for (const lamp of lamps) {
      g.fillStyle = lamp.on ? lamp.color : lamp.dim;
      g.beginPath();
      g.arc(lamp.x, cy + 111, 3.6, 0, Math.PI * 2);
      g.fill();
      if (lamp.on) {
        g.save();
        g.fillStyle = lamp.color;
        g.globalAlpha = 0.28;
        g.beginPath();
        g.arc(lamp.x, cy + 111, 7.5, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
    }

    // --- B. Bellows Pressure Regulator Gauge on Furnace Right Pier (x=292, y=224) ---
    drawMiniDial(309, 241, 10.5, pressureNorm, '#f0a642');
    g.fillStyle = state.bellows.airPulse > 0.2 ? '#ffcb52' : '#4a351d';
    g.beginPath();
    g.arc(309, 258, 2.5, 0, Math.PI * 2);
    g.fill();

    // --- C. Overhead Optical Pyrometer Sensor Arm mounted on Catwalk Rail ---
    const armX = 392;
    const armY = 132;
    // Mounting post & brass sensor head aimed diagonally down into furnace firebox
    g.fillStyle = '#332d2b';
    g.fillRect(armX - 4, armY, 8, 30);
    g.save();
    g.translate(armX, armY + 2);
    g.rotate(2.42);
    g.fillStyle = '#6b4d27';
    roundRectPath(g, -4, -6, 22, 12, 3);
    g.fill();
    g.fillStyle = '#d9ad5b';
    g.fillRect(14, -5, 5, 10);
    // Subtle glowing optical sensor lens aimed at coals
    g.fillStyle = heatNorm > 0.72 ? '#ff6433' : '#ffd25c';
    g.beginPath();
    g.arc(19, 0, 3.2, 0, Math.PI * 2);
    g.fill();
    g.restore();

    // Ultra-subtle warm amber optical sight cone scanning the furnace hearth
    g.save();
    g.globalCompositeOperation = 'lighter';
    const coneGrad = g.createLinearGradient(armX - 12, armY + 14, HEARTH.centerX + 20, HEARTH.fireY);
    coneGrad.addColorStop(0, `rgba(255, 198, 96, ${0.12 + glowPower * 0.1})`);
    coneGrad.addColorStop(1, 'rgba(255, 118, 28, 0)');
    g.fillStyle = coneGrad;
    g.beginPath();
    g.moveTo(armX - 12, armY + 14);
    g.lineTo(HEARTH.centerX - 12, HEARTH.fireY + 4);
    g.lineTo(HEARTH.centerX + 54, HEARTH.fireY + 4);
    g.closePath();
    g.fill();
    g.restore();

    void cw;
  }

  function drawFireboxContents(g, heatNorm, glowPower) {
    // 1. Rising dark soot smoke inside hood
    for (const s of state.smoke) {
      const t = s.life / s.maxLife;
      const alpha = s.alpha * Math.sin(t * Math.PI) * (0.75 + (1 - heatNorm) * 0.35);
      g.fillStyle = `rgba(46, 36, 32, ${alpha})`;
      g.beginPath();
      g.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      g.fill();
    }

    // 2. Intense core firebox backlight
    const coreGrad = g.createRadialGradient(
      HEARTH.centerX,
      HEARTH.fireY + 6,
      10,
      HEARTH.centerX,
      HEARTH.fireY - 10,
      92
    );
    coreGrad.addColorStop(0, `rgba(255, 240, 175, ${0.35 + glowPower * 0.5})`);
    coreGrad.addColorStop(0.42, `rgba(255, 118, 28, ${0.22 + glowPower * 0.48})`);
    coreGrad.addColorStop(1, 'rgba(180, 40, 10, 0)');
    g.fillStyle = coreGrad;
    g.fillRect(136, 200, 148, 132);

    // 3. Layered animated forge flames
    const flameCount = 7;
    for (let i = 0; i < flameCount; i++) {
      const frac = i / (flameCount - 1);
      const fx = HEARTH.leftX + 34 + frac * (HEARTH.rightX - HEARTH.leftX - 68);
      const wave = Math.sin(state.time * (8.5 + i * 1.1) + i * 2.1);
      const h = (26 + heatNorm * 60 + state.bellows.airPulse * 28) * (0.75 + Math.sin(frac * Math.PI) * 0.52) + wave * 9;
      const w = 16 + heatNorm * 12;

      // Outer orange tongue
      g.fillStyle = `rgba(255, 102, 20, ${0.52 + heatNorm * 0.34})`;
      g.beginPath();
      g.moveTo(fx - w, HEARTH.fireY + 12);
      g.quadraticCurveTo(fx - w * 0.35 + wave * 5, HEARTH.fireY - h * 0.6, fx + wave * 7, HEARTH.fireY - h);
      g.quadraticCurveTo(fx + w * 0.45 + wave * 4, HEARTH.fireY - h * 0.5, fx + w, HEARTH.fireY + 12);
      g.closePath();
      g.fill();

      // Inner yellow-white flame core
      g.fillStyle = `rgba(255, 224, 112, ${0.38 + heatNorm * 0.52})`;
      g.beginPath();
      g.moveTo(fx - w * 0.52, HEARTH.fireY + 12);
      g.quadraticCurveTo(fx + wave * 3, HEARTH.fireY - h * 0.38, fx + wave * 4, HEARTH.fireY - h * 0.68);
      g.quadraticCurveTo(fx + w * 0.3, HEARTH.fireY - h * 0.32, fx + w * 0.52, HEARTH.fireY + 12);
      g.closePath();
      g.fill();
    }

    // 4. Glowing bed of coals & ember chunks
    for (let i = 0; i < 16; i++) {
      const cx = HEARTH.leftX + 22 + (i / 15) * (HEARTH.rightX - HEARTH.leftX - 44);
      const cy = HEARTH.baseY - 12 - (i % 3) * 5;
      const rad = 11 + (i % 4) * 3;
      const pulse = 0.72 + Math.sin(state.time * 4.8 + i * 1.7) * 0.28;
      const hot = heatNorm * pulse;

      // Dark coal silhouette
      g.fillStyle = '#1b0d09';
      g.beginPath();
      g.ellipse(cx, cy, rad, rad * 0.62, 0, 0, Math.PI * 2);
      g.fill();

      // Incandescent coal face
      const cRed = Math.floor(lerp(95, 255, hot));
      const cGreen = Math.floor(lerp(24, 198, Math.pow(hot, 1.3)));
      const cBlue = Math.floor(lerp(12, 82, Math.pow(hot, 2.1)));
      g.fillStyle = `rgb(${cRed}, ${cGreen}, ${cBlue})`;
      g.beginPath();
      g.ellipse(cx, cy + 1, rad * 0.68, rad * 0.36, 0, 0, Math.PI * 2);
      g.fill();
    }

    // 5. Rising glowing ember sparks
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const e of state.embers) {
      const t = e.life / e.maxLife;
      const alpha = (1 - t) * (0.55 + heatNorm * 0.45);
      g.fillStyle =
        e.hueShift > 0.45
          ? `rgba(255, 210, 96, ${alpha})`
          : `rgba(255, 114, 34, ${alpha})`;
      g.beginPath();
      g.arc(e.x, e.y, e.size * (1 - t * 0.35), 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  function drawCinderHearthNodes(g, heatNorm, glowPower) {
    const py = state.pyrometer;
    const k = state.kiln;
    const count = py.nodeCount || 2;
    const isQuad = count === 4;
    const nodes = py.nodes;
    const isMatched = k.matchStatus === 'matched';
    const isWrong = k.matchStatus === 'wrong';
    const isPartial = k.matchStatus === 'partial';
    const buzzX = k.buzzTimer > 0 ? Math.sin(state.time * 58) * (k.buzzTimer * 8.5) : 0;
    const casingR = isQuad ? 14.5 : 18;
    const lensR = isQuad ? 11.4 : 14.5;
    const hitR = isQuad ? 19 : PYRO_NODE_RADIUS;
    const orbR = isQuad ? 6.0 : SWATCH_RADIUS;
    const orbGap = isQuad ? 16.5 : SWATCH_SPACING;

    // 1. Color-tinted spectral wash on firebox masonry near each active node
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < count; i++) {
      const n = nodes[i];
      const col = FILAMENT_COLORS[n.colorIndex];
      const rad = (isQuad ? 36 : 46) + n.pulse * 16 + (isMatched ? 12 : 0);
      const wash = g.createRadialGradient(n.x, n.y, 4, n.x, n.y, rad);
      wash.addColorStop(0, `rgba(${col.rgb}, ${0.36 + n.pulse * 0.24 + k.matchFlash * 0.22})`);
      wash.addColorStop(1, `rgba(${col.rgb}, 0)`);
      g.fillStyle = wash;
      g.beginPath();
      g.arc(n.x, n.y, rad, 0, Math.PI * 2);
      g.fill();
    }

    // 2. Optical sequence filament arcs linking consecutive nodes (A→B or A→B→C→D)
    for (let i = 0; i < count - 1; i++) {
      const na = nodes[i];
      const nb = nodes[i + 1];
      const ca = FILAMENT_COLORS[na.colorIndex];
      const cb = FILAMENT_COLORS[nb.colorIndex];
      const segOk = k.nodeMatches[i] && k.nodeMatches[i + 1];

      if (isMatched) {
        const bg = g.createLinearGradient(na.x, na.y, nb.x, nb.y);
        bg.addColorStop(0, ca.hex);
        bg.addColorStop(0.5, '#a8ffd0');
        bg.addColorStop(1, cb.hex);
        const wv = Math.sin(state.time * 13 + i * 1.4) * (isQuad ? 4.5 : 6);
        g.strokeStyle = bg;
        g.globalAlpha = 0.92;
        g.lineWidth = isQuad ? 2.6 : 3.4;
        g.beginPath();
        g.moveTo(na.x, na.y);
        g.quadraticCurveTo((na.x + nb.x) * 0.5, na.y - 12 + wv, nb.x, nb.y);
        g.stroke();

        g.globalAlpha = 0.65 + k.matchFlash * 0.3;
        g.lineWidth = isQuad ? 1.6 : 2.0;
        g.beginPath();
        g.moveTo(na.x, na.y);
        g.quadraticCurveTo((na.x + nb.x) * 0.5, na.y + 12 - wv, nb.x, nb.y);
        g.stroke();
      } else if (isWrong && state.mode === MODE.PLAYING) {
        g.strokeStyle = `rgba(255, 76, 60, ${0.55 + Math.sin(state.time * 32 + i) * 0.35 + k.mismatchFlash * 0.25})`;
        g.lineWidth = 2.0;
        g.beginPath();
        g.moveTo(na.x + buzzX, na.y);
        for (let s = 1; s < 5; s++) {
          const t = s / 5;
          g.lineTo(
            lerp(na.x, nb.x, t) + buzzX,
            lerp(na.y, nb.y, t) + Math.sin(state.time * 42 + s * 2.7 + i) * 9
          );
        }
        g.lineTo(nb.x + buzzX, nb.y);
        g.stroke();
      } else {
        const bg = g.createLinearGradient(na.x, na.y, nb.x, nb.y);
        bg.addColorStop(0, ca.hex);
        bg.addColorStop(0.5, segOk ? '#9effc8' : isPartial ? '#ffd166' : '#ffe8c2');
        bg.addColorStop(1, cb.hex);
        const wv = Math.sin(state.time * 6 + i) * 2.5;
        g.strokeStyle = bg;
        g.globalAlpha = segOk ? 0.72 : 0.44 + glowPower * 0.16;
        g.lineWidth = segOk ? 2.4 : 1.7;
        g.beginPath();
        g.moveTo(na.x + buzzX * 0.4, na.y);
        g.quadraticCurveTo((na.x + nb.x) * 0.5, na.y - 9 + wv, nb.x + buzzX * 0.4, nb.y);
        g.stroke();
      }
    }
    g.restore();

    // 3. Riveted brass/ceramic filament node housings
    for (let i = 0; i < count; i++) {
      const n = nodes[i];
      const col = FILAMENT_COLORS[n.colorIndex];
      const nodeCorrect = Boolean(k.nodeMatches[i]);
      const isActive = py.activeNode === i;
      const isHovered = py.hoveredNode === i;
      const pulseScale = 1 + n.pulse * 0.12;
      const nodeOffset = nodeCorrect ? 0 : buzzX;

      g.save();
      g.translate(n.x + nodeOffset, n.y);

      // Wall bracket bar
      if (!isQuad) {
        const armDir = i === 0 ? -1 : 1;
        g.fillStyle = '#2c2625';
        g.fillRect(armDir === -1 ? -26 : 6, -4, 20, 8);
        g.fillStyle = '#60534b';
        g.beginPath();
        g.arc(armDir * 20, 0, 1.8, 0, Math.PI * 2);
        g.fill();
      } else {
        // Horizontal conduit mounting bar behind 4-node rack
        g.fillStyle = '#241f1e';
        g.fillRect(-30, -3.5, 60, 7);
      }

      // Match / mismatch outer feedback ring
      if (state.mode === MODE.PLAYING) {
        if (nodeCorrect) {
          g.strokeStyle = '#62f0a0';
          g.lineWidth = 2.0;
          g.beginPath();
          g.arc(0, 0, casingR + 3.2, 0, Math.PI * 2);
          g.stroke();
        } else if (k.mismatchFlash > 0.08 || isWrong) {
          g.strokeStyle = `rgba(255, 86, 68, ${0.42 + k.mismatchFlash * 0.55})`;
          g.lineWidth = 1.9;
          g.beginPath();
          g.arc(0, 0, casingR + 3.2, 0, Math.PI * 2);
          g.stroke();
        }
      }

      // Active / hover brass targeting reticle ring
      if ((isActive && state.mode === MODE.PLAYING) || isHovered) {
        g.strokeStyle = isHovered ? '#ffffff' : col.glow;
        g.lineWidth = isHovered ? 2.1 : 1.5;
        g.setLineDash([4, 3]);
        g.beginPath();
        g.arc(0, 0, hitR + 3 + Math.sin(state.time * 6) * 1.3, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
      }

      g.scale(pulseScale, pulseScale);

      // Outer riveted brass casing ring
      g.fillStyle = '#1b1513';
      g.beginPath();
      g.arc(0, 0, casingR, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle =
        nodeCorrect && state.mode === MODE.PLAYING
          ? '#62f0a0'
          : isActive
            ? '#e3b963'
            : '#9c7134';
      g.lineWidth = isQuad ? 2.2 : 2.6;
      g.stroke();

      // Ceramic dark glass recessed lens cavity
      const lensGrad = g.createRadialGradient(0, 0, 2, 0, 0, lensR + 0.5);
      lensGrad.addColorStop(0, col.glow);
      lensGrad.addColorStop(0.55, `rgba(${col.rgb}, 0.72)`);
      lensGrad.addColorStop(1, '#120d0c');
      g.fillStyle = lensGrad;
      g.beginPath();
      g.arc(0, 0, lensR, 0, Math.PI * 2);
      g.fill();

      // Coiled glowing filament wire inside node housing
      const fw = isQuad ? 6.2 : 8;
      const fh = isQuad ? 4.2 : 5;
      g.strokeStyle = '#fff9e6';
      g.lineWidth = isQuad ? 1.8 : 2.1;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(-fw, fh);
      g.lineTo(-fw * 0.5, -fh);
      g.lineTo(0, fh * 0.9);
      g.lineTo(fw * 0.5, -fh);
      g.lineTo(fw, fh);
      g.stroke();

      // Tiny ceramic top/bottom insulator caps
      g.fillStyle = '#383230';
      roundRectPath(g, -5, -casingR - 1, 10, 3.5, 1.4);
      g.fill();
      roundRectPath(g, -5, casingR - 2.5, 10, 3.5, 1.4);
      g.fill();

      g.restore();

      // Crisp floating hotkey pill with live ✓ / × match status badge above node
      const pillW = isQuad ? 40 : 44;
      const pillY = n.y - (isQuad ? 33 : 39);
      g.save();
      g.fillStyle = 'rgba(18, 12, 9, 0.92)';
      roundRectPath(g, n.x - pillW * 0.5, pillY, pillW, 14.5, 4);
      g.fill();
      g.strokeStyle =
        state.mode === MODE.PLAYING
          ? nodeCorrect
            ? '#62f0a0'
            : '#ff6e5a'
          : isActive || isHovered
            ? col.glow
            : 'rgba(180, 130, 56, 0.55)';
      g.lineWidth = 1.2;
      g.stroke();
      g.font = `bold ${isQuad ? 7.8 : 8.5}px "Trebuchet MS", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const badgeMark = state.mode === MODE.PLAYING ? (nodeCorrect ? ' ✓' : ' ×') : '';
      g.fillStyle = state.mode === MODE.PLAYING ? (nodeCorrect ? '#a6ffcb' : '#ffaca0') : '#f8e6c6';
      g.fillText(`${n.id}[${n.keyHint}]${badgeMark}`, n.x, pillY + 7.5);
      g.restore();
    }

    // 4. Interactive color-filament swatch trays (1×2 in Level 1, 2×2 in Level 2+)
    for (let i = 0; i < count; i++) {
      const n = nodes[i];
      const nodeCorrect = Boolean(k.nodeMatches[i]);
      const isActive = py.activeNode === i;
      g.save();
      g.fillStyle = 'rgba(18, 14, 13, 0.93)';
      roundRectPath(g, n.trayX, n.trayY, n.trayW, n.trayH, 5);
      g.fill();
      g.strokeStyle =
        state.mode === MODE.PLAYING && nodeCorrect
          ? '#62f0a0'
          : isActive
            ? '#e3b963'
            : '#534945';
      g.lineWidth = isActive || (state.mode === MODE.PLAYING && nodeCorrect) ? 1.8 : 1.2;
      g.stroke();

      // Node label on left end of tray
      g.font = `bold ${isQuad ? 8.8 : 9.5}px "Trebuchet MS", sans-serif`;
      g.fillStyle = isActive ? '#ffe099' : '#b89f7c';
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText(`${n.id}[${n.keyHint}]`, n.trayX + 7, n.swatchY + 0.5);

      // 4 selectable circular color swatch orbs
      for (let ci = 0; ci < FILAMENT_COLORS.length; ci++) {
        const fc = FILAMENT_COLORS[ci];
        const sx = n.swatchStartX + ci * orbGap;
        const sy = n.swatchY;
        const selected = n.colorIndex === ci;
        const hovered =
          py.hoveredSwatch &&
          py.hoveredSwatch.nodeIndex === i &&
          py.hoveredSwatch.colorIndex === ci;

        if (selected || hovered) {
          g.strokeStyle = hovered ? '#ffffff' : fc.glow;
          g.lineWidth = hovered ? 2.1 : 1.6;
          g.beginPath();
          g.arc(sx, sy, orbR + 2.0, 0, Math.PI * 2);
          g.stroke();
        }

        g.fillStyle = selected ? fc.glow : fc.hex;
        g.globalAlpha = selected || hovered ? 1 : 0.72;
        g.beginPath();
        g.arc(sx, sy, orbR - 0.5, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 1;

        g.fillStyle = 'rgba(255, 255, 255, 0.55)';
        g.beginPath();
        g.arc(sx - 1.8, sy - 1.8, 1.4, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }

    // 5. Center status diamond bridge link (between trays on Level 1, between rows on Level 2+)
    const lx = 210;
    const ly = isQuad ? 353 : 349;
    g.save();
    g.translate(lx, ly);
    g.rotate(Math.PI / 4);
    g.fillStyle = isMatched ? '#62f0a0' : isPartial ? '#f0b642' : '#8c2b24';
    roundRectPath(g, -6.5, -6.5, 13, 13, 2);
    g.fill();
    g.strokeStyle = isMatched ? '#d6ffe6' : isPartial ? '#ffe49e' : '#ff8c7a';
    g.lineWidth = 1.5;
    g.stroke();
    g.restore();

    // Floating status / sequence feedback pill right above trays
    if (state.mode === MODE.PLAYING) {
      g.save();
      g.font = 'bold 8.5px "Trebuchet MS", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const pillTop = isQuad ? 303 : 314;
      if (k.feedbackTimer > 0.05 && k.feedbackText) {
        g.globalAlpha = Math.min(1, k.feedbackTimer * 1.4);
        g.fillStyle = 'rgba(14, 9, 7, 0.92)';
        roundRectPath(g, 110, pillTop, 200, 18, 5);
        g.fill();
        g.strokeStyle = k.feedbackColor;
        g.lineWidth = 1.2;
        g.stroke();
        g.fillStyle = k.feedbackColor;
        g.fillText(k.feedbackText, 210, pillTop + 9.5);
      } else if (isMatched) {
        g.fillStyle = '#7dffb2';
        g.fillText(isQuad ? '4-NODE SEQUENCE LOCKED' : 'MATCHED · REGULATING', 210, pillTop + 10);
      } else if (k.isOrderWrong) {
        g.fillStyle = '#ffd166';
        g.fillText(isQuad ? 'WRONG ORDER · A→B→C→D' : 'SWAP A ↔ B', 210, pillTop + 10);
      }
      g.restore();
    }

    // 6. Colored filament spark bursts
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const sp of state.nodeSparks) {
      const t = sp.life / sp.maxLife;
      g.globalAlpha = (1 - t) * 0.9;
      g.fillStyle = sp.color;
      g.beginPath();
      g.arc(sp.x, sp.y, sp.r * (1 - t * 0.4), 0, Math.PI * 2);
      g.fill();
    }
    g.restore();

    void heatNorm;
  }

  function drawAnimatedBellows(g, compression, glowPower) {
    // compression: 0 (expanded tall) -> 1 (squeezed flat)
    const spreadTop = lerp(42, 16, compression);
    const spreadBottom = lerp(32, 14, compression);

    const nozzleX = BELLOWS.nozzleX;
    const nozzleY = BELLOWS.nozzleY;
    const bodyLeftX = 354;
    const bodyRightX = 592;
    const centerY = 282;

    const topBackY = centerY - spreadTop - 16;
    const botBackY = centerY + spreadBottom + 8;
    const topFrontY = nozzleY - lerp(12, 7, compression);
    const botFrontY = nozzleY + lerp(12, 7, compression);

    // 1. Iron tuyere pipe nozzle entering forge wall
    const pipeGrad = g.createLinearGradient(nozzleX, nozzleY - 12, nozzleX, nozzleY + 12);
    pipeGrad.addColorStop(0, '#5a504b');
    pipeGrad.addColorStop(0.5, '#332d2b');
    pipeGrad.addColorStop(1, '#1a1615');
    g.fillStyle = pipeGrad;
    g.beginPath();
    g.moveTo(nozzleX - 6, nozzleY - 9);
    g.lineTo(bodyLeftX + 6, nozzleY - 15);
    g.lineTo(bodyLeftX + 6, nozzleY + 15);
    g.lineTo(nozzleX - 6, nozzleY + 9);
    g.closePath();
    g.fill();

    // Brass nozzle collar band
    g.fillStyle = '#a87834';
    g.fillRect(bodyLeftX - 4, nozzleY - 17, 11, 34);
    g.fillStyle = '#d9ad5b';
    g.fillRect(bodyLeftX - 3, nozzleY - 16, 3, 32);

    // 2. Accordion-pleated oiled leather chamber
    const folds = 4;
    for (let f = 0; f < folds; f++) {
      const f0 = f / folds;
      const f1 = (f + 1) / folds;
      const yTop0 = lerp(topFrontY, topBackY, 0);
      const yTop1 = lerp(topBackY, botBackY, f0);
      const yTop2 = lerp(topBackY, botBackY, f1);
      const midIn = (yTop1 + yTop2) / 2;
      const pinchX = lerp(bodyRightX - 18, bodyRightX - 4, compression);

      const leatherGrad = g.createLinearGradient(bodyLeftX, yTop1, bodyRightX, yTop2);
      leatherGrad.addColorStop(0, f % 2 === 0 ? '#5c311f' : '#432215');
      leatherGrad.addColorStop(1, f % 2 === 0 ? '#3f2014' : '#2d160d');
      g.fillStyle = leatherGrad;

      g.beginPath();
      g.moveTo(bodyLeftX, lerp(topFrontY, botFrontY, f0));
      g.lineTo(bodyRightX - 10, yTop1);
      g.lineTo(pinchX, midIn);
      g.lineTo(bodyRightX - 10, yTop2);
      g.lineTo(bodyLeftX, lerp(topFrontY, botFrontY, f1));
      g.closePath();
      g.fill();

      // Subtle warm highlight along ridge facing forge
      g.strokeStyle = `rgba(255, 162, 86, ${0.12 + glowPower * 0.14})`;
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(bodyLeftX + 4, lerp(topFrontY, botFrontY, f0) + 1);
      g.lineTo(bodyRightX - 12, yTop1 + 1);
      g.stroke();

      void yTop0;
    }

    // 3. Lower fixed oak paddle board
    g.fillStyle = '#4e311d';
    g.beginPath();
    g.moveTo(bodyLeftX - 2, botFrontY);
    g.lineTo(bodyRightX + 4, botBackY);
    g.lineTo(bodyRightX + 4, botBackY + 12);
    g.lineTo(bodyLeftX - 2, botFrontY + 9);
    g.closePath();
    g.fill();
    g.strokeStyle = '#24150c';
    g.lineWidth = 2;
    g.stroke();

    // 4. Upper moving oak paddle board
    g.fillStyle = '#694227';
    g.beginPath();
    g.moveTo(bodyLeftX - 2, topFrontY - 9);
    g.lineTo(bodyRightX + 4, topBackY - 12);
    g.lineTo(bodyRightX + 4, topBackY);
    g.lineTo(bodyLeftX - 2, topFrontY);
    g.closePath();
    g.fill();
    g.strokeStyle = '#2a180d';
    g.lineWidth = 2;
    g.stroke();

    // Forged rivets along upper & lower boards
    g.fillStyle = '#d3a95e';
    for (let i = 0; i < 6; i++) {
      const t = 0.14 + (i / 5) * 0.78;
      const rx = lerp(bodyLeftX, bodyRightX, t);
      const ryTop = lerp(topFrontY - 4, topBackY - 6, t);
      const ryBot = lerp(botFrontY + 4, botBackY + 6, t);
      g.beginPath();
      g.arc(rx, ryTop, 2.1, 0, Math.PI * 2);
      g.arc(rx, ryBot, 2.1, 0, Math.PI * 2);
      g.fill();
    }

    // 5. Rear wooden pump handle lever & ceiling pull rope
    const handleTipX = 626;
    const handleTipY = topBackY + lerp(-12, 26, compression);

    // Overhead pivot rope from catwalk pulley bracket down to handle
    g.strokeStyle = '#b9935a';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(611, 184);
    g.lineTo(handleTipX - 4, handleTipY - 4);
    g.stroke();

    // Vertical grip tassel dangling toward player reach
    const cordBottomY = handleTipY + 66;
    g.strokeStyle = '#a67f4a';
    g.lineWidth = 3.5;
    g.beginPath();
    g.moveTo(handleTipX, handleTipY);
    g.lineTo(handleTipX, cordBottomY);
    g.stroke();

    // Turned wooden grip knob at end of pull rope
    g.fillStyle = state.player.nearBellows && state.mode === MODE.PLAYING ? '#e2a84b' : '#7d502e';
    roundRectPath(g, handleTipX - 7, cordBottomY - 2, 14, 26, 6);
    g.fill();
    g.strokeStyle = '#24140b';
    g.lineWidth = 1.8;
    g.stroke();

    // Wooden handle peg protruding from upper paddle
    g.fillStyle = '#5a361e';
    roundRectPath(g, bodyRightX - 2, topBackY - 11, 38, 12, 5);
    g.fill();
    g.strokeStyle = '#26150c';
    g.lineWidth = 1.5;
    g.stroke();

    // Subtle warm rim glow on front oak edge near forge
    g.strokeStyle = `rgba(255, 174, 96, ${0.18 + glowPower * 0.28})`;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(bodyLeftX - 1, topFrontY - 8);
    g.lineTo(bodyLeftX + 68, lerp(topFrontY - 8, topBackY - 11, 0.28));
    g.stroke();
  }

  function drawAirStream(g) {
    for (const a of state.airStream) {
      const t = a.life / a.maxLife;
      const alpha = (1 - t) * 0.42;
      g.fillStyle = `rgba(255, 232, 198, ${alpha})`;
      g.beginPath();
      g.arc(a.x, a.y, a.r, 0, Math.PI * 2);
      g.fill();
    }
  }

  function drawHangingLantern(g, pivotX, pivotY) {
    const baseTilt = state.physics ? state.physics.visualGravityAngle : 0;
    const sway = baseTilt + Math.sin(state.time * 1.45) * 0.06;
    g.save();
    g.translate(pivotX, pivotY);
    g.rotate(sway);

    // Chain link rod
    g.strokeStyle = '#2f2b29';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, 48);
    g.stroke();

    // Soft warm lantern aura
    const glow = g.createRadialGradient(0, 68, 4, 0, 68, 92);
    glow.addColorStop(0, 'rgba(255, 198, 102, 0.32)');
    glow.addColorStop(0.45, 'rgba(255, 146, 56, 0.10)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = glow;
    g.beginPath();
    g.arc(0, 68, 92, 0, Math.PI * 2);
    g.fill();

    // Iron lantern cap
    g.fillStyle = '#262120';
    g.beginPath();
    g.moveTo(-14, 54);
    g.lineTo(0, 44);
    g.lineTo(14, 54);
    g.closePath();
    g.fill();

    // Glass warm lamp core
    g.fillStyle = '#ffcf70';
    roundRectPath(g, -9, 54, 18, 22, 3);
    g.fill();

    // Iron cage bars
    g.strokeStyle = '#231e1d';
    g.lineWidth = 2;
    g.strokeRect(-9, 54, 18, 22);
    g.beginPath();
    g.moveTo(0, 54);
    g.lineTo(0, 76);
    g.stroke();

    // Base plate
    g.fillStyle = '#25201f';
    roundRectPath(g, -12, 76, 24, 6, 2);
    g.fill();

    g.restore();
  }

  function drawAnvilAssembly(g, x, y, glowPower) {
    // Contact shadow on flagstones
    g.fillStyle = 'rgba(0, 0, 0, 0.52)';
    g.beginPath();
    g.ellipse(x, y + 6, 56, 15, 0, 0, Math.PI * 2);
    g.fill();

    // Banded oak stump base
    const stumpGrad = g.createLinearGradient(x - 36, y - 50, x + 36, y - 50);
    stumpGrad.addColorStop(0, '#2a1a10');
    stumpGrad.addColorStop(0.5, '#4c3220');
    stumpGrad.addColorStop(1, '#23150c');
    g.fillStyle = stumpGrad;
    roundRectPath(g, x - 34, y - 48, 68, 52, 6);
    g.fill();

    // Iron banding hoops around stump
    g.fillStyle = '#222020';
    g.fillRect(x - 35, y - 34, 70, 6);
    g.fillRect(x - 35, y - 14, 70, 6);

    // Forged steel anvil body
    const anvilGrad = g.createLinearGradient(x - 54, y - 82, x + 54, y - 46);
    anvilGrad.addColorStop(0, '#5d5958');
    anvilGrad.addColorStop(0.45, '#3b3737');
    anvilGrad.addColorStop(1, '#1d1b1c');
    g.fillStyle = anvilGrad;

    // Foot
    g.beginPath();
    g.moveTo(x - 28, y - 46);
    g.lineTo(x + 28, y - 46);
    g.lineTo(x + 18, y - 62);
    g.lineTo(x - 18, y - 62);
    g.closePath();
    g.fill();

    // Waist & flat working face
    g.beginPath();
    g.moveTo(x - 18, y - 62);
    g.lineTo(x + 18, y - 62);
    g.lineTo(x + 36, y - 70);
    g.lineTo(x + 38, y - 82);
    g.lineTo(x - 26, y - 82);
    g.quadraticCurveTo(x - 58, y - 79, x - 64, y - 72);
    g.quadraticCurveTo(x - 42, y - 67, x - 18, y - 62);
    g.closePath();
    g.fill();

    // Crisp forged face rim highlight catching forge light
    g.strokeStyle = `rgba(255, 198, 134, ${0.24 + glowPower * 0.36})`;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x - 58, y - 73);
    g.quadraticCurveTo(x - 36, y - 81, x - 20, y - 81);
    g.lineTo(x + 36, y - 81);
    g.stroke();

    // Resting forged bar on anvil face (subtle glow if forge is hot)
    const barHeat = clamp((state.temperature - 520) / 720, 0, 1);
    if (barHeat > 0.08) {
      g.fillStyle = `rgb(${Math.floor(lerp(80, 255, barHeat))}, ${Math.floor(lerp(42, 136, barHeat))}, ${Math.floor(lerp(36, 48, barHeat))})`;
      roundRectPath(g, x - 14, y - 86, 36, 5, 2);
      g.fill();
    }
  }

  function drawFloorDust(g) {
    for (const fd of state.floorDust) {
      const t = fd.life / fd.maxLife;
      g.fillStyle = `rgba(148, 122, 102, ${(1 - t) * 0.35})`;
      g.beginPath();
      g.arc(fd.x, fd.y, fd.r, 0, Math.PI * 2);
      g.fill();
    }
  }

  // Articulated 2D Player Sprite (Blacksmith Apprentice / Pyrometer Operator)
  function drawPlayerSprite(g, p, glowPower, heatNorm) {
    const depthScale = 0.92 + ((p.y - FLOOR_BOUNDS.minY) / (FLOOR_BOUNDS.maxY - FLOOR_BOUNDS.minY)) * 0.16;
    const blend = clamp(p.walkBlend, 0, 1);
    const sprintBoost = 1 + p.sprintRatio * 0.32;

    const walkBob = Math.abs(Math.sin(p.walkPhase)) * (-5.6 * sprintBoost);
    const idleBob = Math.sin(p.breathPhase) * -1.5;
    const bobY = lerp(idleBob, walkBob, blend);

    // Subtle squash-and-stretch on footsteps while moving
    const hopFactor = Math.abs(Math.sin(p.walkPhase)) * blend;
    const stretchY = 1 + hopFactor * 0.032;
    const squashX = 1 - hopFactor * 0.025;

    const legSwing = Math.sin(p.walkPhase) * 12.5 * sprintBoost * blend;
    const armSwing = -Math.sin(p.walkPhase) * 10.5 * sprintBoost * blend;
    const lungeX = p.pumpAnim * 12;
    const moveLean = (p.vx / p.speedX) * 0.075 * (p.facing >= 0 ? 1 : -1);
    const lungeTilt = p.pumpAnim * 0.14 + moveLean;

    // Prevent degenerate zero scale during horizontal flip transition
    const rawFlip = p.visualFacing;
    const flipScale = (rawFlip >= 0 ? 1 : -1) * Math.max(0.12, Math.abs(rawFlip));

    g.save();
    g.translate(p.x, p.y);
    g.scale(depthScale, depthScale);

    // 1. Grounded contact shadow (shrinks subtly at footstep hop apex)
    const shadowScale = 1 - hopFactor * 0.14;
    g.fillStyle = 'rgba(0, 0, 0, 0.46)';
    g.beginPath();
    g.ellipse(0, 3, 25 * shadowScale, 8.5 * shadowScale, 0, 0, Math.PI * 2);
    g.fill();

    // Subtle diegetic gravity compass ring under player feet when gravity is rotated
    if (state.physics && state.physics.gravityStep !== 0 && state.mode === MODE.PLAYING) {
      const ph = state.physics;
      g.save();
      g.strokeStyle = `rgba(139, 226, 255, ${0.52 + ph.rotateFlash * 0.42})`;
      g.lineWidth = 1.6;
      g.beginPath();
      g.ellipse(0, 3, 30, 10.5, 0, 0, Math.PI * 2);
      g.stroke();
      // Small directional pointer tick pointing toward current gravity pull
      const ax = ph.gx * 34;
      const ay = 3 + ph.gy * 12;
      g.fillStyle = '#9ee8ff';
      g.beginPath();
      g.arc(ax, ay, 3.0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }

    // Smooth horizontal flip, squash-stretch, & gentle lean toward active gravity
    const gravLean = state.physics ? state.physics.gx * 0.08 : 0;
    g.scale(flipScale * squashX, stretchY);
    g.translate(lungeX, bobY);
    g.rotate(lungeTilt + gravLean * (p.facing >= 0 ? 1 : -1));

    // 2. Back leg & heavy cuffed boot
    g.save();
    g.translate(-5, -26);
    g.rotate((-legSwing * Math.PI) / 180 * 2.1);
    g.fillStyle = '#241f1e'; // wool trousers
    roundRectPath(g, -6, 0, 12, 20, 4);
    g.fill();
    g.fillStyle = '#332016'; // cuffed boot
    roundRectPath(g, -7, 16, 16, 11, 4);
    g.fill();
    g.fillStyle = '#1b110b'; // sole
    g.fillRect(-7, 24, 17, 3);
    g.restore();

    // 3. Front leg & heavy cuffed boot
    g.save();
    g.translate(5, -26);
    g.rotate((legSwing * Math.PI) / 180 * 2.1);
    g.fillStyle = '#2d2624';
    roundRectPath(g, -6, 0, 12, 20, 4);
    g.fill();
    g.fillStyle = '#40281b';
    roundRectPath(g, -7, 16, 17, 11, 4);
    g.fill();
    g.fillStyle = '#1d120c';
    g.fillRect(-7, 24, 18, 3);
    g.restore();

    // 4. Back arm (rolled linen sleeve)
    g.save();
    g.translate(-9, -56);
    g.rotate((-armSwing * Math.PI) / 180 * 1.9 - p.pumpAnim * 0.55);
    g.fillStyle = '#9c8a72';
    roundRectPath(g, -5, 0, 10, 18, 4);
    g.fill();
    // Leather gauntlet glove
    g.fillStyle = '#3c2519';
    roundRectPath(g, -5, 16, 10, 12, 4);
    g.fill();
    g.restore();

    // 5. Torso (cream/linen forge shirt)
    g.fillStyle = '#c4ae90';
    roundRectPath(g, -14, -62, 28, 34, 8);
    g.fill();

    // 6. Stitched heavy leather blacksmith apron
    const apronGrad = g.createLinearGradient(-13, -58, 13, -20);
    apronGrad.addColorStop(0, '#6e4226');
    apronGrad.addColorStop(0.6, '#502e19');
    apronGrad.addColorStop(1, '#361f11');
    g.fillStyle = apronGrad;
    g.beginPath();
    g.moveTo(-10, -58);
    g.lineTo(10, -58);
    g.lineTo(15, -20);
    g.lineTo(-14, -20);
    g.closePath();
    g.fill();

    // Apron neck strap & brass belt buckle
    g.strokeStyle = '#3b2113';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(-7, -58);
    g.lineTo(-4, -64);
    g.moveTo(7, -58);
    g.lineTo(4, -64);
    g.stroke();

    // Waist belt
    g.fillStyle = '#2d1a10';
    g.fillRect(-14, -40, 28, 6);
    g.fillStyle = '#d4a351';
    roundRectPath(g, -4, -41, 8, 8, 2);
    g.fill();

    // Subtle pocket stitching on apron
    g.strokeStyle = 'rgba(222, 174, 118, 0.32)';
    g.lineWidth = 1;
    g.strokeRect(-7, -32, 13, 9);

    // 7. Head, hair, goggles & expression
    g.save();
    g.translate(0, -76);

    // Neck
    g.fillStyle = '#d19d77';
    g.fillRect(-5, 9, 10, 8);

    // Face
    const faceGrad = g.createRadialGradient(4, -2, 2, 0, 0, 16);
    faceGrad.addColorStop(0, '#e8b690');
    faceGrad.addColorStop(1, '#c48d67');
    g.fillStyle = faceGrad;
    g.beginPath();
    g.arc(0, 0, 13.5, 0, Math.PI * 2);
    g.fill();

    // Warm forge rim-light on front cheek facing hearth
    g.strokeStyle = `rgba(255, 172, 92, ${0.28 + glowPower * 0.38})`;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(0, 0, 13.2, -0.45 * Math.PI, 0.35 * Math.PI);
    g.stroke();

    // Tousled dark hair / forge cap back
    g.fillStyle = '#2a1d17';
    g.beginPath();
    g.arc(-2, -4, 13.2, Math.PI * 0.85, Math.PI * 2.08);
    g.lineTo(9, -1);
    g.quadraticCurveTo(-4, -9, -14, 1);
    g.closePath();
    g.fill();

    // Crimson cloth forge bandana ribbon
    g.fillStyle = '#993424';
    g.beginPath();
    g.ellipse(-1, -7, 13.5, 3.6, -0.06, 0, Math.PI * 2);
    g.fill();
    // Bandana trailing knot (flutters faster while walking/running)
    const ribbonFlutter =
      Math.sin(state.time * (5 + blend * 10 * sprintBoost)) * (1.5 + blend * 4.2);
    g.beginPath();
    g.moveTo(-13, -7);
    g.lineTo(-23 - blend * 4, -4 + ribbonFlutter);
    g.lineTo(-20 - blend * 3, 2 + ribbonFlutter * 0.85);
    g.lineTo(-12, -4);
    g.closePath();
    g.fill();

    // Brass blacksmith goggles pushed up on forehead
    g.fillStyle = '#b48238';
    g.beginPath();
    g.arc(2, -9.5, 5.2, 0, Math.PI * 2);
    g.arc(10.5, -8.5, 4.6, 0, Math.PI * 2);
    g.fill();
    // Glass tinted lenses
    g.fillStyle = '#4e7380';
    g.beginPath();
    g.arc(2, -9.5, 3.2, 0, Math.PI * 2);
    g.arc(10.5, -8.5, 2.7, 0, Math.PI * 2);
    g.fill();
    // Tiny ember glint inside goggles
    g.fillStyle = `rgba(255, 190, 96, ${0.4 + glowPower * 0.5})`;
    g.beginPath();
    g.arc(3.2, -10.5, 1.3, 0, Math.PI * 2);
    g.arc(11.4, -9.3, 1.1, 0, Math.PI * 2);
    g.fill();

    // Eye & brow (with natural periodic idle blink)
    if (p.isBlinking) {
      g.strokeStyle = '#1f1511';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(4.6, 0.8);
      g.lineTo(8.5, 0.8);
      g.stroke();
    } else {
      g.fillStyle = '#1f1511';
      g.beginPath();
      g.ellipse(6.5, 0.5, 1.7, 2.3, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(7.1, -0.3, 0.7, 0, Math.PI * 2);
      g.fill();
    }

    // Subtle soot smudge on cheek
    g.fillStyle = 'rgba(42, 30, 26, 0.25)';
    g.beginPath();
    g.ellipse(3, 5.5, 3.4, 1.5, 0.2, 0, Math.PI * 2);
    g.fill();

    // Determined little smile
    g.strokeStyle = '#6c3e26';
    g.lineWidth = 1.4;
    g.beginPath();
    g.arc(6.5, 5.8, 3, 0.15 * Math.PI, 0.75 * Math.PI);
    g.stroke();

    g.restore();

    // 8. Front arm holding Brass Ember Pyrometer Wand
    g.save();
    g.translate(10, -54);
    const raiseAngle = p.pumpAnim > 0.05 ? -0.95 * p.pumpAnim - 0.18 : (armSwing * Math.PI) / 180 * 1.4 - 0.22;
    g.rotate(raiseAngle);

    // Rolled linen sleeve
    g.fillStyle = '#d1bc9d';
    roundRectPath(g, -5, 0, 10, 17, 4);
    g.fill();

    // Leather glove
    g.fillStyle = '#4e2f1e';
    roundRectPath(g, -5, 15, 11, 11, 4);
    g.fill();

    // Brass handheld Ember Pyrometer instrument / probe
    g.fillStyle = '#8b5e25';
    roundRectPath(g, 2, 16, 26, 5, 2);
    g.fill();
    g.fillStyle = '#d9ad5b';
    g.fillRect(4, 17, 20, 1.8);

    // Optical sensor lens glowing proportionally to forge heat
    const lensColor =
      heatNorm > 0.72 ? '#ff6933' : heatNorm > 0.45 ? '#ffd15c' : '#80c4d4';
    g.fillStyle = lensColor;
    g.beginPath();
    g.arc(29, 18.5, 4.2, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255, 255, 255, 0.7)';
    g.beginPath();
    g.arc(28, 17.3, 1.3, 0, Math.PI * 2);
    g.fill();

    g.restore();

    // Rim highlight on front apron edge facing forge
    g.strokeStyle = `rgba(255, 164, 86, ${0.18 + glowPower * 0.28})`;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(10, -56);
    g.lineTo(14, -22);
    g.stroke();

    g.restore();
  }

  function drawCharcoalDrafts(g) {
    const dr = state.draft;
    if (!dr || !dr.enabled || state.mode === MODE.MENU) return;

    const pulse = 0.5 + 0.5 * Math.sin(state.time * 11);

    // 1. WARNING TELEGRAPH PHASE (clear visual cue before gust hits!)
    if (dr.phase === 'WARNING' && state.mode === MODE.PLAYING) {
      g.save();
      // Subtle amber-soot wind lane bands across the walkable floor
      const laneGrad = g.createLinearGradient(
        dr.dir > 0 ? 0 : WIDTH,
        0,
        dr.dir > 0 ? WIDTH : 0,
        0
      );
      laneGrad.addColorStop(0, `rgba(255, 136, 48, ${0.22 + pulse * 0.14})`);
      laneGrad.addColorStop(0.55, `rgba(255, 118, 36, ${0.06 + pulse * 0.04})`);
      laneGrad.addColorStop(1, 'rgba(255, 118, 36, 0)');
      g.fillStyle = laneGrad;
      g.fillRect(0, FLOOR_BOUNDS.minY - 8, WIDTH, HEIGHT - (FLOOR_BOUNDS.minY - 8));

      // Scrolling directional chevrons along the floor lanes indicating gust direction
      const shift = ((state.time * 150) % 90) * dr.dir;
      g.strokeStyle = `rgba(255, 188, 92, ${0.32 + pulse * 0.35})`;
      g.lineWidth = 2.4;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      const chevronGlyph = dr.dir > 0 ? 1 : -1;
      for (const laneY of [404, 444, 484]) {
        for (let cx = 60; cx < WIDTH - 40; cx += 130) {
          const x = ((cx + shift + WIDTH) % WIDTH);
          g.beginPath();
          g.moveTo(x - 7 * chevronGlyph, laneY - 7);
          g.lineTo(x + 6 * chevronGlyph, laneY);
          g.lineTo(x - 7 * chevronGlyph, laneY + 7);
          g.stroke();
        }
      }

      // Flashing originating wall edge bar
      g.fillStyle = `rgba(255, 128, 38, ${0.38 + pulse * 0.42})`;
      if (dr.dir > 0) g.fillRect(0, 0, 8, HEIGHT);
      else g.fillRect(WIDTH - 8, 0, 8, HEIGHT);

      // Clear warning callout banner directly below kiln plaque
      const secs = Math.max(0.1, dr.timer).toFixed(1);
      const bw = 290;
      const bx = WIDTH * 0.5 - bw * 0.5;
      const by = 128;
      g.fillStyle = 'rgba(34, 16, 10, 0.94)';
      roundRectPath(g, bx, by, bw, 24, 6);
      g.fill();
      g.strokeStyle = `rgba(255, 164, 62, ${0.65 + pulse * 0.35})`;
      g.lineWidth = 1.6;
      g.stroke();
      g.font = 'bold 10.5px "Trebuchet MS", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#ffd996';
      g.fillText(
        `⚠ CHARCOAL DRAFT ${dr.dir > 0 ? '→ RIGHT' : '← LEFT'} IN ${secs}s`,
        WIDTH * 0.5,
        by + 12.5
      );
      g.restore();
    }

    // 2. ACTIVE GUST haze overlay & subtle push cue next to player
    if (dr.strength > 0.05) {
      g.save();
      const haze = g.createLinearGradient(
        dr.dir > 0 ? 0 : WIDTH,
        0,
        dr.dir > 0 ? WIDTH : 0,
        0
      );
      haze.addColorStop(0, `rgba(24, 14, 10, ${0.28 * dr.strength})`);
      haze.addColorStop(0.6, `rgba(180, 68, 22, ${0.08 * dr.strength})`);
      haze.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.fillStyle = haze;
      g.fillRect(0, 0, WIDTH, HEIGHT);

      if (dr.phase === 'ACTIVE' && state.mode === MODE.PLAYING) {
        // Subtle wind arrow near player chest showing active push vector
        const p = state.player;
        const wx = p.x - dr.dir * 32;
        const wy = p.y - 42;
        g.strokeStyle = `rgba(255, 198, 118, ${0.62 * dr.strength})`;
        g.lineWidth = 2.0;
        g.beginPath();
        g.moveTo(wx - dr.dir * 16, wy);
        g.lineTo(wx, wy);
        g.lineTo(wx - dr.dir * 5, wy - 4);
        g.moveTo(wx, wy);
        g.lineTo(wx - dr.dir * 5, wy + 4);
        g.stroke();
      }
      g.restore();
    }

    // 3. Swirling soot streaks & dying charcoal ember particles
    g.save();
    for (const pt of dr.particles) {
      const t = pt.life / pt.maxLife;
      const alpha = (1 - t) * (pt.isWarn ? 0.52 : 0.72);
      if (pt.isEmber) {
        g.fillStyle = `rgba(255, 118, 38, ${alpha})`;
        g.beginPath();
        g.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = `rgba(255, 222, 142, ${alpha * 0.75})`;
        g.beginPath();
        g.arc(pt.x, pt.y, pt.size * 0.45, 0, Math.PI * 2);
        g.fill();
      } else {
        g.strokeStyle = `rgba(110, 88, 76, ${alpha * 0.65})`;
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(pt.x - pt.len * dr.dir, pt.y);
        g.lineTo(pt.x, pt.y);
        g.stroke();
      }
    }
    g.restore();
  }

  function drawDustMotes(g, glowPower) {
    for (const d of state.dustMotes) {
      const shimmer = 0.65 + Math.sin(state.time * 2.1 + d.phase) * 0.35;
      g.fillStyle = `rgba(255, 212, 152, ${d.alpha * shimmer * (0.55 + glowPower * 0.45)})`;
      g.beginPath();
      g.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      g.fill();
    }
  }

  function drawAtmosphereOverlay(g, heatNorm) {
    // Cinematic warm workshop vignette
    const vig = g.createRadialGradient(
      WIDTH * 0.46,
      HEIGHT * 0.52,
      HEIGHT * 0.34,
      WIDTH * 0.5,
      HEIGHT * 0.5,
      WIDTH * 0.68
    );
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, 'rgba(8, 4, 3, 0.52)');
    g.fillStyle = vig;
    g.fillRect(0, 0, WIDTH, HEIGHT);

    // Gentle overheat / fragile core meltdown warning pulse border
    if (state.mode === MODE.PLAYING && state.kiln.tempState === 'CRITICAL') {
      const severity = clamp(
        (state.kiln.coreTemp - KILN_TEMP.DANGER_HIGH) / (KILN_TEMP.MELT - KILN_TEMP.DANGER_HIGH),
        0,
        1
      );
      const pulse = 0.55 + Math.sin(state.time * 13) * 0.45;
      g.strokeStyle = `rgba(255, 52, 32, ${(0.35 + severity * 0.5) * pulse})`;
      g.lineWidth = 12;
      g.strokeRect(6, 6, WIDTH - 12, HEIGHT - 12);

      // Urgent floating meltdown callout below Kiln Zone plaque
      g.save();
      g.font = 'bold 12px "Trebuchet MS", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = 'rgba(28, 8, 6, 0.92)';
      roundRectPath(g, WIDTH * 0.5 - 142, 128, 284, 24, 6);
      g.fill();
      g.strokeStyle = `rgba(255, 86, 62, ${0.65 + pulse * 0.35})`;
      g.lineWidth = 1.6;
      g.stroke();
      g.fillStyle = '#ffd1c7';
      g.fillText(
        `⚠ CORE MELTING (${Math.round(state.kiln.coreTemp)}° / ${KILN_TEMP.MELT}°C) · MATCH COLORS!`,
        WIDTH * 0.5,
        140.5
      );
      g.restore();
    } else if (state.mode === MODE.PLAYING && state.temperature > OVERHEAT_WARN) {
      const severity = clamp((state.temperature - OVERHEAT_WARN) / (TEMP_MAX - OVERHEAT_WARN), 0, 1);
      const pulse = 0.55 + Math.sin(state.time * 10) * 0.45;
      g.strokeStyle = `rgba(255, 66, 28, ${severity * 0.5 * pulse})`;
      g.lineWidth = 10;
      g.strokeRect(5, 5, WIDTH - 10, HEIGHT - 10);
    } else if (state.mode === MODE.PLAYING && state.temperature < FREEZE_WARN) {
      const severity = clamp((FREEZE_WARN - state.temperature) / (FREEZE_WARN - TEMP_MIN), 0, 1);
      const pulse = 0.55 + Math.sin(state.time * 5.5) * 0.45;
      g.strokeStyle = `rgba(98, 168, 224, ${severity * 0.4 * pulse})`;
      g.lineWidth = 8;
      g.strokeRect(4, 4, WIDTH - 8, HEIGHT - 8);
    }
    void heatNorm;
  }

  function drawBellowsPrompt(g) {
    const bob = Math.sin(state.time * 5) * 3;
    const x = 626;
    const y = 212 + bob;

    g.save();
    g.fillStyle = 'rgba(20, 13, 10, 0.86)';
    roundRectPath(g, x - 48, y - 16, 96, 28, 6);
    g.fill();
    g.strokeStyle = 'rgba(227, 185, 99, 0.82)';
    g.lineWidth = 1.5;
    g.stroke();

    g.font = 'bold 11px "Trebuchet MS", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#f6dfb2';
    g.fillText('SPACE · PUMP', x, y - 1.5);
    g.restore();
  }

  // Ornate riveted brass semicircular Ember Pyrometer gauge (top-left)
  function drawPyrometerGauge(g, heatNorm) {
    const cx = 114;
    const cy = 104;
    const radius = 64;

    g.save();

    // Mounting iron plate
    g.fillStyle = 'rgba(18, 12, 9, 0.86)';
    roundRectPath(g, 18, 16, 192, 106, 10);
    g.fill();
    g.strokeStyle = 'rgba(196, 146, 68, 0.72)';
    g.lineWidth = 2;
    g.stroke();

    // Corner brass rivets
    g.fillStyle = '#d9ad5b';
    for (const [rx, ry] of [
      [27, 25],
      [201, 25],
      [27, 113],
      [201, 113],
    ]) {
      g.beginPath();
      g.arc(rx, ry, 2.3, 0, Math.PI * 2);
      g.fill();
    }

    // Semicircular dial face
    const faceGrad = g.createRadialGradient(cx, cy - 12, 8, cx, cy, radius + 6);
    faceGrad.addColorStop(0, '#2e2119');
    faceGrad.addColorStop(1, '#140e0b');
    g.fillStyle = faceGrad;
    g.beginPath();
    g.arc(cx, cy - 6, radius, Math.PI, 0, false);
    g.closePath();
    g.fill();

    // Helper: temperature to angle (PI = min/left, 0 = max/right)
    const tempToAngle = (temp) =>
      Math.PI + clamp((temp - TEMP_MIN) / (TEMP_MAX - TEMP_MIN), 0, 1) * Math.PI;

    // Color zone arcs
    const arcY = cy - 6;
    const arcR = radius - 10;
    g.lineWidth = 8;

    // Cold blue zone
    g.strokeStyle = 'rgba(92, 152, 204, 0.65)';
    g.beginPath();
    g.arc(cx, arcY, arcR, tempToAngle(TEMP_MIN), tempToAngle(FREEZE_WARN));
    g.stroke();

    // Warming amber zone
    g.strokeStyle = 'rgba(208, 134, 52, 0.55)';
    g.beginPath();
    g.arc(cx, arcY, arcR, tempToAngle(FREEZE_WARN), tempToAngle(state.targetMin));
    g.stroke();

    // Optimal target sweet-spot band (bright glowing emerald-gold)
    g.strokeStyle = state.inOptimalZone ? '#ffe066' : 'rgba(232, 188, 72, 0.85)';
    g.lineWidth = 10;
    g.beginPath();
    g.arc(cx, arcY, arcR, tempToAngle(state.targetMin), tempToAngle(state.targetMax));
    g.stroke();

    // High amber transition
    g.lineWidth = 8;
    g.strokeStyle = 'rgba(244, 118, 40, 0.72)';
    g.beginPath();
    g.arc(cx, arcY, arcR, tempToAngle(state.targetMax), tempToAngle(OVERHEAT_WARN));
    g.stroke();

    // Critical overheat red zone
    g.strokeStyle = 'rgba(228, 56, 36, 0.85)';
    g.beginPath();
    g.arc(cx, arcY, arcR, tempToAngle(OVERHEAT_WARN), tempToAngle(TEMP_MAX));
    g.stroke();

    // Brass dial rim
    g.strokeStyle = '#c99746';
    g.lineWidth = 2.5;
    g.beginPath();
    g.arc(cx, arcY, radius, Math.PI, 0, false);
    g.stroke();

    // Tick marks
    g.strokeStyle = 'rgba(242, 224, 186, 0.65)';
    g.lineWidth = 1.5;
    for (let i = 0; i <= 8; i++) {
      const ang = Math.PI + (i / 8) * Math.PI;
      g.beginPath();
      g.moveTo(cx + Math.cos(ang) * (arcR - 10), arcY + Math.sin(ang) * (arcR - 10));
      g.lineTo(cx + Math.cos(ang) * (arcR - 4), arcY + Math.sin(ang) * (arcR - 4));
      g.stroke();
    }

    // Dial needle with subtle heat tremor
    const tremor = (Math.sin(state.time * 24) * 0.008 + Math.cos(state.time * 39) * 0.005) * (0.4 + heatNorm);
    const needleAng = tempToAngle(state.temperature) + tremor;
    g.save();
    g.translate(cx, arcY);
    g.rotate(needleAng);
    g.strokeStyle = '#fff0cc';
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(-6, 0);
    g.lineTo(arcR - 3, 0);
    g.stroke();
    g.fillStyle = '#e0632b';
    g.beginPath();
    g.arc(arcR - 6, 0, 2.5, 0, Math.PI * 2);
    g.fill();
    g.restore();

    // Center brass pivot cap
    g.fillStyle = '#d9ad5b';
    g.beginPath();
    g.arc(cx, arcY, 5.5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#5a3a18';
    g.beginPath();
    g.arc(cx, arcY, 2.2, 0, Math.PI * 2);
    g.fill();

    // Label & live °C readout
    g.font = 'bold 10px "Trebuchet MS", sans-serif';
    g.fillStyle = '#cbb188';
    g.textAlign = 'left';
    g.textBaseline = 'top';
    g.fillText('EMBER PYROMETER', 32, 23);

    const statusText =
      state.temperature > OVERHEAT_WARN
        ? 'CRITICAL'
        : state.temperature < FREEZE_WARN
          ? 'COLD'
          : state.inOptimalZone
            ? 'OPTIMAL'
            : 'WARM';
    const statusColor =
      statusText === 'CRITICAL'
        ? '#ff6b4a'
        : statusText === 'COLD'
          ? '#7ec0ee'
          : statusText === 'OPTIMAL'
            ? '#ffe066'
            : '#f0b675';

    g.textAlign = 'right';
    g.fillStyle = statusColor;
    g.fillText(statusText, 198, 23);

    g.font = 'bold 16px "Consolas", "Courier New", monospace';
    g.fillStyle = '#f8e6c6';
    g.textAlign = 'center';
    g.textBaseline = 'bottom';
    g.fillText(`${Math.round(state.temperature)} °C`, cx, 117);

    // Live filament color indicator gems tucked neatly along lower bezel of brass dial plate
    const gemCount = state.pyrometer.nodeCount || 2;
    if (gemCount === 4) {
      const gemXs = [36, 51, 177, 192];
      for (let i = 0; i < 4; i++) {
        const gem = FILAMENT_COLORS[state.pyrometer.nodes[i].colorIndex];
        g.fillStyle = gem.hex;
        g.beginPath();
        g.arc(gemXs[i], 108, 3.8, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = state.kiln.nodeMatches[i] ? '#7dffb2' : gem.glow;
        g.lineWidth = 1.1;
        g.stroke();
      }
    } else {
      const gemA = FILAMENT_COLORS[state.pyrometer.nodes[0].colorIndex];
      const gemB = FILAMENT_COLORS[state.pyrometer.nodes[1].colorIndex];
      g.fillStyle = gemA.hex;
      g.beginPath();
      g.arc(42, 108, 4.4, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = gemA.glow;
      g.lineWidth = 1.1;
      g.stroke();

      g.fillStyle = gemB.hex;
      g.beginPath();
      g.arc(186, 108, 4.4, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = gemB.glow;
      g.lineWidth = 1.1;
      g.stroke();
    }

    if (state.kiln.matchStatus === 'matched') {
      g.font = 'bold 8px "Trebuchet MS", sans-serif';
      g.fillStyle = '#7dffb2';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('LOCKED', cx, 84);
    }

    g.restore();
  }

  // Phase 5: Upper-center riveted brass Kiln Zone Recipe & Regulation Plaque
  function drawKilnZonePlaque(g) {
    if (state.mode === MODE.MENU) return;

    const k = state.kiln;
    const count = state.pyrometer.nodeCount || 2;
    const isQuad = count === 4;
    const reqSeq =
      k.reqSeq && k.reqSeq.length === count ? k.reqSeq : KILN_ZONES[k.zoneIndex].seq.slice(0, count);
    const isMatched = k.matchStatus === 'matched';
    const isWrong = k.matchStatus === 'wrong';

    const px = isQuad ? 304 : 356;
    const py = 16;
    const pw = isQuad ? 352 : 248;
    const ph = 104;

    g.save();
    // Subtle match/mismatch frame glow
    g.fillStyle = 'rgba(18, 12, 9, 0.9)';
    roundRectPath(g, px, py, pw, ph, 9);
    g.fill();
    g.strokeStyle = isMatched
      ? '#62f0a0'
      : k.mismatchFlash > 0.08
        ? '#ff5f4d'
        : isWrong
          ? 'rgba(255, 102, 82, 0.68)'
          : 'rgba(204, 152, 68, 0.72)';
    g.lineWidth = isMatched || k.mismatchFlash > 0.08 ? 2.4 : 1.8;
    g.stroke();

    // Header: Zone name & sequence counter
    g.font = 'bold 9.5px "Trebuchet MS", sans-serif';
    g.textAlign = 'left';
    g.textBaseline = 'top';
    g.fillStyle = '#c8af86';
    g.fillText(
      isQuad ? `KILN ZONE · ${k.name} (4-NODE SEQ)` : `KILN ZONE · ${k.name}`,
      px + 14,
      py + 10
    );

    g.textAlign = 'right';
    g.fillStyle = isMatched ? '#7dffb2' : isWrong ? '#ff8b78' : '#ffd166';
    g.fillText(
      isMatched
        ? 'SEQ LOCKED'
        : k.isOrderWrong
          ? 'WRONG ORDER'
          : isQuad
            ? `SEQ ${k.matchedCount}/4`
            : isWrong
              ? 'MISMATCH'
              : `ZONES: ${k.zonesCompleted}`,
      px + pw - 14,
      py + 10
    );

    // Required filament color sequence pills: A→B (Level 1) or A→B→C→D (Level 2+)
    const drawTargetOrb = (ox, oy, label, col, ok, compact) => {
      const boxW = compact ? 66 : 88;
      g.fillStyle = 'rgba(0,0,0,0.52)';
      roundRectPath(g, ox - boxW * 0.5, oy - 13, boxW, 26, 5);
      g.fill();
      g.strokeStyle = ok ? '#62f0a0' : 'rgba(255, 118, 96, 0.52)';
      g.lineWidth = 1.2;
      g.stroke();

      g.font = `bold ${compact ? 8.8 : 9.5}px "Trebuchet MS", sans-serif`;
      g.fillStyle = '#e8d4b0';
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText(label, ox - boxW * 0.5 + 7, oy + 0.5);

      g.fillStyle = col.glow;
      g.beginPath();
      g.arc(ox + (compact ? -1 : 3), oy, compact ? 6.2 : 7.2, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = col.hex;
      g.lineWidth = 1.4;
      g.stroke();

      g.font = `bold ${compact ? 10 : 11}px "Trebuchet MS", sans-serif`;
      g.textAlign = 'right';
      g.fillStyle = ok ? '#7dffb2' : '#ff7b6a';
      g.fillText(ok ? '✓' : '×', ox + boxW * 0.5 - 6, oy + 0.5);
    };

    if (isQuad) {
      const startX = px + 47;
      const stepX = 86;
      const ids = ['A:', 'B:', 'C:', 'D:'];
      for (let i = 0; i < 4; i++) {
        drawTargetOrb(
          startX + i * stepX,
          py + 43,
          ids[i],
          FILAMENT_COLORS[reqSeq[i]],
          Boolean(k.nodeMatches[i]),
          true
        );
        if (i < 3) {
          g.font = 'bold 11px "Trebuchet MS", sans-serif';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillStyle = isMatched ? '#7dffb2' : '#c8a974';
          g.fillText('→', startX + i * stepX + 43, py + 43);
        }
      }
    } else {
      drawTargetOrb(px + 62, py + 43, 'A:', FILAMENT_COLORS[reqSeq[0]], Boolean(k.nodeMatches[0]), false);
      drawTargetOrb(px + 186, py + 43, 'B:', FILAMENT_COLORS[reqSeq[1]], Boolean(k.nodeMatches[1]), false);
      g.font = 'bold 12px "Trebuchet MS", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = isMatched ? '#7dffb2' : '#b49a74';
      g.fillText(isMatched ? '=' : '+', px + pw * 0.5, py + 43);
    }

    // Regulation progress bar along bottom of plaque
    const barX = px + 14;
    const barY = py + 66;
    const barW = pw - 28;
    const barH = 10;
    g.fillStyle = 'rgba(0, 0, 0, 0.58)';
    roundRectPath(g, barX, barY, barW, barH, 4);
    g.fill();
    const pct = clamp(k.regulation / 100, 0, 1);
    if (pct > 0.01) {
      const regGrad = g.createLinearGradient(barX, barY, barX + barW, barY);
      regGrad.addColorStop(0, isMatched ? '#3de88c' : '#c97e2c');
      regGrad.addColorStop(1, isMatched ? '#a3ffd0' : '#f0b642');
      g.fillStyle = regGrad;
      roundRectPath(g, barX, barY, barW * pct, barH, 4);
      g.fill();
    }
    g.font = 'bold 7.5px "Consolas", monospace';
    g.fillStyle = '#fff5dc';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(
      `ZONE ${Math.round(k.regulation)}%  ·  LOCKED: ${k.zonesCompleted}`,
      px + pw * 0.5,
      barY + barH * 0.5 + 0.5
    );

    // Phase 6: Fragile Core Temperature Safe/Danger readout bar
    const coreY = py + 83;
    const coreH = 12;
    g.fillStyle = 'rgba(0, 0, 0, 0.62)';
    roundRectPath(g, barX, coreY, barW, coreH, 4);
    g.fill();
    const corePct = clamp((k.coreTemp - KILN_TEMP.MIN) / (KILN_TEMP.MELT - KILN_TEMP.MIN), 0, 1);
    const coreSafeStart = (KILN_TEMP.SAFE_LOW - KILN_TEMP.MIN) / (KILN_TEMP.MELT - KILN_TEMP.MIN);
    const coreSafeEnd = (KILN_TEMP.SAFE_HIGH - KILN_TEMP.MIN) / (KILN_TEMP.MELT - KILN_TEMP.MIN);
    // Subtle translucent safe band marker behind progress fill
    g.fillStyle = 'rgba(61, 232, 140, 0.24)';
    g.fillRect(barX + barW * coreSafeStart, coreY + 1, barW * (coreSafeEnd - coreSafeStart), coreH - 2);
    const coreCol =
      k.tempState === 'CRITICAL'
        ? '#ff3d2e'
        : k.tempState === 'DANGER'
          ? '#ff942e'
          : k.tempState === 'SAFE'
            ? '#4ef09c'
            : '#6ec4ff';
    g.fillStyle = coreCol;
    if (corePct > 0.01) {
      roundRectPath(g, barX, coreY, barW * corePct, coreH, 4);
      g.fill();
    }
    g.font = 'bold 7.5px "Consolas", monospace';
    g.fillStyle = '#ffffff';
    g.fillText(
      `CORE ${Math.round(k.coreTemp)}°C / ${KILN_TEMP.MELT}°C · ${k.tempState}`,
      px + pw * 0.5,
      coreY + coreH * 0.5 + 0.5
    );

    g.restore();
  }

  // Compact Score / Stability / Time plaque tucked under top-right controls
  function drawStatusPlaque(g) {
    if (state.mode === MODE.MENU) return;

    g.save();
    g.fillStyle = 'rgba(18, 12, 9, 0.84)';
    roundRectPath(g, 774, 48, 168, 66, 8);
    g.fill();
    g.strokeStyle = 'rgba(196, 146, 68, 0.56)';
    g.lineWidth = 1.5;
    g.stroke();

    // Score
    g.font = 'bold 10px "Trebuchet MS", sans-serif';
    g.fillStyle = '#c4ab84';
    g.textAlign = 'left';
    g.textBaseline = 'top';
    g.fillText('SCORE', 788, 56);
    g.fillText('BEST', 882, 56);

    g.font = 'bold 16px "Consolas", "Courier New", monospace';
    g.fillStyle = '#f9e7c5';
    g.fillText(String(Math.floor(state.score)).padStart(4, '0'), 788, 70);
    g.fillStyle = '#d4ad64';
    g.fillText(String(Math.floor(state.highScore)).padStart(4, '0'), 882, 70);

    // Furnace stability bar
    g.font = 'bold 9px "Trebuchet MS", sans-serif';
    g.fillStyle = '#a89275';
    g.fillText('FORGE', 788, 94);

    const barX = 842;
    const barY = 95;
    const barW = 86;
    const barH = 8;
    g.fillStyle = 'rgba(0, 0, 0, 0.55)';
    roundRectPath(g, barX, barY, barW, barH, 4);
    g.fill();

    const pct = clamp(state.stability / 100, 0, 1);
    g.fillStyle = pct > 0.5 ? '#e6b24c' : pct > 0.25 ? '#ee7c2e' : '#e0422f';
    if (pct > 0.01) {
      roundRectPath(g, barX, barY, barW * pct, barH, 4);
      g.fill();
    }

    // Phase 7: Dedicated Fragile Core Temperature & Stability HUD panel below Score plaque
    const k = state.kiln;
    const hudX = 774;
    const hudY = 120;
    const hudW = 168;
    const hudH = 56;
    const isCrit = k.tempState === 'CRITICAL';
    const isDanger = k.tempState === 'DANGER';
    const borderCol = isCrit
      ? '#ff4d38'
      : isDanger
        ? '#ff9838'
        : k.tempState === 'SAFE'
          ? 'rgba(98, 240, 160, 0.72)'
          : 'rgba(110, 196, 255, 0.72)';

    g.fillStyle = 'rgba(16, 11, 9, 0.9)';
    roundRectPath(g, hudX, hudY, hudW, hudH, 8);
    g.fill();
    g.strokeStyle = borderCol;
    g.lineWidth = isCrit ? 2.2 : 1.5;
    g.stroke();

    // Header: FRAGILE CORE + live temp status
    g.font = 'bold 9px "Trebuchet MS", sans-serif';
    g.textAlign = 'left';
    g.textBaseline = 'top';
    g.fillStyle = '#c8af86';
    g.fillText('FRAGILE CORE', hudX + 11, hudY + 8);

    g.textAlign = 'right';
    g.fillStyle = isCrit
      ? '#ff6b54'
      : isDanger
        ? '#ffae4a'
        : k.tempState === 'SAFE'
          ? '#6bf0a6'
          : '#7acbff';
    g.fillText(`${Math.round(k.coreTemp)}°C · ${k.tempState}`, hudX + hudW - 11, hudY + 8);

    // Core Temperature bar (with faint safe zone marker)
    const cBarX = hudX + 11;
    const cBarW = hudW - 22;
    const tBarY = hudY + 24;
    g.fillStyle = 'rgba(0, 0, 0, 0.62)';
    roundRectPath(g, cBarX, tBarY, cBarW, 9, 4);
    g.fill();
    const safeStart = (KILN_TEMP.SAFE_LOW - KILN_TEMP.MIN) / (KILN_TEMP.MELT - KILN_TEMP.MIN);
    const safeEnd = (KILN_TEMP.SAFE_HIGH - KILN_TEMP.MIN) / (KILN_TEMP.MELT - KILN_TEMP.MIN);
    g.fillStyle = 'rgba(61, 232, 140, 0.25)';
    g.fillRect(cBarX + cBarW * safeStart, tBarY + 1, cBarW * (safeEnd - safeStart), 7);
    const tempPct = clamp((k.coreTemp - KILN_TEMP.MIN) / (KILN_TEMP.MELT - KILN_TEMP.MIN), 0, 1);
    g.fillStyle = isCrit ? '#ff3d2e' : isDanger ? '#ff942e' : k.tempState === 'SAFE' ? '#4ef09c' : '#6ec4ff';
    if (tempPct > 0.01) {
      roundRectPath(g, cBarX, tBarY, cBarW * tempPct, 9, 4);
      g.fill();
    }

    // Core Stability bar + exact percentage
    const stabY = hudY + 39;
    g.font = 'bold 8px "Trebuchet MS", sans-serif';
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillStyle = '#a89275';
    g.fillText('STAB', cBarX, stabY + 4.5);

    const sBarX = cBarX + 28;
    const sBarW = cBarW - 56;
    g.fillStyle = 'rgba(0, 0, 0, 0.62)';
    roundRectPath(g, sBarX, stabY, sBarW, 8, 4);
    g.fill();
    const coreStabPct = clamp(k.coreIntegrity / 100, 0, 1);
    g.fillStyle =
      coreStabPct > 0.6 ? '#54e89c' : coreStabPct > 0.3 ? '#f0a63b' : '#ff4636';
    if (coreStabPct > 0.01) {
      roundRectPath(g, sBarX, stabY, sBarW * coreStabPct, 8, 4);
      g.fill();
    }

    g.font = 'bold 8.5px "Consolas", monospace';
    g.textAlign = 'right';
    g.fillStyle = '#f8e6c6';
    g.fillText(`${Math.round(k.coreIntegrity)}%`, hudX + hudW - 11, stabY + 4.5);

    // Phase 9 & 12: Compact Gravity Rotation Compass, 5-action countdown pips & draft badge
    const ph = state.physics;
    const physY = 182;
    const physH = 30;
    g.fillStyle = 'rgba(14, 14, 16, 0.9)';
    roundRectPath(g, hudX, physY, hudW, physH, 6);
    g.fill();
    g.strokeStyle =
      ph.rotateFlash > 0.08
        ? '#9ee8ff'
        : ph.actionCount === ACTIONS_PER_GRAVITY_SHIFT - 1
          ? 'rgba(255, 200, 82, 0.85)'
          : ph.gravityStep !== 0
            ? 'rgba(120, 210, 255, 0.65)'
            : 'rgba(180, 130, 56, 0.45)';
    g.lineWidth = ph.rotateFlash > 0.08 ? 1.9 : 1.2;
    g.stroke();

    // Line 1: Gravity vector arrow & degree + Draft status
    g.font = 'bold 8px "Consolas", monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = ph.gravityStep !== 0 ? '#9ee8ff' : '#b8e8cd';
    g.fillText(
      `GRAV ${ph.gravityArrow} ${ph.gravityAngleDeg}° · DRAFTS ${ph.draftLabel}`,
      hudX + hudW * 0.5,
      physY + 9.5
    );

    // Line 2: 5-action countdown pips before next 90° CW gravity shift
    g.font = 'bold 7.2px "Trebuchet MS", sans-serif';
    g.textAlign = 'left';
    g.fillStyle = ph.actionCount === ACTIONS_PER_GRAVITY_SHIFT - 1 ? '#ffd87a' : '#a89275';
    g.fillText('NEXT SHIFT', hudX + 10, physY + 21.5);
    for (let i = 0; i < ACTIONS_PER_GRAVITY_SHIFT; i++) {
      const px = hudX + 74 + i * 16;
      const py = physY + 21.5;
      const filled = i < ph.actionCount;
      g.fillStyle = filled
        ? ph.actionCount === ACTIONS_PER_GRAVITY_SHIFT - 1
          ? '#ffd166'
          : '#8be2ff'
        : '#2b2523';
      g.beginPath();
      g.arc(px, py, 3.6, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = filled ? '#d8f6ff' : '#574d48';
      g.lineWidth = 0.9;
      g.stroke();
    }

    // Brief directional glow edge & centered toast banner when gravity shifts 90° CW
    if (state.mode === MODE.PLAYING && ph.rotateFlash > 0.04) {
      g.save();
      g.globalAlpha = Math.min(1, ph.rotateFlash * 1.2);
      // Edge indicator along the new gravity direction
      g.fillStyle = 'rgba(122, 218, 255, 0.34)';
      if (ph.gravityStep === 0) g.fillRect(0, HEIGHT - 10, WIDTH, 10);
      else if (ph.gravityStep === 1) g.fillRect(0, 0, 10, HEIGHT);
      else if (ph.gravityStep === 2) g.fillRect(0, 0, WIDTH, 10);
      else g.fillRect(WIDTH - 10, 0, 10, HEIGHT);

      // Toast pill
      const tw = 276;
      const tx = WIDTH * 0.5 - tw * 0.5;
      const ty = 158;
      g.fillStyle = 'rgba(10, 20, 26, 0.94)';
      roundRectPath(g, tx, ty, tw, 24, 6);
      g.fill();
      g.strokeStyle = '#9ee8ff';
      g.lineWidth = 1.6;
      g.stroke();
      g.font = 'bold 10.5px "Trebuchet MS", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#dff6ff';
      g.fillText(ph.rotateBannerText, WIDTH * 0.5, ty + 12.5);
      g.restore();
    }

    g.restore();
  }

  // Phase 9: Diegetic Level 1 two-node tutorial beacons & step banner
  function drawLevel1Tutorial(g) {
    if (state.mode !== MODE.PLAYING) return;
    const tut = state.tutorial;
    if (state.level !== 1 || !tut.active || tut.completed || tut.dismissed) return;
    if (state.kiln.tempState === 'CRITICAL') return; // never block critical meltdown alert

    const k = state.kiln;
    const pulse = 0.5 + 0.5 * Math.sin(state.time * 6.5);
    const bob = Math.sin(state.time * 5.2) * 3.5;

    g.save();

    // Helper for small pulsing downward pointer chevron
    const drawPointer = (px, py, label, color) => {
      g.save();
      g.fillStyle = 'rgba(16, 11, 8, 0.92)';
      const w = Math.max(66, label.length * 6.2 + 16);
      roundRectPath(g, px - w * 0.5, py - 24, w, 18, 4);
      g.fill();
      g.strokeStyle = color;
      g.lineWidth = 1.4;
      g.stroke();

      g.font = 'bold 8.5px "Trebuchet MS", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#fff5dc';
      g.fillText(label, px, py - 14.5);

      g.fillStyle = color;
      g.beginPath();
      g.moveTo(px - 5, py - 5);
      g.lineTo(px + 5, py - 5);
      g.lineTo(px, py + 2);
      g.closePath();
      g.fill();
      g.restore();
    };

    // 1. Contextual world beacons based on current Level 1 onboarding step
    let bannerText = '';
    let bannerColor = '#f1c96e';

    if (tut.step === 1 || (tut.step === 4 && k.matchStatus !== 'matched')) {
      // Point directly at the first mismatched node's required swatch orb
      const targetIdx = !k.nodeAMatch ? 0 : 1;
      const reqColorIdx = targetIdx === 0 ? k.reqA : k.reqB;
      const node = state.pyrometer.nodes[targetIdx];
      const fc = FILAMENT_COLORS[reqColorIdx];
      const sx = node.swatchStartX + reqColorIdx * SWATCH_SPACING;
      const sy = node.swatchY;

      g.strokeStyle = fc.glow;
      g.lineWidth = 2.2;
      g.globalAlpha = 0.65 + pulse * 0.35;
      g.beginPath();
      g.arc(sx, sy, SWATCH_RADIUS + 4.5 + pulse * 2.5, 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 1;

      drawPointer(
        node.x,
        node.y - 34 + bob,
        `SET ${node.id} → ${fc.name} [${node.keyHint}]`,
        fc.glow
      );

      bannerText =
        tut.step === 1
          ? `STEP 1/4 · Match Node B to ${fc.name} (key [2] or click orb)`
          : `STEP 4/4 · Match A:${FILAMENT_COLORS[k.reqA].name} + B:${FILAMENT_COLORS[k.reqB].name}`;
      bannerColor = fc.glow;
    } else if (tut.step === 2) {
      drawPointer(626, 204 + bob, 'PUMP [SPACE]', '#ffd166');
      bannerText = `STEP 2/4 · Pump bellows to heat hearth (${state.targetMin}–${state.targetMax}°C)`;
      bannerColor = '#ffd166';
    } else if (tut.step === 3) {
      g.strokeStyle = `rgba(98, 240, 160, ${0.45 + pulse * 0.45})`;
      g.lineWidth = 2.5;
      roundRectPath(g, KILN.x + 12, KILN.y + 72, KILN.w - 24, 15, 5);
      g.stroke();
      drawPointer(KILN.mouthX, KILN.y - 4 + bob, 'HOLD 100%', '#7dffb2');
      bannerText = `STEP 3/4 · Colors locked! Hold steady to lock ${k.name}`;
      bannerColor = '#7dffb2';
    } else {
      bannerText = `STEP 4/4 · Hold ${k.name} at 100% to clear Level 1!`;
      bannerColor = '#7dffb2';
    }

    // 2. Compact tutorial step banner directly beneath Kiln Zone plaque (open wall band)
    const bx = 330;
    const by = 126;
    const bw = 300;
    const bh = 24;
    g.fillStyle = 'rgba(16, 11, 9, 0.9)';
    roundRectPath(g, bx, by, bw, bh, 6);
    g.fill();
    g.strokeStyle = bannerColor;
    g.lineWidth = 1.3 + tut.stepFlash * 1.4;
    g.stroke();

    g.font = 'bold 9.5px "Trebuchet MS", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#fff4da';
    g.fillText(`${bannerText}  [H]`, bx + bw * 0.5, by + bh * 0.5 + 0.5);

    g.restore();
  }

  function drawMenuOverlay(g) {
    g.save();
    // Darker industrial scrim so title pops over pipes & catwalk while keeping kiln/furnace glowing
    g.fillStyle = 'rgba(8, 5, 4, 0.44)';
    g.fillRect(0, 0, WIDTH, HEIGHT);

    // Title crest centered in upper-mid open room space
    const cx = WIDTH * 0.5;
    const cy = 176;

    g.textAlign = 'center';
    g.textBaseline = 'middle';

    // Forged title glow shadow
    g.shadowColor = 'rgba(255, 118, 28, 0.72)';
    g.shadowBlur = 26;
    g.font = 'bold 52px Georgia, "Times New Roman", serif';
    g.fillStyle = '#fce5b8';
    g.fillText('EMBER PYROMETER', cx, cy);
    g.shadowBlur = 0;

    // Brass hairline divider
    const lineGrad = g.createLinearGradient(cx - 170, cy, cx + 170, cy);
    lineGrad.addColorStop(0, 'rgba(227, 185, 99, 0)');
    lineGrad.addColorStop(0.5, 'rgba(227, 185, 99, 0.85)');
    lineGrad.addColorStop(1, 'rgba(227, 185, 99, 0)');
    g.strokeStyle = lineGrad;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(cx - 175, cy + 32);
    g.lineTo(cx + 175, cy + 32);
    g.stroke();

    // Crisp short subtitle
    g.font = 'bold 14px "Trebuchet MS", sans-serif';
    g.fillStyle = '#e0be8b';
    g.fillText('STOKE THE BELLOWS  ·  HOLD THE HEAT', cx, cy + 52);

    // Start button badge
    const pulse = 1 + Math.sin(state.time * 4) * 0.035;
    g.save();
    g.translate(cx, cy + 104);
    g.scale(pulse, pulse);

    const btnGrad = g.createLinearGradient(0, -22, 0, 22);
    btnGrad.addColorStop(0, '#c86a24');
    btnGrad.addColorStop(1, '#7d3411');
    g.fillStyle = btnGrad;
    roundRectPath(g, -112, -22, 224, 44, 8);
    g.fill();
    g.strokeStyle = '#f1cc78';
    g.lineWidth = 2;
    g.stroke();

    g.font = 'bold 16px "Trebuchet MS", sans-serif';
    g.fillStyle = '#fff1d1';
    g.fillText('ENTER  /  CLICK TO START', 0, 1);
    g.restore();

    g.restore();
  }

  function drawPausedOverlay(g) {
    g.save();
    g.fillStyle = 'rgba(10, 6, 4, 0.56)';
    g.fillRect(0, 0, WIDTH, HEIGHT);

    g.fillStyle = 'rgba(26, 17, 12, 0.92)';
    roundRectPath(g, WIDTH / 2 - 140, HEIGHT / 2 - 64, 280, 128, 12);
    g.fill();
    g.strokeStyle = '#d4a351';
    g.lineWidth = 2;
    g.stroke();

    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'bold 30px Georgia, serif';
    g.fillStyle = '#f7e0b5';
    g.fillText('PAUSED', WIDTH / 2, HEIGHT / 2 - 14);

    g.font = 'bold 13px "Trebuchet MS", sans-serif';
    g.fillStyle = '#c8af86';
    g.fillText('PRESS P OR CLICK TO RESUME', WIDTH / 2, HEIGHT / 2 + 26);
    g.restore();
  }

  function drawGameOverOverlay(g) {
    g.save();
    g.fillStyle = 'rgba(10, 5, 3, 0.62)';
    g.fillRect(0, 0, WIDTH, HEIGHT);

    g.fillStyle = 'rgba(28, 16, 12, 0.94)';
    roundRectPath(g, WIDTH / 2 - 190, HEIGHT / 2 - 102, 380, 204, 12);
    g.fill();
    g.strokeStyle = '#d4a351';
    g.lineWidth = 2;
    g.stroke();

    g.textAlign = 'center';
    g.textBaseline = 'middle';

    g.font = 'bold 26px Georgia, serif';
    g.fillStyle = state.failReason.includes('OVERHEATED') ? '#ff6242' : '#ff8b54';
    g.fillText(state.failReason || 'SHIFT ENDED', WIDTH / 2, HEIGHT / 2 - 58);

    g.font = 'bold 16px "Consolas", monospace';
    g.fillStyle = '#f8e6c6';
    g.fillText(
      `SCORE ${Math.floor(state.score)}   ·   BEST ${Math.floor(state.highScore)}`,
      WIDTH / 2,
      HEIGHT / 2 - 14
    );

    g.font = '12px "Trebuchet MS", sans-serif';
    g.fillStyle = '#c4ab84';
    g.fillText(
      `LVL ${state.level}  ·  Core ${Math.round(state.kiln.coreTemp)}°C  ·  Stab ${Math.round(state.kiln.coreIntegrity)}%  ·  Zones ${state.kiln.zonesCompleted}`,
      WIDTH / 2,
      HEIGHT / 2 + 16
    );

    const btnGrad = g.createLinearGradient(0, HEIGHT / 2 + 38, 0, HEIGHT / 2 + 78);
    btnGrad.addColorStop(0, '#c86a24');
    btnGrad.addColorStop(1, '#7d3411');
    g.fillStyle = btnGrad;
    roundRectPath(g, WIDTH / 2 - 110, HEIGHT / 2 + 40, 220, 40, 8);
    g.fill();
    g.strokeStyle = '#f1cc78';
    g.lineWidth = 2;
    g.stroke();

    g.font = 'bold 14px "Trebuchet MS", sans-serif';
    g.fillStyle = '#fff1d1';
    g.fillText('PRESS ENTER TO RESTART', WIDTH / 2, HEIGHT / 2 + 60);

    g.restore();
  }

  // Main fixed-clamped animation loop
  let lastTimestamp = 0;
  function gameLoop(timestamp) {
    if (!lastTimestamp) lastTimestamp = timestamp;
    const rawDt = (timestamp - lastTimestamp) / 1000;
    lastTimestamp = timestamp;
    const dt = clamp(rawDt, 0, 0.05);

    update(dt);
    render();
    requestAnimationFrame(gameLoop);
  }

  // Boot
  buildWorkshopBackground();
  applyKilnZoneTargets(0);
  evaluateKilnColorMatch(false);
  seedAmbientParticles();
  updateControlLabels();
  syncDomHud(true);
  requestAnimationFrame(gameLoop);
})();
