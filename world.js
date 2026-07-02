// ============================================================
//  world.js
//
//  Manages everything in the game world outside the ship.
//
//  Changes from previous version:
//    - World is now 2400×2400 (was 800×800)
//    - Regions are horizontal thirds of the full world
//    - Fog grid scales to cover the larger world
//    - Waypoints spawn anywhere in the full world space
//    - Region detection drives background/pattern switching
// ============================================================


// ============================================================
//  SECTION 1 — World Constants
// ============================================================

export const WORLD_W = 2400;
export const WORLD_H = 2400;


// ============================================================
//  SECTION 2 — Region Definitions
//
//  Three distinct territories stacked vertically.
//  Each region occupies one third of the world height.
//
//  Visual identity comes from four things per region:
//    bgColor    — WebGL clear colour
//    wpColor    — waypoint marker colour
//    scanColor  — expanding ring colour
//    starColor  — star tint passed to drawStars()
//
//  The pattern geometry (grid lines, waves, streaks) is
//  built in renderer.js and drawn here via pattern functions.
// ============================================================

export const REGIONS = [
  {
    name:       'VOID SECTOR',
    // Top third of world
    yStart:     0,
    yEnd:       WORLD_H / 3,
    // Deep cold blue-black
    bgColor:    [0.02, 0.02, 0.07],
    wpColor:    [0.35, 0.55, 1.0,  1.0],
    scanColor:  [0.25, 0.45, 1.0,  1.0],
    starColor:  [0.6,  0.65, 1.0,  1.0],
    // Flavour text for scan log
    logPrefix:  'ANOMALY',
    logPool: [
      'GRAVITATIONAL DISTORTION MAPPED',
      'DARK MATTER CONCENTRATION: 0.34%',
      'SPECTRAL ANOMALY CATALOGUED',
      'VOID SIGNATURE RECORDED',
      'TEMPORAL ECHO DETECTED',
      'UNIDENTIFIED MASS AT BEARING 227',
      'COLD ZONE BOUNDARY LOGGED',
      'QUANTUM VARIANCE WITHIN TOLERANCE',
      'DEEP FIELD SURVEY: SECTOR 7G',
    ],
  },
  {
    name:       'DRIFT OCEAN',
    // Middle third
    yStart:     WORLD_H / 3,
    yEnd:       (WORLD_H / 3) * 2,
    // Deep teal
    bgColor:    [0.01, 0.05, 0.08],
    wpColor:    [0.15, 0.85, 0.75, 1.0],
    scanColor:  [0.05, 0.75, 0.65, 1.0],
    starColor:  [0.4,  0.8,  0.75, 1.0],
    logPrefix:  'SIGNAL',
    logPool: [
      'THERMAL VENT CLUSTER LOCATED',
      'BIOLUMINESCENT FIELD MAPPED',
      'CURRENT PATTERN DEVIATION NOTED',
      'UNKNOWN ORGANISM SIGNATURE',
      'DEEP CHANNEL SURVEYED',
      'PRESSURE ANOMALY LOGGED',
      'CHEMICAL GRADIENT RECORDED',
      'SONAR RETURN: UNCLASSIFIED',
      'SALINITY SPIKE AT DEPTH 400M',
    ],
  },
  {
    name:       'AMBER ATMOSPHERE',
    // Bottom third
    yStart:     (WORLD_H / 3) * 2,
    yEnd:       WORLD_H,
    // Warm dark amber
    bgColor:    [0.07, 0.04, 0.01],
    wpColor:    [1.0,  0.65, 0.15, 1.0],
    scanColor:  [0.95, 0.55, 0.05, 1.0],
    starColor:  [1.0,  0.75, 0.4,  1.0],
    logPrefix:  'CONTACT',
    logPool: [
      'PARTICULATE DENSITY MEASURED',
      'IONIC STORM REMNANT FOUND',
      'ATMOSPHERIC LAYER BOUNDARY HIT',
      'TRACE GAS COMPOSITION LOGGED',
      'WIND SHEAR PATTERN MAPPED',
      'MAGNETIC FLUX DEVIATION NOTED',
      'HEAT BLOOM SOURCE IDENTIFIED',
      'PRESSURE WAVE: ORIGIN UNKNOWN',
      'CLOUD FORMATION: TYPE DELTA-9',
    ],
  },
];

