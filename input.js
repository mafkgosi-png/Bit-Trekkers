// ============================================================
//  input.js
//
//  Handles all player input.
//
//  Control scheme:
//    Mouse position — determines ship facing direction
//    Left hold     — accelerate (thrust)
//    Right hold    — brake (increased drag)
//    1 / 2 / 3     — switch vessel type
//
//  The ship is always at the screen centre, so mouse
//  angle is calculated relative to (W/2, H/2) not ship.x/y.
// ============================================================


// ============================================================
//  SECTION 1 — Keyboard State
// ============================================================

export const keys = {};

export function initKeyboard() {
  const PREVENT = new Set([
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space',
  ]);

  document.addEventListener('keydown', e => {
    keys[e.code] = true;
    if (PREVENT.has(e.code)) e.preventDefault();
  });

  document.addEventListener('keyup', e => {
    keys[e.code] = false;
  });
}


// ============================================================
//  SECTION 2 — Mouse State
//
//  We track:
//    position   — used to calculate ship facing angle
//    buttons    — left held = thrust, right held = brake
//
//  Mouse position is stored in SCREEN space (pixels relative
//  to canvas top-left). The ship is always drawn at screen
//  centre (W/2, H/2), so the angle from centre to mouse
//  is the ship's facing direction.
// ============================================================

export const mouse = {
  // Screen position (pixels from canvas top-left)
  screenX: 400,
  screenY: 400,

  // Button hold state
  leftHeld:  false,   // thrust
  rightHeld: false,   // brake

  // Whether cursor is over the canvas
  onCanvas: false,
};

/**
 * Convert a MouseEvent to canvas-relative screen coordinates.
 * Accounts for canvas position on the page and any CSS scaling.
 */
function toCanvasCoords(e, canvas) {
  const rect   = canvas.getBoundingClientRect();
  const scaleX = canvas.width  / rect.width;
  const scaleY = canvas.height / rect.height;
  return {
    x: (e.clientX - rect.left) * scaleX,
    y: (e.clientY - rect.top)  * scaleY,
  };
}

/**
 * Initialise all mouse listeners.
 * @param {HTMLCanvasElement} canvas
 * @param {number} W, H — canvas dimensions
 */
export function initMouse(canvas, W, H) {

  // Track cursor position
  canvas.addEventListener('mousemove', e => {
    const { x, y }  = toCanvasCoords(e, canvas);
    mouse.screenX    = x;
    mouse.screenY    = y;
  });

  // Left button — thrust
  canvas.addEventListener('mousedown', e => {
    if (e.button === 0) mouse.leftHeld  = true;
    if (e.button === 2) mouse.rightHeld = true;
  });

  canvas.addEventListener('mouseup', e => {
    if (e.button === 0) mouse.leftHeld  = false;
    if (e.button === 2) mouse.rightHeld = false;
  });

  // Stop right-click context menu appearing over canvas
  canvas.addEventListener('contextmenu', e => {
    e.preventDefault();
  });

  // Release buttons if mouse leaves canvas
  // Prevents stuck thrust if player drags cursor out
  canvas.addEventListener('mouseleave', () => {
    mouse.leftHeld  = false;
    mouse.rightHeld = false;
    mouse.onCanvas  = false;
  });

  canvas.addEventListener('mouseenter', () => {
    mouse.onCanvas = true;
  });
}


// ============================================================
//  SECTION 3 — Facing Angle
//
//  The ship always points toward the mouse cursor.
//  Since the ship is drawn at screen centre (W/2, H/2),
//  we calculate the angle from that fixed point to the
//  current mouse screen position.
//
//  atan2(dy, dx) gives the angle in standard math coords
//  (0 = right, counter-clockwise positive).
//  We add π/2 to rotate the reference so 0 = up, which
//  matches how our ship geometry is defined.
// ============================================================

/**
 * Calculate the angle the ship should face this frame.
 * @param {number} W, H — canvas dimensions
 * @returns {number} angle in radians
 */
export function getFacingAngle(W, H) {
  const dx = mouse.screenX - W / 2;
  const dy = mouse.screenY - H / 2;
  // atan2 gives angle from screen centre to mouse
  // + π/2 aligns with our ship's up-facing geometry
  return Math.atan2(dy, dx) + Math.PI / 2;
}


// ============================================================
//  SECTION 4 — One-shot Key Detection
//
//  For actions that should fire once per press (vessel switch)
//  rather than every frame the key is held.
// ============================================================

const prevKeys = {};

/**
 * Returns true only on the first frame a key is pressed.
 */
export function justPressed(code) {
  const isDown  = !!keys[code];
  const wasDown = !!prevKeys[code];
  return isDown && !wasDown;
}

/**
 * Snapshot current key state.
 * Must be called at the END of each frame in main.js.
 */
export function updatePrevKeys() {
  for (const code in keys) {
    prevKeys[code] = keys[code];
  }
}


// ============================================================
//  SECTION 5 — Thrust Indicator
//
//  Expose a clean thrust state for the renderer to use
//  when deciding whether to draw the flame effect.
// ============================================================

/**
 * Returns true if the ship should be thrusting this frame.
 * Left mouse held OR ArrowUp held (keyboard fallback).
 */
export function isThrustHeld() {
  return mouse.leftHeld || !!keys['ArrowUp'];
}

/**
 * Returns true if the ship should be braking this frame.
 * Right mouse held OR ArrowDown held (keyboard fallback).
 */
export function isBrakeHeld() {
  return mouse.rightHeld || !!keys['ArrowDown'];
}