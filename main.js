// ============================================================
//  main.js
//
//  Entry point and game loop.
//  Wires all systems together and drives the frame cycle.
//
//  Update order each frame:
//    1. Input processing
//    2. Ship physics
//    3. World systems
//    4. Draw
//    5. HUD
//    6. Input snapshot
//    7. Advance timers
// ============================================================


// ============================================================
//  SECTION 1 — Imports
// ============================================================

import {
  W, H,
  WORLD_W, WORLD_H,
  initViewport,
  setCamera,
  clearFrame,
  drawStars,
  drawRegionBoundaries,
  drawShip,
  drawFlame,
  drawWaypoint,
  drawScanRing,
  drawFogCell,
  drawDebris,
  drawVoidPattern,
  drawOceanPattern,
  drawAtmoPattern,
} from './renderer.js';

import {
  ship,
  updateShip,
  setVessel,
  shipVisible,
  VESSELS,
} from './ship.js';

import {
  keys,
  mouse,
  initKeyboard,
  initMouse,
  getFacingAngle,
  isThrustHeld,
  isBrakeHeld,
  justPressed,
  updatePrevKeys,
} from './input.js';

import {
  REGIONS,
  WP_STATE,
  WORLD_W as WW,
  WORLD_H as WH,
  getRegionAt,
  getWaypoint,
  getScanLog,
  getScore,
  getScanCount,
  getDebris,
  getFogCells,
  getRegionCrossing,
  spawnWaypoint,
  updateWorld,
  updateFog,
} from './world.js';


// ============================================================
//  SECTION 2 — DOM References
// ============================================================

const elScore      = document.getElementById('score');
const elScanCount  = document.getElementById('scan-count');
const elRegion     = document.getElementById('region-name');
const elObjective  = document.getElementById('objective-text');
const elObjDist    = document.getElementById('objective-dist');
const elCoordX     = document.getElementById('coord-x');
const elCoordY     = document.getElementById('coord-y');
const elVesselType = document.getElementById('vessel-type');
const elScanLog    = document.getElementById('scan-log');
const elOverlay    = document.getElementById('overlay');
const elCanvas     = document.getElementById('canvas');

// Region crossing flash — injected dynamically
let elRegionFlash  = null;


// ============================================================
//  SECTION 3 — Game State
// ============================================================

let gameState   = 'start';
let frame       = 0;
let phase       = 0;

// Track last HUD values to avoid unnecessary DOM writes
let lastScore   = -1;
let lastScans   = -1;
let lastRegion  = '';
let lastVessel  = '';
let lastLogLen  = -1;


// ============================================================
//  SECTION 4 — Region Flash Element
//
//  When the ship crosses a region boundary we briefly display
//  the new region name in large text at screen centre.
//  We create one div for this and reuse it.
// ============================================================

function createRegionFlash() {
  const el = document.createElement('div');
  el.style.cssText = `
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    font-family: 'Courier New', monospace;
    font-size: 18px;
    letter-spacing: 6px;
    pointer-events: none;
    transition: opacity 0.4s;
    opacity: 0;
  `;
  document.getElementById('hud').appendChild(el);
  return el;
}


// ============================================================
//  SECTION 5 — Initialisation
// ============================================================

function init() {
  initViewport();
  initKeyboard();
  initMouse(elCanvas, W, H);

  // Create region flash element
  elRegionFlash = createRegionFlash();

  // Show start overlay
  elOverlay.classList.remove('hidden');
}


// ============================================================
//  SECTION 6 — Start Game
// ============================================================

function startGame() {
  // Ship starts at world centre
  ship.x        = WORLD_W / 2;
  ship.y        = WORLD_H / 2;
  ship.vx       = 0;
  ship.vy       = 0;
  ship.angle    = 0;
  ship.invTimer = 60;
  ship.vesselKey = 'scout';

  // Spawn first waypoint
  spawnWaypoint(ship.x, ship.y);

  gameState = 'playing';
  elOverlay.classList.add('hidden');
}


// ============================================================
//  SECTION 7 — Input Processing
//
//  Handles one-shot actions — things that should fire once
//  per keypress rather than every frame the key is held.
// ============================================================