/**
 * Return the region that contains world point (x, y).
 * Checks yStart/yEnd bounds — falls back to first region.
 */
export function getRegionAt(x, y) {
  for (const r of REGIONS) {
    if (y >= r.yStart && y < r.yEnd) return r;
  }
  return REGIONS[0];
}

/**
 * Return true if ship has crossed into a new region.
 * Used by main.js to trigger region-change notification.
 */
export function regionChanged(oldRegion, newRegion) {
  return oldRegion !== newRegion;
}


// ============================================================
//  SECTION 3 — Waypoint System
//
//  One active waypoint at a time.
//  Lifecycle: active → scanning → complete → respawn
//
//  Waypoints can spawn in any region — the scan log entry
//  and colours are drawn from whichever region they land in.
// ============================================================

export const WP_STATE = {
  ACTIVE:   'active',
  SCANNING: 'scanning',
  COMPLETE: 'complete',
};

// Scan ring expands at this rate (world pixels per frame)
const SCAN_SPEED   = 2.5;

// Ring stops and scan completes at this radius
const SCAN_MAX_R   = 180;

// How close ship must be to trigger scan (world pixels)
const ARRIVAL_DIST = 45;

// Frames between scan complete and next waypoint spawn
const RESPAWN_DELAY = 90;

let waypoint     = null;
let respawnTimer = 0;

// ── Score & stats ────────────────────────────────────────────
let score     = 0;
let scanCount = 0;

// ── Scan log ─────────────────────────────────────────────────
const scanLog   = [];
const MAX_LOG   = 6;

// ── Debris particles ─────────────────────────────────────────
let debris = [];

// ── Region crossing notification ─────────────────────────────
// Stored here so main.js can read and display it
let regionCrossing = null;   // { name, timer } or null


// ============================================================
//  SECTION 4 — Waypoint Spawning
// ============================================================

/**
 * Pick a random position in the world, at least minDist
 * from the ship, away from world edges.
 */
function randomPos(shipX, shipY, minDist = 220) {
  const MARGIN = 80;
  let x, y, dist;
  do {
    x    = MARGIN + Math.random() * (WORLD_W - MARGIN * 2);
    y    = MARGIN + Math.random() * (WORLD_H - MARGIN * 2);
    const dx = x - shipX;
    const dy = y - shipY;
    dist = Math.sqrt(dx * dx + dy * dy);
  } while (dist < minDist);
  return { x, y };
}

/**
 * Spawn a new waypoint away from the ship.
 * @param {number} shipX, shipY
 */
export function spawnWaypoint(shipX, shipY) {
  const pos    = randomPos(shipX, shipY);
  const region = getRegionAt(pos.x, pos.y);

  waypoint = {
    x:          pos.x,
    y:          pos.y,
    state:      WP_STATE.ACTIVE,
    region,
    scanRadius: 0,
    scanMaxR:   SCAN_MAX_R,
    // Independent pulse timer so waypoints animate
    // even when the ship isn't moving
    phase:      Math.random() * Math.PI * 2,
  };
}

export function getWaypoint()    { return waypoint;    }
export function getScanLog()     { return [...scanLog]; }
export function getScore()       { return score;        }
export function getScanCount()   { return scanCount;    }
export function getDebris()      { return debris;       }
export function getRegionCrossing() { return regionCrossing; }


// ============================================================
//  SECTION 5 — Scan Log
// ============================================================

function pickLogEntry(region) {
  const pool = region.logPool;
  return pool[Math.floor(Math.random() * pool.length)];
}

function addLogEntry(region) {
  const text  = pickLogEntry(region);
  const entry = `> ${text}`;
  scanLog.unshift(entry);
  if (scanLog.length > MAX_LOG) scanLog.pop();
}


// ============================================================
//  SECTION 6 — Debris Particles
// ============================================================

