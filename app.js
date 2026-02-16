const canvas = document.getElementById("stage");
const ctx = canvas.getContext("2d");
const hud = document.getElementById("hud");
const backtrackToggle = document.getElementById("backtrackToggle");
const soundToggle = document.getElementById("soundToggle");

const keyOrder = "ASDFGHJKLQWERTYUIOPZXCVBNM";
const GRID_COLS = 8;
const GRID_ROWS = 4;
const GRID_SIZE = GRID_COLS * GRID_ROWS;
const ASSET_VERSION = "20260216-1";
const SAMPLE_URLS = [
  `./assets/audio/01.wav?v=${ASSET_VERSION}`,
  `./assets/audio/02.wav?v=${ASSET_VERSION}`,
  `./assets/audio/03.wav?v=${ASSET_VERSION}`,
  `./assets/audio/04.wav?v=${ASSET_VERSION}`,
  `./assets/audio/05.wav?v=${ASSET_VERSION}`,
  `./assets/audio/06.wav?v=${ASSET_VERSION}`,
  `./assets/audio/07.wav?v=${ASSET_VERSION}`,
  `./assets/audio/08.wav?v=${ASSET_VERSION}`,
  `./assets/audio/09.wav?v=${ASSET_VERSION}`,
  `./assets/audio/10.wav?v=${ASSET_VERSION}`,
  `./assets/audio/11.wav?v=${ASSET_VERSION}`,
];
const SAMPLE_COUNT = SAMPLE_URLS.length;