function processInput() {
  // Start game on any key or click
  if (gameState === 'start') {
    if (keys['Space'] || keys['Enter'] || mouse.leftHeld) {
      startGame();
    }
    return;
  }

  if (gameState !== 'playing') return;

  // Vessel switching — justPressed fires only on key-down frame
  if (justPressed('Digit1')) setVessel('scout');
  if (justPressed('Digit2')) setVessel('freighter');
  if (justPressed('Digit3')) setVessel('probe');
}


// ============================================================
//  SECTION 8 — HUD Update
//
//  Updates all HTML overlay elements.
//  Only writes to the DOM when values have actually changed.
// ============================================================

function updateHUD() {
  const score    = getScore();
  const scans    = getScanCount();
  const region   = getRegionAt(ship.x, ship.y);
  const waypoint = getWaypoint();
  const vessel   = ship.vessel.name;
  const log      = getScanLog();

  // Score
  if (score !== lastScore) {
    elScore.textContent = `SCORE: ${score}`;
    lastScore = score;
  }

  // Scan count
  if (scans !== lastScans) {
    elScanCount.textContent = `SCANS: ${scans}`;
    lastScans = scans;
  }

  // Region name in top bar
  if (region.name !== lastRegion) {
    elRegion.textContent = region.name;
    // Tint region name to region colour
    const c = region.wpColor;
    elRegion.style.color = `rgba(${Math.floor(c[0]*255)},
                                  ${Math.floor(c[1]*255)},
                                  ${Math.floor(c[2]*255)}, 0.8)`;
    lastRegion = region.name;
  }

  // Vessel type
  if (vessel !== lastVessel) {
    elVesselType.textContent = `VESSEL: ${vessel}`;
    lastVessel = vessel;
  }

  // Coordinates — always update, always changing
  elCoordX.textContent = `X: ${Math.floor(ship.x).toString().padStart(4,'0')}`;
  elCoordY.textContent = `Y: ${Math.floor(ship.y).toString().padStart(4,'0')}`;

  // Objective + distance
  if (waypoint) {
    const dx   = waypoint.x - ship.x;
    const dy   = waypoint.y - ship.y;
    const dist = Math.floor(Math.sqrt(dx * dx + dy * dy));

    if (waypoint.state === WP_STATE.ACTIVE) {
      elObjective.textContent = 'LOCATE SIGNAL';
      elObjDist.textContent   = `DIST: ${dist}u`;
    } else if (waypoint.state === WP_STATE.SCANNING) {
      elObjective.textContent = 'SCANNING...';
      elObjDist.textContent   = '';
    } else {
      elObjective.textContent = 'SCAN COMPLETE';
      elObjDist.textContent   = '';
    }
  }

  // Scan log — only rebuild when entry count changes
  if (log.length !== lastLogLen) {
    const title = elScanLog.querySelector('.log-title');
    elScanLog.innerHTML = '';
    if (title) elScanLog.appendChild(title);

    log.forEach(entry => {
      const div       = document.createElement('div');
      div.className   = 'log-entry';
      div.textContent = entry;
      elScanLog.appendChild(div);
      // Fade in on next paint
      requestAnimationFrame(() => div.classList.add('visible'));
    });

    lastLogLen = log.length;
  }

  // ── Region crossing flash ──────────────────────────────────
  // If world.js has a pending notification, display it
  const crossing = getRegionCrossing();
  if (crossing && elRegionFlash) {
    const c = crossing.color;
    elRegionFlash.textContent  = `— ${crossing.name} —`;
    elRegionFlash.style.color  = `rgba(${Math.floor(c[0]*255)},
                                        ${Math.floor(c[1]*255)},
                                        ${Math.floor(c[2]*255)}, 1.0)`;
    // Fade in for first 30 frames, hold, fade out for last 30
    const t = crossing.timer;
    if      (t > 150) elRegionFlash.style.opacity = ((180 - t) / 30).toString();
    else if (t < 30)  elRegionFlash.style.opacity = (t / 30).toString();
    else              elRegionFlash.style.opacity  = '1';
  } else if (elRegionFlash) {
    elRegionFlash.style.opacity = '0';
  }
}