function spawnDebris(x, y, color) {
  for (let i = 0; i < 12; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 0.6 + Math.random() * 2.8;
    debris.push({
      x, y,
      vx:       Math.cos(angle) * speed,
      vy:       Math.sin(angle) * speed,
      angle:    Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.09,
      life:     55 + Math.random() * 35,
      maxLife:  90,
      color,
    });
  }
}

function updateDebris() {
  debris = debris.filter(d => d.life > 0);
  debris.forEach(d => {
    d.x     += d.vx;
    d.y     += d.vy;
    d.vx    *= 0.96;
    d.vy    *= 0.96;
    d.angle += d.rotSpeed;
    d.life--;
  });
}


// ============================================================
//  SECTION 7 — Fog of War
//
//  Grid now covers the full 2400×2400 world.
//  Cell size stays 40px — grid is 60×60 = 3600 cells.
//  Only cells currently visible on screen need to be drawn
//  each frame, so we cull by camera position.
// ============================================================

const FOG_CELL_SIZE = 40;
const FOG_COLS      = Math.ceil(WORLD_W / FOG_CELL_SIZE);  // 60
const FOG_ROWS      = Math.ceil(WORLD_H / FOG_CELL_SIZE);  // 60

// Full fog grid — 1.0 hidden, 0.0 revealed
const fogGrid = Array.from(
  { length: FOG_ROWS },
  () => new Float32Array(FOG_COLS).fill(1.0)
);

/**
 * Reveal fog cells within scanRadius of the ship each frame.
 */
export function updateFog(shipX, shipY, scanRadius) {
  // Only check cells near the ship — no need to iterate all 3600
  const minCol = Math.max(0, Math.floor((shipX - scanRadius) / FOG_CELL_SIZE));
  const maxCol = Math.min(FOG_COLS - 1, Math.ceil((shipX + scanRadius) / FOG_CELL_SIZE));
  const minRow = Math.max(0, Math.floor((shipY - scanRadius) / FOG_CELL_SIZE));
  const maxRow = Math.min(FOG_ROWS - 1, Math.ceil((shipY + scanRadius) / FOG_CELL_SIZE));

  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      const cellX = col * FOG_CELL_SIZE + FOG_CELL_SIZE / 2;
      const cellY = row * FOG_CELL_SIZE + FOG_CELL_SIZE / 2;
      const dx    = cellX - shipX;
      const dy    = cellY - shipY;
      const dist  = Math.sqrt(dx * dx + dy * dy);

      if (dist < scanRadius) {
        const revealRate = 0.04 * (1.0 - dist / scanRadius);
        fogGrid[row][col] = Math.max(0, fogGrid[row][col] - revealRate);
      }
    }
  }
}

/**
 * Return only fog cells that are:
 *   1. Still have visible fog (alpha > 0.02)
 *   2. Currently visible on screen (within camera window)
 *
 * Culling unvisible cells keeps draw call count manageable.
 *
 * @param {number} camX, camY — ship world position (camera centre)
 * @param {number} screenW, screenH — canvas dimensions
 */
export function getFogCells(camX, camY, screenW, screenH) {
  const cells = [];

  // Screen bounds in world space — add one cell margin
  const margin  = FOG_CELL_SIZE;
  const left    = camX - screenW / 2 - margin;
  const right   = camX + screenW / 2 + margin;
  const top     = camY - screenH / 2 - margin;
  const bottom  = camY + screenH / 2 + margin;

  const minCol = Math.max(0, Math.floor(left   / FOG_CELL_SIZE));
  const maxCol = Math.min(FOG_COLS - 1, Math.ceil(right  / FOG_CELL_SIZE));
  const minRow = Math.max(0, Math.floor(top    / FOG_CELL_SIZE));
  const maxRow = Math.min(FOG_ROWS - 1, Math.ceil(bottom / FOG_CELL_SIZE));

  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      const alpha = fogGrid[row][col];
      if (alpha > 0.02) {
        cells.push({
          x:     col * FOG_CELL_SIZE + FOG_CELL_SIZE / 2,
          y:     row * FOG_CELL_SIZE + FOG_CELL_SIZE / 2,
          size:  FOG_CELL_SIZE,
          alpha,
        });
      }
    }
  }

  return cells;
}