function shuffleIndices(count) {
  const arr = Array.from({ length: count }, (_, i) => i);
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function createCellSampleAssignments() {
  const assigned = Array.from({ length: GRID_SIZE }, () => -1);
  const toIndex = (row, col) => row * GRID_COLS + col;

  function canPlace(row, col, sampleIndex) {
    const leftIndex = col > 0 ? assigned[toIndex(row, col - 1)] : -1;
    const upIndex = row > 0 ? assigned[toIndex(row - 1, col)] : -1;

    // Adjacent horizontal/vertical cells cannot match; this helps keep 2x2 windows solvable.
    if (leftIndex === sampleIndex || upIndex === sampleIndex) return false;

    if (row > 0 && col > 0) {
      const upLeftIndex = assigned[toIndex(row - 1, col - 1)];

      // For every 2x2 block, all four samples must be unique.
      if (upLeftIndex === sampleIndex) return false;
      if (leftIndex === upIndex) return false;
      if (leftIndex === upLeftIndex) return false;
      if (upIndex === upLeftIndex) return false;
    }
    return true;
  }

  function backtrack(cellIndex) {
    if (cellIndex >= GRID_SIZE) return true;
    const row = Math.floor(cellIndex / GRID_COLS);
    const col = cellIndex % GRID_COLS;
    const candidates = shuffleIndices(SAMPLE_COUNT);

    for (const sampleIndex of candidates) {
      if (!canPlace(row, col, sampleIndex)) continue;
      assigned[cellIndex] = sampleIndex;
      if (backtrack(cellIndex + 1)) return true;
      assigned[cellIndex] = -1;
    }
    return false;
  }

  if (!backtrack(0)) {
    throw new Error("Failed to generate non-repeating 2x2 sample assignments.");
  }
  return assigned;
}

const cellSampleAssignments = createCellSampleAssignments();
const EFFECT_TYPES = [
  "ringBurst",
  "arcScatter",
  "starfield",
  "firework",
  "rainbow",
  "blocks",
  "crossSpin",
  "circles",
  "spiral",
];
const EFFECT_DURATION_SCALE = 1.5;
const ACTIVE_EFFECT_TYPES = EFFECT_TYPES;
const cellEffectAssignments = Array.from(
  { length: GRID_SIZE },
  () => ACTIVE_EFFECT_TYPES[Math.floor(Math.random() * ACTIVE_EFFECT_TYPES.length)],
);
const cellFlashLevels = Array.from({ length: GRID_SIZE }, () => 0);
const HUD_IDLE_SHOW_DELAY_MS = 3000;
const BACKTRACK_URL = `./assets/audio/backtrack.wav?v=${ASSET_VERSION}`;
const MASTER_GAIN_ON_VALUE = 0.8;
const MAX_EFFECT_INSTANCES = 220;
const BPM = 88;
const BEAT_DURATION_SEC = 30 / BPM;
const LATE_BEAT_GRACE_SEC = 0.095;
const TRANSPORT_POLL_MS = 16;
const INTERACTION_PHASE_OFFSET_SEC = -0.0033;

let audioCtx;
let masterGain;
let interactionGain;
let backtrackGain;
let analyser;
let waveformData;
let backtrackBuffer;
let backtrackSource;
let backtrackLoadPromise;
let sampleBuffers = [];
let sampleLoadPromise;
let clock = 0;
let isAudioUnlocked = false;
let isBacktrackOn = true;
let isMuted = false;
let hudIdleShowTimer;
let transportIntervalId;
let nextBeatTimeSec = 0;
let pendingInteraction = null;
let beatAnchorTimeSec = 0;
let backtrackStartTimeSec = 0;
let backtrackLoopDurationSec = 0;
let backtrackLoopIndex = -1;
const effectInstances = [];

const pointerState = {
  isDown: false,
  lastCellIndex: -1,
};

function resizeCanvas() {
  const ratio = window.devicePixelRatio || 1;
  const { clientWidth, clientHeight } = canvas;
  canvas.width = Math.max(1, Math.floor(clientWidth * ratio));
  canvas.height = Math.max(1, Math.floor(clientHeight * ratio));
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function createAudioGraph() {
  audioCtx = new AudioContext();
  masterGain = audioCtx.createGain();
  masterGain.gain.value = MASTER_GAIN_ON_VALUE;

  interactionGain = audioCtx.createGain();
  interactionGain.gain.value = 0.455;

  backtrackGain = audioCtx.createGain();
  backtrackGain.gain.value = 1.4175;

  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0.82;
  waveformData = new Uint8Array(analyser.fftSize);

  interactionGain.connect(masterGain);
  backtrackGain.connect(masterGain);
  masterGain.connect(analyser);
  analyser.connect(audioCtx.destination);
  applyMuteState();
}

function triggerTone(seed, x, y, strength = 0.6) {
  if (!audioCtx) return;

  const sampleIndex = cellSampleAssignments[seed % GRID_SIZE];
  const sampleBuffer = sampleBuffers[sampleIndex];
  if (!sampleBuffer) return;
  const now = audioCtx.currentTime;
  const source = audioCtx.createBufferSource();
  source.buffer = sampleBuffer;
  source.connect(interactionGain);
  source.onended = () => {
    source.disconnect();
  };
  source.start(now);
  source.stop(now + sampleBuffer.duration);
}

async function loadSampleBuffers() {
  if (!audioCtx) return [];
  if (sampleBuffers.length === SAMPLE_URLS.length) return sampleBuffers;
  if (!sampleLoadPromise) {
    sampleLoadPromise = Promise.all(
      SAMPLE_URLS.map(async (url) => {
        try {
          const res = await fetch(url);
          if (!res.ok) {
            throw new Error(`Sample file load failed: ${url} (${res.status})`);
          }
          const arr = await res.arrayBuffer();
          return await audioCtx.decodeAudioData(arr);
        } catch (err) {
          console.error(err);
          return null;
        }
      }),
    ).then((buffers) => {
      sampleBuffers = buffers;
      return sampleBuffers;
    });
  }
  return sampleLoadPromise;
}

function getRelativePoint(event) {
  const rect = canvas.getBoundingClientRect();
  const x = (event.clientX - rect.left) / rect.width;
  const y = (event.clientY - rect.top) / rect.height;
  return {
    x: Math.max(0, Math.min(1, x)),
    y: Math.max(0, Math.min(1, y)),
  };
}

function pointerTrigger(event) {
  const { x, y } = getRelativePoint(event);
  const col = Math.min(GRID_COLS - 1, Math.floor(x * GRID_COLS));
  const row = Math.min(GRID_ROWS - 1, Math.floor(y * GRID_ROWS));
  const cellIndex = row * GRID_COLS + col;
  if (pointerState.lastCellIndex === cellIndex) return;
  pointerState.lastCellIndex = cellIndex;

  const centerX = (col + 0.5) / GRID_COLS;
  const centerY = (row + 0.5) / GRID_ROWS;
  queueInteraction(cellIndex % GRID_SIZE, centerX, centerY, 0.65);
}

function keyTrigger(event) {
  if (!audioCtx) return;
  const key = event.key.toUpperCase();
  const index = keyOrder.indexOf(key);
  if (index === -1) return;

  const row = Math.floor(index / 9);
  const col = index % 9;
  const x = (col + 1) / 10;
  const y = (row + 1) / 5;
  queueInteraction(index % GRID_SIZE, x, y, 0.75);
}

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function scaledDuration(min, max) {
  return rand(min, max) * EFFECT_DURATION_SCALE;
}

function createCellEffect(effectType, originX, originY) {
  switch (effectType) {
    case "ringBurst":
      return {
        type: effectType,
        age: 0,
        duration: scaledDuration(0.65, 0.95),
        rings: Array.from({ length: 5 }, () => ({
          x: rand(0.08, 0.92),
          y: rand(0.08, 0.92),
          from: rand(8, 32),
          to: rand(120, 310),
          hue: rand(170, 320),
        })),
      };
    case "arcScatter":
      return {
        type: effectType,
        age: 0,
        duration: scaledDuration(0.55, 0.85),
        arcs: Array.from({ length: 12 }, () => ({
          x: rand(0.04, 0.96),
          y: rand(0.08, 0.92),
          radius: rand(24, 130),
          start: rand(0, Math.PI * 2),
          sweep: rand(Math.PI * 0.2, Math.PI * 0.9),
          hue: rand(180, 340),
          width: rand(1.2, 4.2),
        })),
      };
    case "starfield":
      return {
        type: effectType,
        age: 0,
        duration: scaledDuration(0.85, 1.3),
        stars: Array.from({ length: 28 }, () => ({
          x: rand(0.05, 0.95),
          y: rand(0.08, 0.92),
          size: rand(1, 4.2),
          twinkle: rand(0.6, 2.6),
          driftX: rand(-0.04, 0.04),
          driftY: rand(-0.04, 0.04),
          hue: rand(180, 330),
        })),
      };
    case "firework":
      return {
        type: effectType,
        age: 0,
        duration: scaledDuration(0.9, 1.25),
        x: rand(0.15, 0.85),
        y: rand(0.18, 0.76),
        hue: rand(180, 320),
        particles: Array.from({ length: 34 }, () => ({
          angle: rand(0, Math.PI * 2),
          speed: rand(0.3, 1.15),
          size: rand(1, 3.8),
        })),
      };
    case "rainbow":
      return {
        type: effectType,
        age: 0,
        duration: scaledDuration(0.95, 1.4),
        x: rand(0.2, 0.8),
        y: rand(0.18, 0.74),
        radius: rand(120, 290),
      };
    case "blocks":
      return {
        type: effectType,
        age: 0,
        duration: scaledDuration(0.65, 1.05),
        blocks: Array.from({ length: 22 }, () => ({
          x: rand(0.02, 0.98),
          y: rand(0.02, 0.98),
          size: rand(8, 34),
          vx: rand(-0.15, 0.15),
          vy: rand(-0.2, 0.2),
          rot: rand(-Math.PI, Math.PI),
          rotSpeed: rand(-2.6, 2.6),
          hue: rand(175, 335),
        })),
      };
    case "crossSpin":
      return {
        type: effectType,
        age: 0,
        duration: scaledDuration(0.75, 1.2),
        crosses: Array.from({ length: 14 }, () => ({
          x: rand(0.08, 0.92),
          y: rand(0.08, 0.92),
          size: rand(10, 34),
          rot: rand(-Math.PI, Math.PI),
          spin: rand(-3, 3),
          hue: rand(180, 330),
        })),
      };
    case "circles":
      return {
        type: effectType,
        age: 0,
        duration: scaledDuration(0.75, 1.15),
        circles: Array.from({ length: 18 }, () => ({
          x: rand(0.08, 0.92),
          y: rand(0.08, 0.92),
          from: rand(4, 14),
          to: rand(34, 140),
          hue: rand(175, 335),
          fill: Math.random() > 0.55,
        })),
      };
    case "spiral":
      return {
        type: effectType,
        age: 0,
        duration: scaledDuration(0.85, 1.3),
        x: originX,
        y: originY,
        hue: rand(180, 320),
        turns: rand(2.6, 5.6),
        growth: rand(10, 30),
      };
    default:
      return null;
  }
}

function renderCellEffects(w, h, dt) {
  for (let i = effectInstances.length - 1; i >= 0; i -= 1) {
    const effect = effectInstances[i];
    effect.age += dt;
    const t = effect.age / effect.duration;
    if (t >= 1) {
      effectInstances.splice(i, 1);
      continue;
    }
    const fade = 1 - t;

    ctx.save();
    ctx.globalCompositeOperation = "screen";

    if (effect.type === "ringBurst") {
      for (const ring of effect.rings) {
        ctx.lineWidth = 1.5 + fade * 2.2;
        ctx.strokeStyle = `hsla(${ring.hue}, 95%, 76%, ${0.65 * fade})`;
        ctx.beginPath();
        ctx.arc(ring.x * w, ring.y * h, ring.from + t * (ring.to - ring.from), 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (effect.type === "arcScatter") {
      for (const arc of effect.arcs) {
        ctx.lineWidth = arc.width;
        ctx.strokeStyle = `hsla(${arc.hue}, 94%, 74%, ${0.62 * fade})`;
        ctx.beginPath();
        ctx.arc(
          arc.x * w,
          arc.y * h,
          arc.radius * (0.6 + t * 0.7),
          arc.start + t * 0.7,
          arc.start + arc.sweep + t * 1.5,
        );
        ctx.stroke();
      }
    } else if (effect.type === "starfield") {
      for (const star of effect.stars) {
        const pulse = 0.55 + 0.45 * Math.sin((t * 8 + star.twinkle) * Math.PI);
        const sx = (star.x + star.driftX * t) * w;
        const sy = (star.y + star.driftY * t) * h;
        const size = star.size * (0.9 + pulse * 0.8);
        ctx.strokeStyle = `hsla(${star.hue}, 95%, 79%, ${0.75 * fade})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sx - size, sy);
        ctx.lineTo(sx + size, sy);
        ctx.moveTo(sx, sy - size);
        ctx.lineTo(sx, sy + size);
        ctx.stroke();
      }
    } else if (effect.type === "firework") {
      const px = effect.x * w;
      const py = effect.y * h;
      for (const p of effect.particles) {
        const dist = p.speed * t * 260;
        const sx = px + Math.cos(p.angle) * dist;
        const sy = py + Math.sin(p.angle) * dist;
        const size = p.size * fade;
        ctx.fillStyle = `hsla(${effect.hue + p.angle * 28}, 98%, 77%, ${0.8 * fade})`;
        ctx.fillRect(sx - size * 0.5, sy - size * 0.5, size, size);
      }
    } else if (effect.type === "rainbow") {
      const cx = effect.x * w;
      const cy = effect.y * h;
      const bandColors = [0, 35, 65, 120, 190, 235, 285];
      for (let b = 0; b < bandColors.length; b += 1) {
        ctx.lineWidth = 4 + b * 1.8;
        ctx.strokeStyle = `hsla(${bandColors[b]}, 92%, 70%, ${0.45 * fade})`;
        ctx.beginPath();
        ctx.arc(cx, cy, effect.radius * (0.24 + b * 0.1 + t * 0.25), Math.PI * 0.92, Math.PI * 2.08);
        ctx.stroke();
      }
    } else if (effect.type === "blocks") {
      for (const b of effect.blocks) {
        const bx = (b.x + b.vx * t) * w;
        const by = (b.y + b.vy * t) * h;
        const rot = b.rot + b.rotSpeed * t;
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(rot);
        ctx.fillStyle = `hsla(${b.hue}, 92%, 72%, ${0.62 * fade})`;
        ctx.fillRect(-b.size / 2, -b.size / 2, b.size, b.size);
        ctx.restore();
      }
    } else if (effect.type === "crossSpin") {
      for (const c of effect.crosses) {
        const cx = c.x * w;
        const cy = c.y * h;
        const rot = c.rot + c.spin * t;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rot);
        ctx.strokeStyle = `hsla(${c.hue}, 95%, 77%, ${0.7 * fade})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-c.size, 0);
        ctx.lineTo(c.size, 0);
        ctx.moveTo(0, -c.size);
        ctx.lineTo(0, c.size);
        ctx.stroke();
        ctx.restore();
      }
    } else if (effect.type === "circles") {
      for (const c of effect.circles) {
        const radius = c.from + t * (c.to - c.from);
        if (c.fill) {
          ctx.fillStyle = `hsla(${c.hue}, 88%, 72%, ${0.28 * fade})`;
          ctx.beginPath();
          ctx.arc(c.x * w, c.y * h, radius, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = `hsla(${c.hue}, 92%, 76%, ${0.62 * fade})`;
          ctx.beginPath();
          ctx.arc(c.x * w, c.y * h, radius, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    } else if (effect.type === "spiral") {
      const cx = effect.x * w;
      const cy = effect.y * h;
      ctx.lineWidth = 1.7;
      ctx.strokeStyle = `hsla(${effect.hue}, 96%, 76%, ${0.76 * fade})`;
      ctx.beginPath();
      const maxTheta = effect.turns * Math.PI * 2 * t;
      const step = Math.max(0.18, maxTheta / 120);
      for (let theta = 0; theta <= maxTheta; theta += step) {
        const radius = effect.growth * theta * (0.14 + t * 0.2);
        const x = cx + Math.cos(theta + t * 4) * radius;
        const y = cy + Math.sin(theta + t * 4) * radius;
        if (theta === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    ctx.restore();
  }
}

function drawScene() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;

  clock += 0.016;
  const hueDrift = (Math.sin(clock * 0.4) + 1) * 18;

  const gradient = ctx.createLinearGradient(0, 0, w, h);
  gradient.addColorStop(0, `hsla(${194 + hueDrift}, 58%, 10%, 0.8)`);
  gradient.addColorStop(1, `hsla(${213 + hueDrift}, 60%, 14%, 0.88)`);

  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, h);

  const centerY = h * 0.5;
  const waveformStartX = w * 0.14;
  const waveformEndX = w * 0.86;
  const waveformWidth = waveformEndX - waveformStartX;

  ctx.save();
  ctx.globalCompositeOperation = "screen";

  // Baseline keeps center readable even before audio is unlocked.
  ctx.strokeStyle = "rgba(220, 244, 255, 0.14)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(waveformStartX, centerY);
  ctx.lineTo(waveformEndX, centerY);
  ctx.stroke();

  if (analyser && waveformData) {
    analyser.getByteTimeDomainData(waveformData);
    const amplitude = Math.min(h * 0.16, 105);

    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(165, 238, 255, 0.28)";
    ctx.beginPath();
    for (let i = 0; i < waveformData.length; i += 1) {
      const t = i / (waveformData.length - 1);
      const x = waveformStartX + t * waveformWidth;
      const norm = (waveformData[i] - 128) / 128;
      const y = centerY + norm * amplitude;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.lineWidth = 1.4;
    ctx.strokeStyle = "rgba(233, 253, 255, 0.9)";
    ctx.beginPath();
    for (let i = 0; i < waveformData.length; i += 1) {
      const t = i / (waveformData.length - 1);
      const x = waveformStartX + t * waveformWidth;
      const norm = (waveformData[i] - 128) / 128;
      const y = centerY + norm * amplitude;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  ctx.restore();

  renderCellEffects(w, h, 0.016);

  const cellWidth = w / GRID_COLS;
  const cellHeight = h / GRID_ROWS;
  for (let row = 0; row < GRID_ROWS; row += 1) {
    for (let col = 0; col < GRID_COLS; col += 1) {
      const cellIndex = row * GRID_COLS + col;
      const flash = cellFlashLevels[cellIndex];
      if (flash <= 0) continue;

      const x = col * cellWidth;
      const y = row * cellHeight;
      const whiteAlpha = Math.min(0.7, flash * 0.7);
      ctx.fillStyle = `rgba(255, 255, 255, ${whiteAlpha})`;
      ctx.fillRect(x, y, cellWidth, cellHeight);

      cellFlashLevels[cellIndex] = Math.max(0, flash - 0.045);
    }
  }

  requestAnimationFrame(drawScene);
}

async function loadBacktrackBuffer() {
  if (!audioCtx) return null;
  if (backtrackBuffer) return backtrackBuffer;
  if (!backtrackLoadPromise) {
    backtrackLoadPromise = fetch(BACKTRACK_URL)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`Backtrack file load failed: ${res.status}`);
        }
        return res.arrayBuffer();
      })
      .then((arr) => audioCtx.decodeAudioData(arr))
      .then((buffer) => {
        backtrackBuffer = buffer;
        return buffer;
      })
      .catch((err) => {
        console.error(err);
        return null;
      });
  }
  return backtrackLoadPromise;
}

async function startBacktrack() {
  if (!audioCtx || backtrackSource || !isBacktrackOn) return;
  const buffer = await loadBacktrackBuffer();
  if (!buffer || !isBacktrackOn || backtrackSource) return;

  const source = audioCtx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.connect(backtrackGain);
  const startTime = audioCtx.currentTime + 0.03;
  source.start(startTime);
  source.onended = () => {
    source.disconnect();
    if (backtrackSource === source) {
      backtrackSource = null;
    }
  };
  backtrackSource = source;
  backtrackStartTimeSec = startTime;
  backtrackLoopDurationSec = buffer.duration;
  backtrackLoopIndex = 0;
  syncTransportToAnchor(startTime + INTERACTION_PHASE_OFFSET_SEC);
}

function stopBacktrack() {
  if (!backtrackSource) return;
  backtrackSource.stop();
  backtrackSource.disconnect();
  backtrackSource = null;
  backtrackStartTimeSec = 0;
  backtrackLoopDurationSec = 0;
  backtrackLoopIndex = -1;
}

function queueInteraction(seed, x, y, strength) {
  const clampedSeed = seed % GRID_SIZE;
  cellFlashLevels[clampedSeed] = 1;
  const effectType = cellEffectAssignments[clampedSeed];
  const effect = createCellEffect(effectType, x, y);
  if (effect) {
    if (effectInstances.length >= MAX_EFFECT_INSTANCES) {
      effectInstances.shift();
    }
    effectInstances.push(effect);
  }

  // If input lands just after a beat, play immediately instead of waiting a full beat.
  if (audioCtx && nextBeatTimeSec > 0) {
    const now = audioCtx.currentTime;
    const lastBeatTimeSec = nextBeatTimeSec - BEAT_DURATION_SEC;
    const lateDeltaSec = now - lastBeatTimeSec;
    if (lateDeltaSec >= 0 && lateDeltaSec <= LATE_BEAT_GRACE_SEC) {
      pendingInteraction = null;
      triggerTone(clampedSeed, x, y, strength);
      return;
    }
  }

  pendingInteraction = { seed: clampedSeed, x, y, strength };
}

function syncTransportToAnchor(anchorTimeSec) {
  beatAnchorTimeSec = anchorTimeSec;
  const now = audioCtx.currentTime;
  const beatsPassed = Math.max(0, Math.ceil((now - beatAnchorTimeSec) / BEAT_DURATION_SEC));
  nextBeatTimeSec = beatAnchorTimeSec + beatsPassed * BEAT_DURATION_SEC;
}

function flushInteractionOnBeat(nowSec) {
  while (nowSec >= nextBeatTimeSec) {
    if (pendingInteraction) {
      const hit = pendingInteraction;
      pendingInteraction = null;
      triggerTone(hit.seed, hit.x, hit.y, hit.strength);
    }
    nextBeatTimeSec += BEAT_DURATION_SEC;
  }
}

function resyncOnBacktrackLoop(nowSec) {
  if (!backtrackSource || backtrackLoopDurationSec <= 0) return;
  if (nowSec < backtrackStartTimeSec) return;

  const elapsed = nowSec - backtrackStartTimeSec;
  const currentLoopIndex = Math.floor(elapsed / backtrackLoopDurationSec);
  if (currentLoopIndex <= backtrackLoopIndex) return;

  backtrackLoopIndex = currentLoopIndex;
  const loopStartTime = backtrackStartTimeSec + currentLoopIndex * backtrackLoopDurationSec;
  syncTransportToAnchor(loopStartTime + INTERACTION_PHASE_OFFSET_SEC);
}

function startInteractionTransport() {
  if (!audioCtx || transportIntervalId) return;
  syncTransportToAnchor(audioCtx.currentTime + 0.05);
  transportIntervalId = window.setInterval(() => {
    const now = audioCtx.currentTime;
    resyncOnBacktrackLoop(now);
    flushInteractionOnBeat(now);
  }, TRANSPORT_POLL_MS);
}

async function unlockAudio() {
  if (isAudioUnlocked) return;

  if (!audioCtx) {
    createAudioGraph();
    startInteractionTransport();
    await Promise.all([startBacktrack(), loadSampleBuffers()]);
  }

  if (audioCtx.state !== "running") {
    await audioCtx.resume();
  }
  isAudioUnlocked = true;
}

function showHud() {
  hud.classList.remove("is-hidden");
  document.body.classList.remove("hud-hidden");
}

function hideHud() {
  hud.classList.add("is-hidden");
  document.body.classList.add("hud-hidden");
}

function scheduleHudShowOnIdle() {
  clearTimeout(hudIdleShowTimer);
  hudIdleShowTimer = setTimeout(() => {
    showHud();
  }, HUD_IDLE_SHOW_DELAY_MS);
}

function pauseHudShowTimer() {
  clearTimeout(hudIdleShowTimer);
}

function registerActivityAndHideHud() {
  hideHud();
  scheduleHudShowOnIdle();
}

function applyMuteState() {
  if (!masterGain) return;
  masterGain.gain.value = isMuted ? 0 : MASTER_GAIN_ON_VALUE;
}

function updateSoundToggleUi() {
  if (!soundToggle) return;
  soundToggle.classList.toggle("is-muted", isMuted);
  soundToggle.textContent = isMuted ? "×" : "♪";
  soundToggle.setAttribute("aria-pressed", isMuted ? "true" : "false");
  soundToggle.setAttribute("title", isMuted ? "Unmute" : "Mute");
}

function setBacktrackEnabled(enabled) {
  isBacktrackOn = enabled;
  if (!audioCtx) return;
  if (enabled) {
    void startBacktrack();
    return;
  }
  stopBacktrack();
}

function stopInteractionTransport() {
  if (!transportIntervalId) return;
  window.clearInterval(transportIntervalId);
  transportIntervalId = undefined;
}

async function syncAudioPowerState() {
  if (!audioCtx) return;
  if (isMuted) {
    if (audioCtx.state === "running") {
      await audioCtx.suspend();
    }
    return;
  }
  if (audioCtx.state !== "running") {
    await audioCtx.resume();
  }
  startInteractionTransport();
  if (isBacktrackOn && !backtrackSource) {
    await startBacktrack();
  }
}

window.addEventListener("keydown", (event) => {
  registerActivityAndHideHud();
  void unlockAudio();
  keyTrigger(event);
});

window.addEventListener("pointerdown", (event) => {
  if (hud.contains(event.target)) return;
  hideHud();
  pauseHudShowTimer();
});

canvas.addEventListener("pointerdown", (event) => {
  void unlockAudio();
  pointerState.isDown = true;
  pointerState.lastCellIndex = -1;
  pointerTrigger(event);
});

canvas.addEventListener("pointermove", (event) => {
  if (!pointerState.isDown) return;
  pointerTrigger(event);
});

window.addEventListener("pointerup", () => {
  pointerState.isDown = false;
  pointerState.lastCellIndex = -1;
  scheduleHudShowOnIdle();
});

backtrackToggle.addEventListener("change", () => {
  setBacktrackEnabled(backtrackToggle.checked);
});

if (soundToggle) {
  soundToggle.addEventListener("click", () => {
    isMuted = !isMuted;
    updateSoundToggleUi();
    applyMuteState();
    if (!isAudioUnlocked) {
      void unlockAudio().then(() => {
        applyMuteState();
        void syncAudioPowerState();
      });
      return;
    }
    void syncAudioPowerState();
  });
}

document.addEventListener("visibilitychange", () => {
  if (!audioCtx) return;
  if (document.hidden) {
    stopInteractionTransport();
    if (audioCtx.state === "running") {
      void audioCtx.suspend();
    }
    return;
  }
  void syncAudioPowerState();
});

window.addEventListener("resize", resizeCanvas);
resizeCanvas();
updateSoundToggleUi();
showHud();
requestAnimationFrame(drawScene);
