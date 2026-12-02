/* ==========================================================================
   NEWTON BALL — 2D Physics Puzzle Game
   Pure HTML5 + CSS3 + JavaScript + Canvas API
   ========================================================================== */

(() => {
  'use strict';

  const LOGICAL_W = 1000;
  const LOGICAL_H = 600;
  const STORAGE_KEY = 'newton_ball_save_v1';

  // ==================== PERSISTENT SAVE STATE ====================
  function loadSave() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          unlockedLevel: Math.max(1, Math.min(8, Number(parsed.unlockedLevel) || 1)),
          completedLevels: parsed.completedLevels || {},
          levelScores: parsed.levelScores || {},
          bestScore: Number(parsed.bestScore) || 0,
          sfxEnabled: parsed.sfxEnabled !== undefined ? Boolean(parsed.sfxEnabled) : true,
          musicEnabled: parsed.musicEnabled !== undefined ? Boolean(parsed.musicEnabled) : true
        };
      }
    } catch (_) { /* ignore storage errors */ }
    return {
      unlockedLevel: 1,
      completedLevels: {},
      levelScores: {},
      bestScore: 0,
      sfxEnabled: true,
      musicEnabled: true
    };
  }

  function persistSave(save) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
    } catch (_) { /* ignore */ }
  }

  const saveData = loadSave();

  // ==================== WEB AUDIO SYNTHESIZER ====================
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.musicTimer = null;
      this.musicStep = 0;
      this.arpNotes = [220, 261.63, 329.63, 392, 440, 392, 329.63, 293.66];
    }

    ensureContext() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    playTone(freq, duration, type = 'sine', gainVal = 0.14, slideTo = null) {
      if (!saveData.sfxEnabled) return;
      this.ensureContext();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + duration);
      }
      gain.gain.setValueAtTime(gainVal, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration);
    }

    playLaunch() {
      this.playTone(180, 0.18, 'triangle', 0.18, 520);
    }

    playBounce(intensity = 0.5, isPad = false) {
      const vol = Math.min(0.22, 0.04 + intensity * 0.16);
      if (isPad) {
        this.playTone(260, 0.2, 'sine', vol + 0.05, 680);
      } else {
        this.playTone(190 + intensity * 260, 0.08, 'sine', vol, 110);
      }
    }

    playTargetHit(isBoss = false) {
      if (isBoss) {
        this.playTone(440, 0.22, 'sawtooth', 0.14, 880);
        setTimeout(() => this.playTone(660, 0.25, 'triangle', 0.14, 1100), 60);
      } else {
        this.playTone(520, 0.14, 'triangle', 0.15, 980);
        setTimeout(() => this.playTone(780, 0.16, 'sine', 0.12, 1240), 45);
      }
    }

    playPulse() {
      this.playTone(140, 0.35, 'sawtooth', 0.16, 40);
      this.playTone(620, 0.22, 'sine', 0.12, 220);
    }

    playHazard() {
      this.playTone(160, 0.26, 'sawtooth', 0.18, 55);
    }

    playWin(isFinal = false) {
      const notes = isFinal ? [392, 493.88, 587.33, 783.99, 987.77] : [392, 493.88, 587.33, 783.99];
      notes.forEach((n, idx) => {
        setTimeout(() => this.playTone(n, 0.28, 'triangle', 0.15), idx * 95);
      });
    }

    playLose() {
      [330, 277.18, 220, 164.81].forEach((n, idx) => {
        setTimeout(() => this.playTone(n, 0.24, 'sawtooth', 0.11), idx * 110);
      });
    }

    playClick() {
      this.playTone(640, 0.05, 'sine', 0.08, 420);
    }

    startMusic() {
      if (!saveData.musicEnabled || this.musicTimer) return;
      this.ensureContext();
      this.musicTimer = setInterval(() => {
        if (!saveData.musicEnabled || !this.ctx || this.ctx.state !== 'running') return;
        const now = this.ctx.currentTime;
        const freq = this.arpNotes[this.musicStep % this.arpNotes.length];
        this.musicStep++;

        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * 0.5, now);
        gain.gain.setValueAtTime(0.028, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.4);
      }, 360);
    }

    stopMusic() {
      if (this.musicTimer) {
        clearInterval(this.musicTimer);
        this.musicTimer = null;
      }
    }

    syncMusic() {
      if (saveData.musicEnabled) {
        this.startMusic();
      } else {
        this.stopMusic();
      }
    }
  }

  const audio = new SoundEngine();

  // ==================== LEVEL DEFINITIONS (8 LEVELS) ====================
  const LEVELS = [
    {
      id: 1,
      name: 'Basic Momentum',
      mode: 'ZERO-G',
      gravity: 0,
      damping: 0.999,
      balls: 5,
      timeLimit: 60,
      launcher: { x: 145, y: 300 },
      hint: 'Drag back from the launcher to aim. Bank off walls to hit the target!',
      obstacles: [
        { x: 480, y: 300, w: 34, h: 130, angle: 0, kind: 'wall' },
        { x: 480, y: 120, w: 140, h: 20, angle: 0.32, kind: 'wall' },
        { x: 480, y: 480, w: 140, h: 20, angle: -0.32, kind: 'wall' }
      ],
      targets: [
        { x: 825, y: 300, r: 20, hp: 1 }
      ],
      spheres: [],
      pulseNodes: [],
      bumpers: []
    },
    {
      id: 2,
      name: 'Collision Challenge',
      mode: 'ZERO-G',
      gravity: 0,
      damping: 0.999,
      balls: 4,
      timeLimit: 65,
      launcher: { x: 130, y: 300 },
      hint: 'Hit both targets with limited balls! Use angled deflectors and Newton Spheres.',
      obstacles: [
        { x: 510, y: 300, w: 28, h: 170, angle: 0, kind: 'wall' },
        { x: 340, y: 145, w: 130, h: 18, angle: 0.42, kind: 'wall' },
        { x: 340, y: 455, w: 130, h: 18, angle: -0.42, kind: 'wall' },
        { x: 870, y: 300, w: 22, h: 140, angle: 0, kind: 'wall' }
      ],
      targets: [
        { x: 780, y: 155, r: 19, hp: 1 },
        { x: 780, y: 445, r: 19, hp: 1 }
      ],
      spheres: [
        { x: 650, y: 155, r: 15 },
        { x: 650, y: 445, r: 15 }
      ],
      pulseNodes: [],
      bumpers: []
    },
    {
      id: 3,
      name: 'Moving Hazards',
      mode: 'ZERO-G',
      gravity: 0,
      damping: 0.999,
      balls: 5,
      timeLimit: 75,
      launcher: { x: 120, y: 300 },
      hint: 'Time your shots past moving shields and avoid red hazard bars!',
      obstacles: [
        { x: 390, y: 300, w: 24, h: 140, angle: 0, kind: 'wall', moveY: 145, speed: 1.5, phase: 0 },
        { x: 590, y: 300, w: 22, h: 125, angle: 0, kind: 'hazard', moveY: 155, speed: 1.9, phase: Math.PI },
        { x: 740, y: 215, w: 80, h: 18, angle: 0, kind: 'wall' },
        { x: 740, y: 385, w: 80, h: 18, angle: 0, kind: 'wall' }
      ],
      targets: [
        { x: 850, y: 135, r: 18, hp: 1 },
        { x: 870, y: 300, r: 18, hp: 1 },
        { x: 850, y: 465, r: 18, hp: 1 }
      ],
      spheres: [],
      pulseNodes: [],
      bumpers: []
    },
    {
      id: 4,
      name: 'Gravity Challenge',
      mode: 'GRAVITY',
      gravity: 500,
      damping: 0.9995,
      balls: 5,
      timeLimit: 80,
      launcher: { x: 120, y: 455 },
      hint: 'Gravity is active! Aim high or ricochet off cyan bounce pads.',
      obstacles: [
        { x: 370, y: 555, w: 145, h: 20, angle: 0, kind: 'bounce' },
        { x: 640, y: 555, w: 145, h: 20, angle: 0, kind: 'bounce' },
        { x: 470, y: 270, w: 165, h: 20, angle: 0, kind: 'wall' },
        { x: 750, y: 350, w: 170, h: 20, angle: 0, kind: 'wall' },
        { x: 240, y: 390, w: 24, h: 120, angle: 0, kind: 'wall' }
      ],
      targets: [
        { x: 470, y: 195, r: 19, hp: 1 },
        { x: 750, y: 275, r: 19, hp: 1 },
        { x: 880, y: 495, r: 19, hp: 1 }
      ],
      spheres: [],
      pulseNodes: [],
      bumpers: []
    },
    {
      id: 5,
      name: 'Precision Master',
      mode: 'ZERO-G',
      gravity: 0,
      damping: 0.999,
      balls: 5,
      timeLimit: 85,
      launcher: { x: 110, y: 300 },
      hint: 'Thread the narrow passages and slip past the rotating neon blades!',
      obstacles: [
        { x: 310, y: 125, w: 24, h: 210, angle: 0, kind: 'wall' },
        { x: 310, y: 475, w: 24, h: 210, angle: 0, kind: 'wall' },
        { x: 485, y: 205, w: 135, h: 18, angle: 0, rotSpeed: 1.85, kind: 'wall' },
        { x: 485, y: 395, w: 135, h: 18, angle: 1.1, rotSpeed: -2.0, kind: 'wall' },
        { x: 665, y: 300, w: 24, h: 180, angle: 0, kind: 'wall' }
      ],
      targets: [
        { x: 790, y: 125, r: 18, hp: 1 },
        { x: 875, y: 235, r: 18, hp: 1 },
        { x: 875, y: 365, r: 18, hp: 1 },
        { x: 790, y: 475, r: 18, hp: 1 }
      ],
      spheres: [],
      pulseNodes: [],
      bumpers: [
        { x: 775, y: 300, r: 22 }
      ]
    },
    {
      id: 6,
      name: 'Chain Reaction',
      mode: 'ZERO-G',
      gravity: 0,
      damping: 0.999,
      balls: 4,
      timeLimit: 85,
      launcher: { x: 115, y: 300 },
      hint: 'Strike Newton Spheres & amber Pulse Nodes to trigger massive chain reactions!',
      obstacles: [
        { x: 635, y: 300, w: 20, h: 125, angle: 0, kind: 'hazard', moveY: 165, speed: 1.75, phase: 0 },
        { x: 485, y: 75, w: 140, h: 18, angle: 0, kind: 'wall' },
        { x: 485, y: 525, w: 140, h: 18, angle: 0, kind: 'wall' }
      ],
      targets: [
        { x: 525, y: 175, r: 18, hp: 1 },
        { x: 525, y: 425, r: 18, hp: 1 },
        { x: 845, y: 185, r: 18, hp: 1 },
        { x: 845, y: 415, r: 18, hp: 1 }
      ],
      spheres: [
        { x: 295, y: 300, r: 16 },
        { x: 750, y: 230, r: 15 },
        { x: 750, y: 370, r: 15 }
      ],
      pulseNodes: [
        { x: 470, y: 300, r: 19, radius: 175 },
        { x: 795, y: 300, r: 19, radius: 175 }
      ],
      bumpers: []
    },
    {
      id: 7,
      name: 'Advanced Physics',
      mode: 'GRAVITY',
      gravity: 490,
      damping: 0.9995,
      balls: 5,
      timeLimit: 95,
      launcher: { x: 110, y: 455 },
      hint: 'Combine bounce pads, moving platforms, and Newton Spheres under gravity!',
      obstacles: [
        { x: 340, y: 555, w: 130, h: 20, angle: 0, kind: 'bounce' },
        { x: 640, y: 555, w: 130, h: 20, angle: 0, kind: 'bounce' },
        { x: 495, y: 260, w: 135, h: 18, angle: 0, kind: 'wall', moveX: 75, speed: 1.5, phase: 0 },
        { x: 675, y: 340, w: 18, h: 110, angle: 0, kind: 'hazard', moveY: 95, speed: 1.85, phase: 1.2 },
        { x: 835, y: 255, w: 170, h: 20, angle: 0, kind: 'wall' },
        { x: 265, y: 260, w: 130, h: 18, angle: 0.3, kind: 'wall' }
      ],
      targets: [
        { x: 270, y: 175, r: 18, hp: 1 },
        { x: 505, y: 145, r: 18, hp: 1 },
        { x: 855, y: 195, r: 18, hp: 1 },
        { x: 860, y: 485, r: 18, hp: 1 }
      ],
      spheres: [
        { x: 785, y: 225, r: 15 }
      ],
      pulseNodes: [],
      bumpers: [
        { x: 500, y: 410, r: 22 }
      ]
    },
    {
      id: 8,
      name: 'Final Challenge',
      mode: 'GRAVITY',
      gravity: 450,
      damping: 0.9995,
      balls: 6,
      timeLimit: 110,
      launcher: { x: 110, y: 465 },
      hint: 'Destroy all targets and crack the 2-HP OMEGA CORE to complete Newton Ball!',
      obstacles: [
        { x: 325, y: 555, w: 135, h: 20, angle: 0, kind: 'bounce' },
        { x: 615, y: 555, w: 135, h: 20, angle: 0, kind: 'bounce' },
        { x: 455, y: 245, w: 145, h: 18, angle: 0, rotSpeed: 1.75, kind: 'wall' },
        { x: 660, y: 315, w: 20, h: 115, angle: 0, kind: 'hazard', moveY: 120, speed: 2.0, phase: 0 },
        { x: 825, y: 375, w: 165, h: 20, angle: -0.18, kind: 'wall' },
        { x: 245, y: 275, w: 110, h: 18, angle: 0.35, kind: 'wall' }
      ],
      targets: [
        { x: 245, y: 185, r: 18, hp: 1 },
        { x: 460, y: 115, r: 18, hp: 1 },
        { x: 865, y: 495, r: 18, hp: 1 },
        { x: 745, y: 145, r: 18, hp: 1 },
        { x: 855, y: 240, r: 28, hp: 2, isBoss: true }
      ],
      spheres: [
        { x: 775, y: 320, r: 15 }
      ],
      pulseNodes: [
        { x: 765, y: 235, r: 18, radius: 155 }
      ],
      bumpers: [
        { x: 470, y: 410, r: 22 }
      ]
    }
  ];

  // ==================== DOM REFERENCES ====================
  const screens = {
    menu: document.getElementById('screen-menu'),
    levels: document.getElementById('screen-levels'),
    game: document.getElementById('screen-game')
  };

  const modals = {
    howto: document.getElementById('modal-howto'),
    pause: document.getElementById('modal-pause'),
    win: document.getElementById('modal-win'),
    lose: document.getElementById('modal-lose')
  };

  const gameCanvas = document.getElementById('game-canvas');
  const ctx = gameCanvas.getContext('2d');
  const bgCanvas = document.getElementById('bg-canvas');
  const bgCtx = bgCanvas.getContext('2d');

  // ==================== BACKGROUND STARFIELD ====================
  const bgStars = Array.from({ length: 70 }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: 0.7 + Math.random() * 1.8,
    speed: 0.008 + Math.random() * 0.02,
    alpha: 0.25 + Math.random() * 0.6
  }));

  function resizeBg() {
    bgCanvas.width = window.innerWidth;
    bgCanvas.height = window.innerHeight;
  }
  window.addEventListener('resize', resizeBg);
  resizeBg();

  function renderBackground(dt) {
    bgCtx.clearRect(0, 0, bgCanvas.width, bgCanvas.height);
    for (const s of bgStars) {
      s.y = (s.y + s.speed * dt) % 1;
      bgCtx.fillStyle = `rgba(140, 220, 255, ${s.alpha})`;
      bgCtx.beginPath();
      bgCtx.arc(s.x * bgCanvas.width, s.y * bgCanvas.height, s.r, 0, Math.PI * 2);
      bgCtx.fill();
    }
  }

  // ==================== GAME STATE ====================
  let currentLevelIdx = 0;
  let gameState = 'menu'; // 'menu' | 'playing' | 'paused' | 'won' | 'lost'
  let levelTime = 0;
  let timeLeft = 60;
  let ballsLeft = 5;
  let score = 0;
  let comboCount = 0;
  let screenShake = 0;
  let bannerTimeout = null;
  let settleTimer = 0;
  let victoryAnimTimer = 0;

  let balls = [];
  let obstacles = [];
  let targets = [];
  let pulseNodes = [];
  let bumpers = [];
  let particles = [];
  let shockwaves = [];
  let floatingTexts = [];

  // Slingshot / Aiming
  const MAX_DRAG = 135;
  const POWER_SCALE = 8.4; // 135 * 8.4 = ~1134 px/s max
  let isDragging = false;
  let dragStart = { x: 0, y: 0 };
  let dragCurr = { x: 0, y: 0 };

  // ==================== UI HELPERS ====================
  function showScreen(name) {
    Object.values(screens).forEach((el) => el.classList.remove('active'));
    screens[name].classList.add('active');
  }

  function hideAllModals() {
    Object.values(modals).forEach((el) => el.classList.add('hidden'));
  }

  function syncAudioUI() {
    const sfxBtn = document.getElementById('btn-toggle-sfx');
    const musicBtn = document.getElementById('btn-toggle-music');
    const hudSfx = document.getElementById('btn-hud-sfx');
    const hudMusic = document.getElementById('btn-hud-music');

    sfxBtn.classList.toggle('active', saveData.sfxEnabled);
    document.getElementById('sfx-label').textContent = `SOUND: ${saveData.sfxEnabled ? 'ON' : 'OFF'}`;
    musicBtn.classList.toggle('active', saveData.musicEnabled);
    document.getElementById('music-label').textContent = `MUSIC: ${saveData.musicEnabled ? 'ON' : 'OFF'}`;

    hudSfx.classList.toggle('muted', !saveData.sfxEnabled);
    hudMusic.classList.toggle('muted', !saveData.musicEnabled);
  }

  function refreshMenuUI() {
    document.getElementById('menu-best-score').textContent = saveData.bestScore.toLocaleString();
    syncAudioUI();
  }

  function renderLevelSelect() {
    const grid = document.getElementById('levels-grid');
    grid.innerHTML = '';
    document.getElementById('levels-unlocked-count').textContent = saveData.unlockedLevel;

    LEVELS.forEach((lvl, idx) => {
      const unlocked = lvl.id <= saveData.unlockedLevel;
      const completed = Boolean(saveData.completedLevels[lvl.id]);
      const bestLvlScore = saveData.levelScores[lvl.id] || 0;

      const card = document.createElement('button');
      card.type = 'button';
      card.className = `level-card${unlocked ? '' : ' locked'}${completed ? ' completed' : ''}`;
      card.disabled = !unlocked;

      const badgeClass = completed ? 'badge-done' : unlocked ? 'badge-open' : 'badge-lock';
      const badgeText = completed ? 'CLEAR' : unlocked ? 'OPEN' : 'LOCKED';

      card.innerHTML = `
        <div class="level-card-top">
          <span class="level-num">${String(lvl.id).padStart(2, '0')}</span>
          <span class="level-status-badge ${badgeClass}">${badgeText}</span>
        </div>
        <div class="level-name">${lvl.name}</div>
        <div class="level-meta">
          <span>${lvl.mode}</span>
          <span>${bestLvlScore > 0 ? 'BEST ' + bestLvlScore : lvl.balls + ' BALLS'}</span>
        </div>
      `;

      if (unlocked) {
        card.addEventListener('click', () => {
          audio.playClick();
          startLevel(idx);
        });
      }
      grid.appendChild(card);
    });
  }

  function updateHUD() {
    const lvl = LEVELS[currentLevelIdx];
    document.getElementById('hud-level').textContent = `${lvl.id}`;
    const modeEl = document.getElementById('hud-mode');
    modeEl.textContent = lvl.mode;
    modeEl.classList.toggle('gravity', lvl.gravity > 0);
    document.getElementById('hud-score').textContent = score.toLocaleString();

    const mins = Math.floor(Math.max(0, timeLeft) / 60);
    const secs = Math.floor(Math.max(0, timeLeft) % 60);
    document.getElementById('hud-timer').textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    document.querySelector('.timer-box').classList.toggle('warning', timeLeft <= 10 && timeLeft > 0);

    const aliveTargets = targets.filter((t) => !t.destroyed).length;
    document.getElementById('hud-targets').textContent = aliveTargets;

    const ballsRow = document.getElementById('hud-balls');
    ballsRow.innerHTML = '';
    for (let i = 0; i < lvl.balls; i++) {
      const dot = document.createElement('span');
      dot.className = `hud-ball-dot${i < ballsLeft ? '' : ' empty'}`;
      ballsRow.appendChild(dot);
    }
  }

  // ==================== LEVEL LOADING ====================
  function startLevel(idx) {
    currentLevelIdx = idx;
    const lvl = LEVELS[idx];
    hideAllModals();
    showScreen('game');

    gameState = 'playing';
    levelTime = 0;
    timeLeft = lvl.timeLimit;
    ballsLeft = lvl.balls;
    score = 0;
    comboCount = 0;
    screenShake = 0;
    settleTimer = 0;
    victoryAnimTimer = 0;
    isDragging = false;

    balls = [];
    particles = [];
    shockwaves = [];
    floatingTexts = [];

    obstacles = lvl.obstacles.map((o) => ({
      ...o,
      baseX: o.x,
      baseY: o.y,
      vx: 0,
      vy: 0,
      rotSpeed: o.rotSpeed || 0,
      angle: o.angle || 0
    }));

    targets = lvl.targets.map((t) => ({
      ...t,
      maxHp: t.hp,
      destroyed: false,
      hitFlash: 0,
      pulse: Math.random() * Math.PI * 2
    }));

    lvl.spheres.forEach((s) => {
      balls.push({
        x: s.x,
        y: s.y,
        vx: 0,
        vy: 0,
        r: s.r,
        mass: 1.35,
        restitution: 0.92,
        type: 'newton',
        trail: [],
        alive: true
      });
    });

    pulseNodes = lvl.pulseNodes.map((p) => ({
      ...p,
      triggered: false,
      pulse: Math.random() * Math.PI * 2
    }));

    bumpers = lvl.bumpers.map((b) => ({
      ...b,
      hitFlash: 0
    }));

    // Show level intro banner
    const banner = document.getElementById('level-banner');
    document.getElementById('banner-level-num').textContent = `LEVEL ${lvl.id}`;
    document.getElementById('banner-level-name').textContent = lvl.name.toUpperCase();
    document.getElementById('banner-level-hint').textContent = lvl.hint;
    banner.classList.remove('hidden');
    clearTimeout(bannerTimeout);
    bannerTimeout = setTimeout(() => banner.classList.add('hidden'), 3400);

    audio.syncMusic();
    updateHUD();
  }

  // ==================== EFFECTS & POPUPS ====================
  function spawnParticles(x, y, color, count = 16, speedScale = 1) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (55 + Math.random() * 230) * speedScale;
      particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        r: 1.8 + Math.random() * 3.2,
        life: 0.35 + Math.random() * 0.45,
        maxLife: 0.8,
        color
      });
    }
  }

  function spawnShockwave(x, y, maxR, color) {
    shockwaves.push({ x, y, r: 8, maxR, color, life: 0.42, maxLife: 0.42 });
  }

  function addFloatingText(x, y, text, color = '#00f0ff') {
    floatingTexts.push({ x, y, text, color, life: 0.95, maxLife: 0.95 });
  }

  // ==================== PHYSICS & COLLISIONS ====================
  function triggerPulseNode(node) {
    if (node.triggered) return;
    node.triggered = true;
    audio.playPulse();
    screenShake = Math.max(screenShake, 10);
    spawnShockwave(node.x, node.y, node.radius, '#fbbf24');
    spawnParticles(node.x, node.y, '#fbbf24', 32, 1.35);
    addFloatingText(node.x, node.y - 18, 'CHAIN PULSE!', '#fbbf24');
    score += 100;

    // Push balls within radius
    for (const b of balls) {
      if (!b.alive) continue;
      const dx = b.x - node.x;
      const dy = b.y - node.y;
      const dist = Math.hypot(dx, dy);
      if (dist < node.radius && dist > 0.01) {
        const force = (1 - dist / node.radius) * 680 + 240;
        b.vx += (dx / dist) * force;
        b.vy += (dy / dist) * force;
      }
    }

    // Damage targets within radius
    for (const t of targets) {
      if (t.destroyed) continue;
      const dist = Math.hypot(t.x - node.x, t.y - node.y);
      if (dist <= node.radius + t.r) {
        damageTarget(t);
      }
    }

    // Chain-trigger other pulse nodes
    for (const other of pulseNodes) {
      if (!other.triggered && Math.hypot(other.x - node.x, other.y - node.y) <= node.radius + other.r) {
        setTimeout(() => triggerPulseNode(other), 90);
      }
    }
  }

  function damageTarget(t) {
    if (t.destroyed) return;
    t.hp -= 1;
    t.hitFlash = 1;
    if (t.hp <= 0) {
      t.destroyed = true;
      comboCount += 1;
      const pts = (t.isBoss ? 600 : 250) + (comboCount > 1 ? (comboCount - 1) * 75 : 0);
      score += pts;
      audio.playTargetHit(t.isBoss);
      screenShake = Math.max(screenShake, t.isBoss ? 14 : 7);
      const col = t.isBoss ? '#fbbf24' : '#ff2e93';
      spawnParticles(t.x, t.y, col, t.isBoss ? 48 : 26, t.isBoss ? 1.5 : 1.1);
      spawnShockwave(t.x, t.y, t.isBoss ? 110 : 58, col);
      addFloatingText(t.x, t.y - 16, `+${pts}`, col);
      updateHUD();
    } else {
      // Boss shield cracked
      score += 150;
      audio.playTargetHit(false);
      screenShake = Math.max(screenShake, 8);
      spawnParticles(t.x, t.y, '#00f0ff', 22, 1.1);
      spawnShockwave(t.x, t.y, 70, '#00f0ff');
      addFloatingText(t.x, t.y - 24, 'SHIELD CRACKED!', '#00f0ff');
      updateHUD();
    }
  }

  function resolveBallOBB(b, obs) {
    const cos = Math.cos(-obs.angle);
    const sin = Math.sin(-obs.angle);
    const relX = b.x - obs.x;
    const relY = b.y - obs.y;

    // Local coordinates
    const lx = relX * cos - relY * sin;
    const ly = relX * sin + relY * cos;

    const hw = obs.w * 0.5;
    const hh = obs.h * 0.5;
    const cx = Math.max(-hw, Math.min(hw, lx));
    const cy = Math.max(-hh, Math.min(hh, ly));

    let dx = lx - cx;
    let dy = ly - cy;
    let distSq = dx * dx + dy * dy;

    if (distSq >= b.r * b.r) return;

    let nxLocal = 0;
    let nyLocal = 0;
    let penetration = 0;

    if (distSq > 1e-6) {
      const dist = Math.sqrt(distSq);
      nxLocal = dx / dist;
      nyLocal = dy / dist;
      penetration = b.r - dist;
    } else {
      // Ball center is inside the box; push out along shallowest axis
      const penX = hw - Math.abs(lx);
      const penY = hh - Math.abs(ly);
      if (penX < penY) {
        nxLocal = lx >= 0 ? 1 : -1;
        penetration = penX + b.r;
      } else {
        nyLocal = ly >= 0 ? 1 : -1;
        penetration = penY + b.r;
      }
    }

    // Rotate normal back to world space
    const wCos = Math.cos(obs.angle);
    const wSin = Math.sin(obs.angle);
    const nx = nxLocal * wCos - nyLocal * wSin;
    const ny = nxLocal * wSin + nyLocal * wCos;

    // Positional correction
    b.x += nx * penetration;
    b.y += ny * penetration;

    // Hazard check
    if (obs.kind === 'hazard') {
      if (b.type === 'player') {
        b.alive = false;
        audio.playHazard();
        screenShake = Math.max(screenShake, 8);
        spawnParticles(b.x, b.y, '#ff2e93', 24, 1.15);
        addFloatingText(b.x, b.y - 12, 'DESTROYED!', '#ff2e93');
        return;
      }
    }

    // Surface velocity at contact point (linear + rotational)
    const contactX = b.x - nx * b.r - obs.x;
    const contactY = b.y - ny * b.r - obs.y;
    const obsVx = obs.vx - obs.rotSpeed * contactY;
    const obsVy = obs.vy + obs.rotSpeed * contactX;

    const rvx = b.vx - obsVx;
    const rvy = b.vy - obsVy;
    const velAlongNormal = rvx * nx + rvy * ny;

    if (velAlongNormal < 0) {
      const isPad = obs.kind === 'bounce';
      const e = isPad ? 1.18 : b.restitution;
      let j = -(1 + e) * velAlongNormal;
      b.vx += j * nx;
      b.vy += j * ny;

      // Ensure bounce pads always give energetic lift
      if (isPad) {
        const postNormalSpeed = b.vx * nx + b.vy * ny;
        if (postNormalSpeed < 490) {
          b.vx += (490 - postNormalSpeed) * nx;
          b.vy += (490 - postNormalSpeed) * ny;
        }
      }

      const impact = Math.min(1, Math.abs(velAlongNormal) / 700);
      if (impact > 0.08) {
        audio.playBounce(impact, isPad);
        const col = isPad ? '#10ffb0' : obs.kind === 'hazard' ? '#ff2e93' : '#00f0ff';
        spawnParticles(b.x - nx * b.r, b.y - ny * b.r, col, isPad ? 12 : 6, 0.55);
      }
    }
  }

  function resolveBallToBall(a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const minDist = a.r + b.r;
    const distSq = dx * dx + dy * dy;
    if (distSq >= minDist * minDist || distSq < 1e-6) return;

    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const ny = dy / dist;
    const overlap = minDist - dist;

    const invMa = 1 / a.mass;
    const invMb = 1 / b.mass;
    const invSum = invMa + invMb;

    a.x -= nx * overlap * (invMa / invSum);
    a.y -= ny * overlap * (invMa / invSum);
    b.x += nx * overlap * (invMb / invSum);
    b.y += ny * overlap * (invMb / invSum);

    const rvx = b.vx - a.vx;
    const rvy = b.vy - a.vy;
    const velAlongNormal = rvx * nx + rvy * ny;
    if (velAlongNormal > 0) return;

    const e = Math.min(a.restitution, b.restitution);
    const j = (-(1 + e) * velAlongNormal) / invSum;
    a.vx -= j * invMa * nx;
    a.vy -= j * invMa * ny;
    b.vx += j * invMb * nx;
    b.vy += j * invMb * ny;

    const impact = Math.min(1, Math.abs(velAlongNormal) / 650);
    if (impact > 0.07) {
      audio.playBounce(impact, false);
      spawnParticles((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, '#a855f7', 8, 0.6);
    }
  }

  function stepPhysics(dt) {
    const lvl = LEVELS[currentLevelIdx];
    const SUBSTEPS = 6;
    const subDt = dt / SUBSTEPS;

    for (let step = 0; step < SUBSTEPS; step++) {
      // Update dynamic obstacles
      for (const obs of obstacles) {
        const prevX = obs.x;
        const prevY = obs.y;
        if (obs.moveX) {
          obs.x = obs.baseX + Math.sin(levelTime * obs.speed + (obs.phase || 0)) * obs.moveX;
        }
        if (obs.moveY) {
          obs.y = obs.baseY + Math.sin(levelTime * obs.speed + (obs.phase || 0)) * obs.moveY;
        }
        obs.vx = (obs.x - prevX) / subDt;
        obs.vy = (obs.y - prevY) / subDt;
        if (obs.rotSpeed) {
          obs.angle += obs.rotSpeed * subDt;
        }
      }

      // Integrate balls
      for (const b of balls) {
        if (!b.alive) continue;
        b.vy += lvl.gravity * subDt;
        const damp = Math.pow(lvl.damping, subDt * 60);
        b.vx *= damp;
        b.vy *= damp;
        b.x += b.vx * subDt;
        b.y += b.vy * subDt;

        // Clamp max speed for stability
        const spd = Math.hypot(b.vx, b.vy);
        if (spd > 1350) {
          b.vx = (b.vx / spd) * 1350;
          b.vy = (b.vy / spd) * 1350;
        }

        // Arena boundaries
        if (b.x - b.r < 0) {
          b.x = b.r;
          b.vx = Math.abs(b.vx) * b.restitution;
          audio.playBounce(Math.min(1, Math.abs(b.vx) / 600));
        } else if (b.x + b.r > LOGICAL_W) {
          b.x = LOGICAL_W - b.r;
          b.vx = -Math.abs(b.vx) * b.restitution;
          audio.playBounce(Math.min(1, Math.abs(b.vx) / 600));
        }

        if (b.y - b.r < 0) {
          b.y = b.r;
          b.vy = Math.abs(b.vy) * b.restitution;
          audio.playBounce(Math.min(1, Math.abs(b.vy) / 600));
        } else if (b.y + b.r > LOGICAL_H) {
          b.y = LOGICAL_H - b.r;
          b.vy = -Math.abs(b.vy) * b.restitution;
          // Floor friction in gravity mode
          if (lvl.gravity > 0) b.vx *= 0.96;
          if (Math.abs(b.vy) > 45) {
            audio.playBounce(Math.min(1, Math.abs(b.vy) / 600));
          }
        }

        // Ball vs Obstacles
        for (const obs of obstacles) {
          if (!b.alive) break;
          resolveBallOBB(b, obs);
        }

        // Ball vs Bumpers
        for (const bmp of bumpers) {
          const dx = b.x - bmp.x;
          const dy = b.y - bmp.y;
          const minD = b.r + bmp.r;
          const dSq = dx * dx + dy * dy;
          if (dSq < minD * minD && dSq > 1e-6) {
            const d = Math.sqrt(dSq);
            const nx = dx / d;
            const ny = dy / d;
            b.x += nx * (minD - d);
            b.y += ny * (minD - d);
            const vn = b.vx * nx + b.vy * ny;
            if (vn < 0) {
              b.vx -= 2.25 * vn * nx;
              b.vy -= 2.25 * vn * ny;
            }
            const spdNow = Math.hypot(b.vx, b.vy);
            if (spdNow < 420) {
              b.vx = nx * 420;
              b.vy = ny * 420;
            }
            bmp.hitFlash = 1;
            audio.playBounce(0.85, true);
            spawnParticles(bmp.x + nx * bmp.r, bmp.y + ny * bmp.r, '#a855f7', 10, 0.8);
          }
        }

        // Ball vs Pulse Nodes
        for (const node of pulseNodes) {
          if (node.triggered) continue;
          if (Math.hypot(b.x - node.x, b.y - node.y) <= b.r + node.r) {
            triggerPulseNode(node);
          }
        }

        // Ball vs Targets
        for (const t of targets) {
          if (t.destroyed) continue;
          const dx = b.x - t.x;
          const dy = b.y - t.y;
          const minD = b.r + t.r;
          const dSq = dx * dx + dy * dy;
          if (dSq <= minD * minD && dSq > 1e-6) {
            const d = Math.sqrt(dSq);
            const nx = dx / d;
            const ny = dy / d;
            b.x += nx * (minD - d);
            b.y += ny * (minD - d);
            const vn = b.vx * nx + b.vy * ny;
            if (vn < 0) {
              b.vx -= 1.8 * vn * nx;
              b.vy -= 1.8 * vn * ny;
            }
            damageTarget(t);
          }
        }
      }

      // Ball vs Ball collisions
      for (let i = 0; i < balls.length; i++) {
        if (!balls[i].alive) continue;
        for (let j = i + 1; j < balls.length; j++) {
          if (!balls[j].alive) continue;
          resolveBallToBall(balls[i], balls[j]);
        }
      }

      levelTime += subDt;
    }

    // Record motion trails
    for (const b of balls) {
      if (!b.alive) continue;
      b.trail.push({ x: b.x, y: b.y });
      if (b.trail.length > 14) b.trail.shift();
    }
  }

  // ==================== WIN / LOSE & PROGRESSION ====================
  function checkWinLose(dt) {
    const aliveTargets = targets.filter((t) => !t.destroyed).length;
    if (aliveTargets === 0) {
      handleWin();
      return;
    }

    timeLeft -= dt;
    if (timeLeft <= 0) {
      timeLeft = 0;
      handleLose('Time expired!');
      return;
    }

    if (ballsLeft <= 0) {
      const anyActivePlayerBall = balls.some(
        (b) => b.alive && b.type === 'player' && Math.hypot(b.vx, b.vy) > 22
      );
      const anyFastNewtonBall = balls.some(
        (b) => b.alive && b.type === 'newton' && Math.hypot(b.vx, b.vy) > 35
      );

      if (!anyActivePlayerBall && !anyFastNewtonBall) {
        settleTimer += dt;
        if (settleTimer >= 0.75) {
          handleLose('Out of balls!');
        }
      } else {
        settleTimer += dt * 0.25;
        if (settleTimer >= 4.0) {
          handleLose('Out of balls!');
        }
      }
    }
  }

  function handleWin() {
    gameState = 'won';
    const lvl = LEVELS[currentLevelIdx];
    const ballBonus = ballsLeft * 200;
    const timeBonus = Math.floor(timeLeft) * 15;
    const finalScore = score + ballBonus + timeBonus;
    score = finalScore;

    // Update saved progress
    saveData.completedLevels[lvl.id] = true;
    saveData.levelScores[lvl.id] = Math.max(saveData.levelScores[lvl.id] || 0, finalScore);
    if (lvl.id >= saveData.unlockedLevel && lvl.id < LEVELS.length) {
      saveData.unlockedLevel = lvl.id + 1;
    }
    const totalBest = Object.values(saveData.levelScores).reduce((acc, v) => acc + v, 0);
    saveData.bestScore = Math.max(saveData.bestScore, totalBest);
    persistSave(saveData);
    refreshMenuUI();

    const isFinal = lvl.id === LEVELS.length;
    audio.playWin(isFinal);

    if (isFinal) {
      victoryAnimTimer = 2.6;
      // Special Level 8 victory fireworks
      for (let i = 0; i < 6; i++) {
        setTimeout(() => {
          const fx = 160 + Math.random() * 680;
          const fy = 100 + Math.random() * 340;
          const colors = ['#00f0ff', '#a855f7', '#ff2e93', '#fbbf24', '#10ffb0'];
          const c = colors[i % colors.length];
          spawnParticles(fx, fy, c, 45, 1.5);
          spawnShockwave(fx, fy, 130, c);
        }, i * 240);
      }
    }

    document.getElementById('win-badge').textContent = isFinal ? 'ALL LEVELS CONQUERED!' : 'STAGE CLEAR';
    document.getElementById('win-title').textContent = isFinal ? 'NEWTON MASTER!' : 'LEVEL COMPLETED';
    document.getElementById('win-score').textContent = finalScore.toLocaleString();
    document.getElementById('win-balls').textContent = ballsLeft;
    document.getElementById('win-time').textContent = `${Math.max(1, Math.round(lvl.timeLimit - timeLeft))}s`;

    const nextBtn = document.getElementById('btn-next-level');
    nextBtn.style.display = isFinal ? 'none' : 'inline-flex';

    setTimeout(() => {
      if (gameState === 'won') modals.win.classList.remove('hidden');
    }, isFinal ? 1300 : 380);
  }

  function handleLose(reason) {
    gameState = 'lost';
    audio.playLose();
    document.getElementById('lose-reason').textContent = reason;
    document.getElementById('lose-score').textContent = score.toLocaleString();
    modals.lose.classList.remove('hidden');
  }

  // ==================== INPUT & SLINGSHOT AIMING ====================
  function getCanvasPos(clientX, clientY) {
    const rect = gameCanvas.getBoundingClientRect();
    const scaleX = LOGICAL_W / rect.width;
    const scaleY = LOGICAL_H / rect.height;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY
    };
  }

  function onPointerDown(e) {
    if (gameState !== 'playing' || ballsLeft <= 0) return;
    audio.ensureContext();
    audio.syncMusic();

    const pos = getCanvasPos(e.clientX, e.clientY);
    isDragging = true;
    dragStart = pos;
    dragCurr = pos;
    if (gameCanvas.setPointerCapture) {
      try { gameCanvas.setPointerCapture(e.pointerId); } catch (_) {}
    }
  }

  function onPointerMove(e) {
    if (!isDragging) return;
    dragCurr = getCanvasPos(e.clientX, e.clientY);
  }

  function onPointerUp() {
    if (!isDragging) return;
    isDragging = false;
    if (gameState !== 'playing' || ballsLeft <= 0) return;

    let dx = dragStart.x - dragCurr.x;
    let dy = dragStart.y - dragCurr.y;
    const dist = Math.hypot(dx, dy);

    if (dist < 16) return; // Cancel if barely dragged

    const clampedDist = Math.min(MAX_DRAG, dist);
    const vx = (dx / dist) * clampedDist * POWER_SCALE;
    const vy = (dy / dist) * clampedDist * POWER_SCALE;

    const lvl = LEVELS[currentLevelIdx];
    balls.push({
      x: lvl.launcher.x,
      y: lvl.launcher.y,
      vx,
      vy,
      r: 13,
      mass: 1.0,
      restitution: lvl.gravity > 0 ? 0.82 : 0.88,
      type: 'player',
      trail: [],
      alive: true
    });

    ballsLeft -= 1;
    settleTimer = 0;
    audio.playLaunch();
    spawnParticles(lvl.launcher.x, lvl.launcher.y, '#00f0ff', 12, 0.75);
    updateHUD();
  }

  gameCanvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isDragging) {
      isDragging = false;
      return;
    }
    if (e.key.toLowerCase() === 'p') {
      if (gameState === 'playing') pauseGame();
      else if (gameState === 'paused') resumeGame();
    }
    if (e.key.toLowerCase() === 'r' && (gameState === 'playing' || gameState === 'paused')) {
      startLevel(currentLevelIdx);
    }
  });

  // ==================== RENDERING ====================
  function renderTrajectory(launcher, vx, vy, gravity, damping) {
    let sx = launcher.x;
    let sy = launcher.y;
    let svx = vx;
    let svy = vy;
    const stepDt = 0.025;

    for (let i = 1; i <= 26; i++) {
      svy += gravity * stepDt;
      const damp = Math.pow(damping, stepDt * 60);
      svx *= damp;
      svy *= damp;
      sx += svx * stepDt;
      sy += svy * stepDt;

      if (sx < 13 || sx > LOGICAL_W - 13) svx *= -0.85;
      if (sy < 13 || sy > LOGICAL_H - 13) svy *= -0.85;

      const alpha = Math.max(0.08, 1 - i / 28);
      ctx.fillStyle = `rgba(0, 240, 255, ${alpha * 0.75})`;
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(2, 4.2 - i * 0.09), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function renderGame() {
    const lvl = LEVELS[currentLevelIdx];
    ctx.save();
    ctx.clearRect(0, 0, LOGICAL_W, LOGICAL_H);

    if (screenShake > 0.2) {
      const sx = (Math.random() - 0.5) * screenShake;
      const sy = (Math.random() - 0.5) * screenShake;
      ctx.translate(sx, sy);
    }

    // Subtle futuristic grid
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.055)';
    ctx.lineWidth = 1;
    for (let x = 50; x < LOGICAL_W; x += 50) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, LOGICAL_H);
      ctx.stroke();
    }
    for (let y = 50; y < LOGICAL_H; y += 50) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(LOGICAL_W, y);
      ctx.stroke();
    }

    // Gravity indicator arrows if gravity is active
    if (lvl.gravity > 0) {
      ctx.fillStyle = 'rgba(168, 85, 247, 0.14)';
      ctx.font = '700 13px Orbitron, sans-serif';
      ctx.fillText('▼ GRAVITY ACTIVE', 18, 26);
    }

    // Launcher pad
    const lx = lvl.launcher.x;
    const ly = lvl.launcher.y;
    ctx.save();
    ctx.beginPath();
    ctx.arc(lx, ly, 24, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(lx, ly, 16, 0, Math.PI * 2);
    ctx.fillStyle = ballsLeft > 0 ? 'rgba(0, 240, 255, 0.18)' : 'rgba(143, 163, 199, 0.08)';
    ctx.fill();
    ctx.restore();

    // Obstacles
    for (const obs of obstacles) {
      ctx.save();
      ctx.translate(obs.x, obs.y);
      ctx.rotate(obs.angle);

      let stroke = '#00f0ff';
      let fill = 'rgba(15, 32, 70, 0.9)';
      if (obs.kind === 'bounce') {
        stroke = '#10ffb0';
        fill = 'rgba(16, 255, 176, 0.22)';
      } else if (obs.kind === 'hazard') {
        stroke = '#ff2e93';
        fill = 'rgba(255, 46, 147, 0.25)';
      }

      ctx.shadowColor = stroke;
      ctx.shadowBlur = 12;
      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-obs.w / 2, -obs.h / 2, obs.w, obs.h, 6);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Bumpers
    for (const bmp of bumpers) {
      ctx.save();
      ctx.shadowColor = '#a855f7';
      ctx.shadowBlur = 14 + bmp.hitFlash * 16;
      ctx.fillStyle = bmp.hitFlash > 0.1 ? 'rgba(168, 85, 247, 0.55)' : 'rgba(168, 85, 247, 0.22)';
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(bmp.x, bmp.y, bmp.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Pulse Nodes
    for (const node of pulseNodes) {
      if (node.triggered) continue;
      const pulseScale = 1 + Math.sin(node.pulse) * 0.08;
      ctx.save();
      ctx.shadowColor = '#fbbf24';
      ctx.shadowBlur = 16;
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.35)';
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = 'rgba(251, 191, 36, 0.28)';
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(node.x, node.y, node.r * pulseScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#fff';
      ctx.font = '700 11px Orbitron, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⚡', node.x, node.y + 1);
      ctx.restore();
    }

    // Targets
    for (const t of targets) {
      if (t.destroyed) continue;
      const pulse = Math.sin(t.pulse) * 2.2;
      const mainColor = t.isBoss ? '#fbbf24' : '#ff2e93';

      ctx.save();
      ctx.shadowColor = mainColor;
      ctx.shadowBlur = 18;
      ctx.strokeStyle = mainColor;
      ctx.lineWidth = t.isBoss ? 3 : 2.2;
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r + pulse, 0, Math.PI * 2);
      ctx.stroke();

      const grad = ctx.createRadialGradient(t.x - 4, t.y - 4, 2, t.x, t.y, t.r);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.45, mainColor);
      grad.addColorStop(1, 'rgba(255, 46, 147, 0.15)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r * 0.72, 0, Math.PI * 2);
      ctx.fill();

      if (t.isBoss) {
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 10px Orbitron, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`OMEGA HP:${t.hp}`, t.x, t.y - t.r - 10);
      }
      ctx.restore();
    }

    // Slingshot Aiming Preview
    if (isDragging && ballsLeft > 0) {
      const dx = dragStart.x - dragCurr.x;
      const dy = dragStart.y - dragCurr.y;
      const dist = Math.hypot(dx, dy);
      if (dist >= 16) {
        const clamped = Math.min(MAX_DRAG, dist);
        const vx = (dx / dist) * clamped * POWER_SCALE;
        const vy = (dy / dist) * clamped * POWER_SCALE;
        const powerPct = Math.round((clamped / MAX_DRAG) * 100);

        renderTrajectory(lvl.launcher, vx, vy, lvl.gravity, lvl.damping);

        // Pullback elastic line
        const pullX = lx - (dx / dist) * Math.min(60, clamped * 0.45);
        const pullY = ly - (dy / dist) * Math.min(60, clamped * 0.45);
        ctx.save();
        ctx.strokeStyle = '#00f0ff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(pullX, pullY);
        ctx.stroke();

        // Preview ball on slingshot
        ctx.fillStyle = '#00f0ff';
        ctx.shadowColor = '#00f0ff';
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(pullX, pullY, 12, 0, Math.PI * 2);
        ctx.fill();

        // Power label
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#fff';
        ctx.font = '700 13px Orbitron, sans-serif';
        ctx.fillText(`${powerPct}%`, lx - 16, ly - 32);
        ctx.restore();
      }
    }

    // Balls & Trails
    for (const b of balls) {
      if (!b.alive) continue;
      const isPlayer = b.type === 'player';
      const glow = isPlayer ? '#00f0ff' : '#c084fc';

      for (let i = 0; i < b.trail.length; i++) {
        const pt = b.trail[i];
        const ratio = (i + 1) / b.trail.length;
        ctx.fillStyle = isPlayer
          ? `rgba(0, 240, 255, ${ratio * 0.25})`
          : `rgba(192, 132, 252, ${ratio * 0.22})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, b.r * ratio * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.shadowColor = glow;
      ctx.shadowBlur = 16;
      const grad = ctx.createRadialGradient(b.x - b.r * 0.3, b.y - b.r * 0.3, 2, b.x, b.y, b.r);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.55, glow);
      grad.addColorStop(1, isPlayer ? '#0284c7' : '#6b21a8');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Shockwaves
    for (const sw of shockwaves) {
      const alpha = sw.life / sw.maxLife;
      ctx.save();
      ctx.strokeStyle = sw.color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Particles
    for (const p of particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Floating score texts
    for (const ft of floatingTexts) {
      const alpha = Math.max(0, ft.life / ft.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = ft.color;
      ctx.font = '700 15px Orbitron, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    ctx.restore();
  }

  // ==================== MAIN GAME LOOP ====================
  let lastTime = performance.now();

  function updateVisualEffects(dt) {
    screenShake = Math.max(0, screenShake - dt * 28);

    for (const t of targets) {
      t.pulse += dt * 4;
      t.hitFlash = Math.max(0, t.hitFlash - dt * 4);
    }
    for (const node of pulseNodes) {
      node.pulse += dt * 4.5;
    }
    for (const bmp of bumpers) {
      bmp.hitFlash = Math.max(0, bmp.hitFlash - dt * 5);
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const sw = shockwaves[i];
      sw.life -= dt;
      sw.r += (sw.maxR / sw.maxLife) * dt;
      if (sw.life <= 0) shockwaves.splice(i, 1);
    }
    for (let i = floatingTexts.length - 1; i >= 0; i--) {
      const ft = floatingTexts[i];
      ft.y -= 32 * dt;
      ft.life -= dt;
      if (ft.life <= 0) floatingTexts.splice(i, 1);
    }
  }

  function loop(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    renderBackground(dt);

    if (gameState === 'playing') {
      stepPhysics(dt);
      checkWinLose(dt);
      updateVisualEffects(dt);
      updateHUD();
      renderGame();
    } else if (gameState === 'won' && victoryAnimTimer > 0) {
      victoryAnimTimer -= dt;
      updateVisualEffects(dt);
      renderGame();
    } else if (gameState === 'paused' || gameState === 'won' || gameState === 'lost') {
      renderGame();
    }

    requestAnimationFrame(loop);
  }

  // ==================== BUTTONS & NAVIGATION ====================
  function pauseGame() {
    if (gameState !== 'playing') return;
    gameState = 'paused';
    modals.pause.classList.remove('hidden');
  }

  function resumeGame() {
    if (gameState !== 'paused') return;
    modals.pause.classList.add('hidden');
    gameState = 'playing';
    lastTime = performance.now();
  }

  document.getElementById('btn-play').addEventListener('click', () => {
    audio.playClick();
    audio.syncMusic();
    startLevel(Math.min(saveData.unlockedLevel - 1, LEVELS.length - 1));
  });

  document.getElementById('btn-levels').addEventListener('click', () => {
    audio.playClick();
    renderLevelSelect();
    showScreen('levels');
  });

  document.getElementById('btn-levels-back').addEventListener('click', () => {
    audio.playClick();
    showScreen('menu');
  });

  document.getElementById('btn-how-to-play').addEventListener('click', () => {
    audio.playClick();
    modals.howto.classList.remove('hidden');
  });

  document.getElementById('btn-howto-close').addEventListener('click', () => {
    audio.playClick();
    modals.howto.classList.add('hidden');
  });

  function toggleSfx() {
    saveData.sfxEnabled = !saveData.sfxEnabled;
    persistSave(saveData);
    syncAudioUI();
    if (saveData.sfxEnabled) audio.playClick();
  }

  function toggleMusic() {
    saveData.musicEnabled = !saveData.musicEnabled;
    persistSave(saveData);
    syncAudioUI();
    audio.syncMusic();
    audio.playClick();
  }

  document.getElementById('btn-toggle-sfx').addEventListener('click', toggleSfx);
  document.getElementById('btn-toggle-music').addEventListener('click', toggleMusic);
  document.getElementById('btn-hud-sfx').addEventListener('click', toggleSfx);
  document.getElementById('btn-hud-music').addEventListener('click', toggleMusic);

  document.getElementById('btn-pause').addEventListener('click', () => {
    audio.playClick();
    pauseGame();
  });
  document.getElementById('btn-restart').addEventListener('click', () => {
    audio.playClick();
    startLevel(currentLevelIdx);
  });
  document.getElementById('btn-home').addEventListener('click', () => {
    audio.playClick();
    gameState = 'menu';
    hideAllModals();
    refreshMenuUI();
    showScreen('menu');
  });

  // Pause modal buttons
  document.getElementById('btn-resume').addEventListener('click', () => {
    audio.playClick();
    resumeGame();
  });
  document.getElementById('btn-pause-restart').addEventListener('click', () => {
    audio.playClick();
    startLevel(currentLevelIdx);
  });
  document.getElementById('btn-pause-levels').addEventListener('click', () => {
    audio.playClick();
    gameState = 'menu';
    hideAllModals();
    renderLevelSelect();
    showScreen('levels');
  });
  document.getElementById('btn-pause-menu').addEventListener('click', () => {
    audio.playClick();
    gameState = 'menu';
    hideAllModals();
    refreshMenuUI();
    showScreen('menu');
  });

  // Win modal buttons
  document.getElementById('btn-next-level').addEventListener('click', () => {
    audio.playClick();
    if (currentLevelIdx + 1 < LEVELS.length) {
      startLevel(currentLevelIdx + 1);
    }
  });
  document.getElementById('btn-win-replay').addEventListener('click', () => {
    audio.playClick();
    startLevel(currentLevelIdx);
  });
  document.getElementById('btn-win-menu').addEventListener('click', () => {
    audio.playClick();
    gameState = 'menu';
    hideAllModals();
    refreshMenuUI();
    showScreen('menu');
  });

  // Lose modal buttons
  document.getElementById('btn-retry').addEventListener('click', () => {
    audio.playClick();
    startLevel(currentLevelIdx);
  });
  document.getElementById('btn-lose-menu').addEventListener('click', () => {
    audio.playClick();
    gameState = 'menu';
    hideAllModals();
    refreshMenuUI();
    showScreen('menu');
  });

  // Initialize
  refreshMenuUI();
  renderLevelSelect();
  requestAnimationFrame(loop);
})();
