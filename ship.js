// ============================================================
//  ship.js
//
//  Manages the player vessel's physical state.
//
//  Control model (revised):
//    Angle   — always derived from mouse position (input.js)
//    Thrust  — left mouse held, accelerates in facing direction
//    Brake   — right mouse held, rapidly increases drag
//
//  The ship is always rendered at screen centre.
//  Its world position (ship.x, ship.y) is what changes —
//  the camera offset in renderer.js handles the visual fix.
// ============================================================


// ============================================================
//  SECTION 1 — Vessel Definitions
//
//  Each vessel has distinct handling characteristics.
//  The differences are intentionally exaggerated so switching
//  vessel genuinely changes how the game feels to play.
// ============================================================

export const VESSELS = {

  scout: {
    name:        'SCOUT',
    color:       [0.2, 0.9, 1.0, 1.0],   // cyan
    thrustAcc:   0.22,                    // acceleration per frame
    brakeDrag:   0.88,                    // drag when braking
    coastDrag:   0.990,                   // drag when coasting
    maxSpeed:    7.0,                     // pixels per frame
    scanRadius:  130,                     // fog reveal radius
    // Visual scale applied to base ship geometry
    scale:       1.0,
  },

  freighter: {
    name:        'FREIGHTER',
    color:       [1.0, 0.72, 0.2, 1.0],  // amber
    thrustAcc:   0.10,
    brakeDrag:   0.92,                    // brakes less aggressively
    coastDrag:   0.995,                   // holds momentum longer
    maxSpeed:    4.0,
    scanRadius:  90,
    scale:       1.7,
  },

  probe: {
    name:        'PROBE',
    color:       [0.75, 0.35, 1.0, 1.0], // violet
    thrustAcc:   0.32,
    brakeDrag:   0.80,                    // very responsive braking
    coastDrag:   0.978,                   // bleeds speed quickly
    maxSpeed:    10.0,
    scanRadius:  170,
    scale:       0.65,
  },
};


// ============================================================
//  SECTION 2 — Ship State
//
//  World position and velocity are in world-space pixels.
//  The renderer converts these to screen space using the
//  camera offset — ship.x/y never directly map to pixels
//  on screen.
// ============================================================

export const ship = {
  // World position — starts at world centre
  x: 1200,
  y: 1200,

  // Velocity in world pixels per frame
  // Decoupled from angle — ship can drift sideways
  vx: 0,
  vy: 0,

  // Current facing angle in radians
  // Set every frame from getFacingAngle() in input.js
  angle: 0,

  // Current thrust and brake state
  // Set from input.js each frame, read by renderer for flame
  thrusting: false,
  braking:   false,

  // Invincibility frames after taking damage
  invTimer: 0,

  // Active vessel type
  vesselKey: 'scout',

  // Getter — always reflects current vessel stats
  get vessel() { return VESSELS[this.vesselKey]; },
};


// ============================================================
//  SECTION 3 — Physics Update
//
//  Called once per frame from main.js.
//
//  The key relationship for the assignment:
//    ship.angle drives BOTH the visual rotation matrix
//    (in renderer.js) AND the thrust direction vector here.
//    They are the same value — the matrix and the physics
//    are always in sync.
// ============================================================

/**
 * Update ship physics for one frame.
 *
 * @param {number} angle     — facing angle from input.getFacingAngle()
 * @param {boolean} thrust   — from input.isThrustHeld()
 * @param {boolean} brake    — from input.isBrakeHeld()
 * @param {number} worldW    — world width for wrapping
 * @param {number} worldH    — world height for wrapping
 */
export function updateShip(angle, thrust, brake, worldW, worldH) {
  const v = ship.vessel;

  // ── Angle ─────────────────────────────────────────────────
  // Angle comes directly from mouse position — no calculation
  // needed here. We just store it so the renderer can read it.
  ship.angle    = angle;
  ship.thrusting = thrust;
  ship.braking   = brake;

  // ── Thrust ────────────────────────────────────────────────
  // Accelerate in the direction the ship is facing.
  //
  // ship.angle = 0 means pointing UP (negative Y).
  // Standard trig has 0 = pointing RIGHT.
  // Subtracting π/2 aligns our angle with trig convention:
  //   thrustAngle = ship.angle - π/2
  //   vx += cos(thrustAngle) * acc
  //   vy += sin(thrustAngle) * acc
  //
  // This is the direct link between the rotation matrix
  // (which uses ship.angle) and the physics velocity.
  // The same angle value drives both — change one, the other
  // follows automatically.
  if (thrust) {
    const thrustAngle = ship.angle - Math.PI / 2;
    ship.vx += Math.cos(thrustAngle) * v.thrustAcc;
    ship.vy += Math.sin(thrustAngle) * v.thrustAcc;
  }

  // ── Drag ──────────────────────────────────────────────────
  // Apply drag each frame to bleed off velocity.
  // Two drag values:
  //   brakeDrag  — aggressive, applied when right mouse held
  //   coastDrag  — gentle, applied when just coasting
  //
  // At coastDrag=0.990 the ship loses ~1% speed per frame.
  // At brakeDrag=0.88 it loses ~12% — noticeably snappier.
  const drag = brake ? v.brakeDrag : v.coastDrag;
  ship.vx *= drag;
  ship.vy *= drag;

  // ── Speed cap ─────────────────────────────────────────────
  // Normalise velocity vector then rescale to maxSpeed.
  // Preserves direction while clamping magnitude.
  // Without this, sustained thrust accelerates indefinitely.
  const speed = Math.sqrt(ship.vx * ship.vx + ship.vy * ship.vy);
  if (speed > v.maxSpeed) {
    ship.vx = (ship.vx / speed) * v.maxSpeed;
    ship.vy = (ship.vy / speed) * v.maxSpeed;
  }

  // ── Position ──────────────────────────────────────────────
  ship.x += ship.vx;
  ship.y += ship.vy;

  // ── World wrapping ────────────────────────────────────────
  // Wrap at world edges so the ship never leaves the world.
  // Adding worldW before modulo handles negative values:
  //   (-1 + 2400) % 2400 = 2399 ✓
  ship.x = (ship.x + worldW) % worldW;
  ship.y = (ship.y + worldH) % worldH;

  // ── Timers ────────────────────────────────────────────────
  if (ship.invTimer > 0) ship.invTimer--;
}


// ============================================================
//  SECTION 4 — Vessel Switching
//
//  Preserves position and velocity on switch.
//  Momentum carries over intentionally — switching from
//  probe to freighter mid-sprint feels dramatically heavy.
// ============================================================

export function setVessel(key) {
  if (!VESSELS[key]) {
    console.warn(`Unknown vessel type: ${key}`);
    return;
  }
  ship.vesselKey = key;
}


// ============================================================
//  SECTION 5 — Accessors
// ============================================================

/** True if ship should be visible this frame (blink logic) */
export function shipVisible() {
  return ship.invTimer === 0 || ship.invTimer % 8 < 5;
}