/**
 * Instantly reveal a large area on scan completion.
 */
export function blastFog(x, y, radius) {
  const minCol = Math.max(0, Math.floor((x - radius) / FOG_CELL_SIZE));
  const maxCol = Math.min(FOG_COLS - 1, Math.ceil((x + radius) / FOG_CELL_SIZE));
  const minRow = Math.max(0, Math.floor((y - radius) / FOG_CELL_SIZE));
  const maxRow = Math.min(FOG_ROWS - 1, Math.ceil((y + radius) / FOG_CELL_SIZE));

  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      const cellX = col * FOG_CELL_SIZE + FOG_CELL_SIZE / 2;
      const cellY = row * FOG_CELL_SIZE + FOG_CELL_SIZE / 2;
      const dx    = cellX - x;
      const dy    = cellY - y;
      if (Math.sqrt(dx * dx + dy * dy) < radius) {
        fogGrid[row][col] = 0;
      }
    }
  }
}


// ============================================================
//  SECTION 8 — Region Crossing
//
//  When the ship crosses a region boundary we store a
//  notification that main.js displays in the HUD.
//  The notification fades after a set number of frames.
// ============================================================

let lastRegionName = null;

/**
 * Check if ship has entered a new region.
 * Sets regionCrossing if so.
 */
function checkRegionCrossing(shipX, shipY) {
  const current = getRegionAt(shipX, shipY);

  if (lastRegionName && current.name !== lastRegionName) {
    regionCrossing = {
      name:  current.name,
      color: current.wpColor,
      timer: 180,   // frames to display (3 seconds at 60fps)
    };
  }

  lastRegionName = current.name;
}

/**
 * Tick down the region crossing notification timer.
 */
function updateRegionCrossing() {
  if (!regionCrossing) return;
  regionCrossing.timer--;
  if (regionCrossing.timer <= 0) regionCrossing = null;
}


// ============================================================
//  SECTION 9 — World Update
//
//  Called once per frame from main.js.
//  Sequences all world subsystem updates.
// ============================================================

/**
 * @param {number} shipX, shipY   — current ship world position
 * @param {number} scanRadius     — from vessel definition
 */
export function updateWorld(shipX, shipY, scanRadius) {

  // ── Subsystems ────────────────────────────────────────────
  updateFog(shipX, shipY, scanRadius);
  updateDebris();
  checkRegionCrossing(shipX, shipY);
  updateRegionCrossing();

  // ── Waypoint state machine ────────────────────────────────
  if (!waypoint) return;

  waypoint.phase += 0.04;

  // ── Active: waiting for ship to arrive ───────────────────
  if (waypoint.state === WP_STATE.ACTIVE) {
    const dx   = shipX - waypoint.x;
    const dy   = shipY - waypoint.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist < ARRIVAL_DIST) {
      waypoint.state      = WP_STATE.SCANNING;
      waypoint.scanRadius = 0;
    }
  }

  // ── Scanning: ring expands outward ───────────────────────
  else if (waypoint.state === WP_STATE.SCANNING) {
    waypoint.scanRadius += SCAN_SPEED;

    if (waypoint.scanRadius >= waypoint.scanMaxR) {
      waypoint.state = WP_STATE.COMPLETE;

      // Score — higher for distant regions
      const regionIndex = REGIONS.indexOf(waypoint.region);
      score     += 100 * (regionIndex + 1);
      scanCount += 1;

      // Log entry from this region's pool
      addLogEntry(waypoint.region);

      // Reveal fog around waypoint
      blastFog(waypoint.x, waypoint.y, SCAN_MAX_R * 1.5);

      // Spawn debris burst
      spawnDebris(waypoint.x, waypoint.y, waypoint.region.wpColor);

      // Start respawn countdown
      respawnTimer = RESPAWN_DELAY;
    }
  }

  // ── Complete: countdown to next waypoint ─────────────────
  else if (waypoint.state === WP_STATE.COMPLETE) {
    respawnTimer--;
    if (respawnTimer <= 0) {
      spawnWaypoint(shipX, shipY);
    }
  }
}