// ============================================================
//  SECTION 9 — Draw
//
//  Renders the complete scene each frame.
//
//  Draw order (back to front):
//    1. Background colour + region pattern
//    2. Region boundary lines
//    3. Stars
//    4. Waypoint marker
//    5. Scan ring
//    6. Fog of war
//    7. Ship + flame
//    8. Debris
//
//  The camera is set once at the top of draw() via setCamera().
//  Every subsequent drawObj call in renderer.js automatically
//  applies that camera offset — main.js doesn't need to pass
//  it explicitly to each draw function.
// ============================================================

function draw() {
  const region   = getRegionAt(ship.x, ship.y);
  const waypoint = getWaypoint();

  // ── Camera ────────────────────────────────────────────────
  // Set camera to centre on ship world position.
  // All subsequent world-space draw calls use this offset.
  setCamera(ship.x, ship.y);

  // ── Background ────────────────────────────────────────────
  // Clear colour matches current region
  clearFrame(region.bgColor);

  // ── Region patterns ───────────────────────────────────────
  // Each region has unique background geometry drawn in world
  // space — visible through the camera as the ship moves
  drawVoidPattern();
  drawOceanPattern();
  drawAtmoPattern();

  // ── Region boundaries ─────────────────────────────────────
  // Subtle horizontal lines at region edges
  drawRegionBoundaries();

  // ── Stars ─────────────────────────────────────────────────
  // World-space points — scroll past as ship moves.
  // Colour tinted to current region palette.
  drawStars(phase, region.starColor);

  // ── Waypoint ──────────────────────────────────────────────
  if (waypoint && waypoint.state === WP_STATE.ACTIVE) {
    drawWaypoint(
      waypoint.x,
      waypoint.y,
      waypoint.phase,
      waypoint.region.wpColor
    );
  }

  // ── Scan ring ─────────────────────────────────────────────
  if (waypoint && waypoint.state === WP_STATE.SCANNING) {
    drawScanRing(
      waypoint.x,
      waypoint.y,
      waypoint.scanRadius,
      waypoint.scanMaxR,
      waypoint.region.scanColor
    );
  }

  // ── Fog of war ────────────────────────────────────────────
  // Only cells visible on screen are returned by getFogCells
  // Culling happens in world.js — we just draw what we get
  const fogCells = getFogCells(ship.x, ship.y, W, H);
  fogCells.forEach(cell => {
    drawFogCell(cell.x, cell.y, cell.size, cell.alpha);
  });

  // ── Ship ──────────────────────────────────────────────────
  // Always drawn at world position ship.x, ship.y
  // Camera matrix makes this appear at screen centre
  if (true) {
    drawShip(
      ship.x,
      ship.y,
      ship.angle,
      ship.vesselKey,
      ship.vessel.color
    );

    // Flame — only when thrusting
    if (ship.thrusting) {
      const flicker = 0.7 + Math.random() * 0.6;
      drawFlame(ship.x, ship.y, ship.angle, flicker);
    }
  }

  // ── Debris ────────────────────────────────────────────────
  getDebris().forEach(d => {
    const alpha = d.life / d.maxLife;
    drawDebris(d.x, d.y, d.angle, alpha, d.color);
  });
}


// ============================================================
//  SECTION 10 — Game Loop
// ============================================================

function render() {
  // 1. One-shot input actions
  processInput();

  // 2. Ship physics
  // Pass current facing angle and button state from input.js
  // ship.js applies thrust, drag, speed cap, wrapping
  if (gameState === 'playing') {
    const angle  = getFacingAngle(W, H);
    const thrust = isThrustHeld();
    const brake  = isBrakeHeld();
    updateShip(angle, thrust, brake, WORLD_W, WORLD_H);
  }

  // 3. World systems
  // Fog reveal, waypoint state machine, debris, region crossing
  if (gameState === 'playing') {
    updateWorld(ship.x, ship.y, ship.vessel.scanRadius);
  }

  // 4. Draw — all WebGL calls happen here
  draw();

  // 5. HUD — DOM updates after draw so values are current
  if (gameState === 'playing') {
    updateHUD();
  }

  // 6. Input snapshot — must be last, justPressed depends on it
  updatePrevKeys();

  // 7. Advance timers
  frame++;
  phase += 0.016;

  requestAnimationFrame(render);
}


// ============================================================
//  SECTION 11 — Launch
// ============================================================

init();
requestAnimationFrame(render);