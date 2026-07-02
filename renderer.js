// ============================================================
//  renderer.js
//
//  The only file that talks to WebGL directly.
//
//
//  Every object's final transform is now:
//    Projection × Camera × Model × Position
//
//  Where:
//    Projection — pixels → clip space (-1..+1)
//    Camera     — world → screen (centres on ship)
//    Model      — local → world (this object's TRS)
//    Position   — vertex in local space
// ============================================================


// ============================================================
//  SECTION 1 — Context & Constants
// ============================================================

const canvas = document.getElementById('canvas');
const gl = canvas.getContext('webgl');
if (!gl) throw new Error('WebGL not supported');

// Screen dimensions — the canvas window into the world
export const W = canvas.width;
export const H = canvas.height;

// World dimensions — larger than the screen
// The camera scrolls through this space
export const WORLD_W = 2400;
export const WORLD_H = 2400;


// ============================================================
//  SECTION 2 — Shader Sources
// ============================================================

// ------------------------------------------------------------
//  Main Vertex Shader
//
//  Now takes three matrices instead of two:
//    uProjection — screen mapping (never changes)
//    uCamera     — world offset (changes every frame)
//    uModelMat   — object transform (changes per object)
//
//  Multiplication order (right to left = applied first last):
//    1. uModelMat   — place vertex in world space
//    2. uCamera     — offset world relative to ship
//    3. uProjection — convert to clip space
// ------------------------------------------------------------
const MAIN_VS = `
  attribute vec2 aPosition;

  uniform mat4 uProjection;
  uniform mat4 uCamera;
  uniform mat4 uModelMat;

  void main() {
    gl_Position = uProjection
                * uCamera
                * uModelMat
                * vec4(aPosition, 0.0, 1.0);
  }
`;

// ------------------------------------------------------------
//  Main Fragment Shader
//
//  Flat colour with separate alpha multiplier.
//  uAlpha lets us fade objects without touching uColor.
// ------------------------------------------------------------
const MAIN_FS = `
  precision mediump float;

  uniform vec4  uColor;
  uniform float uAlpha;

  void main() {
    gl_FragColor = vec4(uColor.rgb, uColor.a * uAlpha);
  }
`;

// ------------------------------------------------------------
//  Background Vertex Shader
//
//  Used for region background geometry.
//  Only needs projection — background is always full screen,
//  it does not live in world space and is not affected by
//  the camera. It is drawn in screen space directly.
// ------------------------------------------------------------
const BG_VS = `
  attribute vec2 aPosition;
  uniform mat4 uProjection;
  uniform mat4 uModelMat;

  void main() {
    gl_Position = uProjection * uModelMat * vec4(aPosition, 0.0, 1.0);
  }
`;

const BG_FS = `
  precision mediump float;
  uniform vec4  uColor;
  uniform float uAlpha;

  void main() {
    gl_FragColor = vec4(uColor.rgb, uColor.a * uAlpha);
  }
`;

// ------------------------------------------------------------
//  Star Vertex Shader
//
//  Stars live in world space — they scroll with the camera
//  to give a sense of movement through space.
//  gl_PointSize controls dot radius (gl.POINTS mode).
// ------------------------------------------------------------
const STAR_VS = `
  attribute vec2  aPosition;
  uniform   mat4  uProjection;
  uniform   mat4  uCamera;
  uniform   float uPointSize;

  void main() {
    gl_Position  = uProjection * uCamera * vec4(aPosition, 0.0, 1.0);
    gl_PointSize = uPointSize;
  }
`;

const STAR_FS = `
  precision mediump float;
  uniform vec4  uColor;
  uniform float uAlpha;

  void main() {
    gl_FragColor = vec4(uColor.rgb, uColor.a * uAlpha);
  }
`;


// ============================================================
//  SECTION 3 — Shader Compilation
// ============================================================

function createShader(type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const err = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile error:\n${err}`);
  }
  return shader;
}

function createProgram(vsSource, fsSource) {
  const vs = createShader(gl.VERTEX_SHADER, vsSource);
  const fs = createShader(gl.FRAGMENT_SHADER, fsSource);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const err = gl.getProgramInfoLog(prog);
    throw new Error(`Program link error:\n${err}`);
  }
  return prog;
}

const mainProg = createProgram(MAIN_VS, MAIN_FS);
const bgProg = createProgram(BG_VS, BG_FS);
const starProg = createProgram(STAR_VS, STAR_FS);


// ============================================================
//  SECTION 4 — Matrix Mathematics
//
//  All Float32Array[16], column-major.
//  Same functions as before — camera matrix is new.
// ============================================================

function identity() {
  return new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
  ]);
}

function translate(tx, ty) {
  return new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    tx, ty, 0, 1,
  ]);
}

function rotz(angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return new Float32Array([
    c, s, 0, 0,
    -s, c, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
  ]);
}

function scaleM(sx, sy) {
  return new Float32Array([
    sx, 0, 0, 0,
    0, sy, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
  ]);
}

function mulMat4(a, b) {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += a[k * 4 + row] * b[col * 4 + k];
      }
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

function ortho(left, right, bottom, top) {
  return new Float32Array([
    2 / (right - left), 0, 0, 0,
    0, 2 / (top - bottom), 0, 0,
    0, 0, -1, 0,
    -(right + left) / (right - left), -(top + bottom) / (top - bottom), 0, 1
  ]);
}
// ── Camera matrix ────────────────────────────────────────────
// Translates the world so ship.x/y maps to screen centre.
// All world-space objects are offset by this before projection.
//
// Formula:
//   offsetX = W/2 - shipX
//   offsetY = H/2 - shipY
//
// When shipX = W/2, offsetX = 0 — no shift.
// When shipX = 0,   offsetX = W/2 — world shifts right by half screen.
// This always keeps the ship visually centred.
export function cameraMatrix(shipX, shipY) {
  // W/2 and H/2 put the ship (shipX, shipY) in the center of the 800x800 screen
  return translate(400 - shipX, 400 - shipY);
}

// Projection built once — never changes
const projection = ortho(0, 800, 800, 0);

// ============================================================
//  SECTION 5 — Buffer Management
// ============================================================

function makeBuffer(data) {
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
  buf.count = data.length / 2;
  return buf;
}

function bindBuf(prog, buf) {
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  const loc = gl.getAttribLocation(prog, 'aPosition');
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(loc);
}


// ============================================================
//  SECTION 6 — Geometry
//
//  Distinct shapes per vessel type.
//  All defined in local space centred at origin.
//  Scale is applied via the model matrix, not the vertices.
// ============================================================

// ── Scout — sleek arrowhead ──────────────────────────────────
// Narrow and pointed — reads as fast and agile
const scoutBuf = makeBuffer([
  0, -20, -10, 8, -4, 4,   // left wing
  0, -20, 4, 4, 10, 8,   // right wing
  -4, 4, 4, 4, 0, 14,   // tail block
]);

// ── Freighter — wide boxy hull ───────────────────────────────
// Rectangular body with small side pods — reads as heavy cargo
const freighterBuf = makeBuffer([
  // Main hull — wide rectangle
  -10, -16, 10, -16, 10, 10,
  -10, -16, 10, 10, -10, 10,
  // Nose cone
  0, -22, -6, -16, 6, -16,
  // Left pod
  -16, -8, -10, -8, -10, 6,
  -16, -8, -10, 6, -16, 6,
  // Right pod
  10, -8, 16, -8, 16, 6,
  10, -8, 16, 6, 10, 6,
  // Rear exhaust block
  -8, 10, 8, 10, 8, 18,
  -8, 10, 8, 18, -8, 18,
]);

// ── Probe — small asymmetric dish ────────────────────────────
// Circular body with offset antenna — reads as scientific
const probeBuf = (() => {
  const verts = [];
  const sides = 8;
  const r = 10;

  // Octagonal body
  for (let i = 0; i < sides; i++) {
    const a1 = (i / sides) * Math.PI * 2 - Math.PI / 2;
    const a2 = ((i + 1) / sides) * Math.PI * 2 - Math.PI / 2;
    verts.push(
      0, 0,
      Math.cos(a1) * r, Math.sin(a1) * r,
      Math.cos(a2) * r, Math.sin(a2) * r,
    );
  }

  // Antenna — thin rectangle offset to one side
  verts.push(
    2, -10, 4, -10, 4, -22,
    2, -10, 4, -22, 2, -22,
  );

  // Dish — wide flat triangle at front
  verts.push(
    -8, -8, 8, -8, 0, -14,
  );

  return verts;
})();
const probeBuf_ = makeBuffer(probeBuf);

// ── Thruster flame ───────────────────────────────────────────
const flameBuf = makeBuffer([
  0, 12, -6, 26, 6, 26,
]);

// ── Waypoint marker — diamond ────────────────────────────────
const waypointBuf = makeBuffer([
  0, -14, -9, 0, 9, 0,
  0, 14, -9, 0, 9, 0,
]);

// ── Scan ring — circle outline ───────────────────────────────
const RING_SEGS = 56;
const RING_INNER = 0.84;
const ringVerts = [];
for (let i = 0; i < RING_SEGS; i++) {
  const a1 = (i / RING_SEGS) * Math.PI * 2;
  const a2 = ((i + 1) / RING_SEGS) * Math.PI * 2;
  const c1 = Math.cos(a1), s1 = Math.sin(a1);
  const c2 = Math.cos(a2), s2 = Math.sin(a2);
  ringVerts.push(
    c1, s1,
    c2, s2,
    c1 * RING_INNER, s1 * RING_INNER,
    c2 * RING_INNER, s2 * RING_INNER,
    c1 * RING_INNER, s1 * RING_INNER,
    c2, s2,
  );
}
const ringBuf = makeBuffer(ringVerts);

// ── Fog cell — unit square ───────────────────────────────────
const fogCellBuf = makeBuffer([
  -0.5, -0.5, 0.5, -0.5, 0.5, 0.5,
  -0.5, -0.5, 0.5, 0.5, -0.5, 0.5,
]);

// ── Debris particle ──────────────────────────────────────────
const debrisBuf = makeBuffer([
  0, -3, -2, 2, 2, 2,
]);

// ── Full screen quad — for backgrounds ───────────────────────
const quadBuf = makeBuffer([
  0, 0, W, 0, W, H,
  0, 0, W, H, 0, H,
]);

// ── Region background line patterns ──────────────────────────
// Each region has unique background geometry that tiles
// across the world giving distinct visual identities.

// Void — sparse dot grid (crosses)
const voidPatternBuf = (() => {
  const v = [];
  const spacing = 120;
  for (let x = 0; x < WORLD_W; x += spacing) {
    for (let y = 0; y < WORLD_H / 3; y += spacing) {
      // Small cross at each grid point
      v.push(x - 3, y, x + 3, y, x, y,      // horiz
        x, y - 3, x, y + 3, x, y);     // vert (degenerate but visible as point)
    }
  }
  return v;
})();
const voidPatternBuf_ = makeBuffer(voidPatternBuf);

// Ocean — horizontal wave lines
const oceanPatternBuf = (() => {
  const v = [];
  const startY = WORLD_H / 3;
  const endY = (WORLD_H / 3) * 2;
  const spacing = 60;
  for (let y = startY; y < endY; y += spacing) {
    // Wavy horizontal line as triangles
    const segs = 40;
    for (let i = 0; i < segs; i++) {
      const x1 = (i / segs) * WORLD_W;
      const x2 = ((i + 1) / segs) * WORLD_W;
      const wy1 = y + Math.sin((i / segs) * Math.PI * 8) * 6;
      const wy2 = y + Math.sin(((i + 1) / segs) * Math.PI * 8) * 6;
      v.push(
        x1, wy1 - 1, x2, wy2 - 1, x2, wy2 + 1,
        x1, wy1 - 1, x2, wy2 + 1, x1, wy1 + 1,
      );
    }
  }
  return v;
})();
const oceanPatternBuf_ = makeBuffer(oceanPatternBuf);

// Atmosphere — vertical particle streaks
const atmoPatternBuf = (() => {
  const v = [];
  const startY = (WORLD_H / 3) * 2;
  for (let i = 0; i < 200; i++) {
    const x = Math.random() * WORLD_W;
    const y = startY + Math.random() * (WORLD_H / 3);
    const len = 8 + Math.random() * 20;
    v.push(
      x - 1, y, x + 1, y, x + 1, y + len,
      x - 1, y, x + 1, y + len, x - 1, y + len,
    );
  }
  return v;
})();
const atmoPatternBuf_ = makeBuffer(atmoPatternBuf);

// ── Stars — spread across full world space ───────────────────
// Three layers at different densities per region feel
const starData = [];
// Void stars — dense and bright
for (let i = 0; i < 300; i++) {
  starData.push(
    Math.random() * WORLD_W,
    Math.random() * (WORLD_H / 3),
  );
}
// Ocean stars — sparse
for (let i = 0; i < 80; i++) {
  starData.push(
    Math.random() * WORLD_W,
    WORLD_H / 3 + Math.random() * (WORLD_H / 3),
  );
}
// Atmosphere stars — very sparse
for (let i = 0; i < 30; i++) {
  starData.push(
    Math.random() * WORLD_W,
    (WORLD_H / 3) * 2 + Math.random() * (WORLD_H / 3),
  );
}
const starBuf = makeBuffer(starData);


// ============================================================
//  SECTION 7 — Uniform Location Cache
// ============================================================

// Main program — geometry with camera
const U = {
  proj: gl.getUniformLocation(mainProg, 'uProjection'),
  camera: gl.getUniformLocation(mainProg, 'uCamera'),
  model: gl.getUniformLocation(mainProg, 'uModelMat'),
  color: gl.getUniformLocation(mainProg, 'uColor'),
  alpha: gl.getUniformLocation(mainProg, 'uAlpha'),
};

// Background program — no camera
const UB = {
  proj: gl.getUniformLocation(bgProg, 'uProjection'),
  model: gl.getUniformLocation(bgProg, 'uModelMat'),
  color: gl.getUniformLocation(bgProg, 'uColor'),
  alpha: gl.getUniformLocation(bgProg, 'uAlpha'),
};

// Star program — world space with camera
const US = {
  proj: gl.getUniformLocation(starProg, 'uProjection'),
  camera: gl.getUniformLocation(starProg, 'uCamera'),
  color: gl.getUniformLocation(starProg, 'uColor'),
  alpha: gl.getUniformLocation(starProg, 'uAlpha'),
  pointSize: gl.getUniformLocation(starProg, 'uPointSize'),
};

// Upload projection once — never changes
gl.useProgram(mainProg);
gl.uniformMatrix4fv(U.proj, false, projection);

gl.useProgram(bgProg);
gl.uniformMatrix4fv(UB.proj, false, projection);

gl.useProgram(starProg);
gl.uniformMatrix4fv(US.proj, false, projection);

// Enable alpha blending
gl.enable(gl.BLEND);
gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);


// ============================================================
//  SECTION 8 — Internal Draw Helpers
// ============================================================

// Current camera matrix — updated once per frame
// by setCamera() before any draw calls
let currentCamera = identity();

/**
 * Update the camera matrix for this frame.
 * Must be called once at the start of draw() in main.js
 * before any other draw calls.
 * @param {number} shipX, shipY — current ship world position
 */
export function setCamera(shipX, shipY) {
  currentCamera = cameraMatrix(shipX, shipY);
}

/**
 * Draw one world-space object through the main program.
 * Camera offset is applied automatically.
 */
function drawObj(buf, modelMat, rgba, alpha = 1.0, mode = gl.TRIANGLES) {
  gl.useProgram(mainProg);
  bindBuf(mainProg, buf);
  gl.uniformMatrix4fv(U.camera, false, currentCamera);
  gl.uniformMatrix4fv(U.model, false, modelMat);
  gl.uniform4f(U.color, rgba[0], rgba[1], rgba[2], rgba[3]);
  gl.uniform1f(U.alpha, alpha);
  gl.drawArrays(mode, 0, buf.count);
}

/**
 * Draw one screen-space object through the background program.
 * No camera offset — position is in screen pixels directly.
 */
function drawBg(buf, modelMat, rgba, alpha = 1.0, mode = gl.TRIANGLES) {
  gl.useProgram(bgProg);
  bindBuf(bgProg, buf);
  gl.uniformMatrix4fv(UB.model, false, modelMat);
  gl.uniform4f(UB.color, rgba[0], rgba[1], rgba[2], rgba[3]);
  gl.uniform1f(UB.alpha, alpha);
  gl.drawArrays(mode, 0, buf.count);
}


// ============================================================
//  SECTION 9 — Public Draw Functions
// ============================================================

/** Clear canvas and draw region background colour + pattern */
export function clearFrame(bgColor, patternColor, patternBuf) {
  gl.clearColor(bgColor[0], bgColor[1], bgColor[2], 1.0);
  gl.clear(gl.COLOR_BUFFER_BIT);

  // Draw full screen colour wash in screen space
  drawBg(quadBuf, identity(), bgColor, 1.0);

  // Draw region pattern in world space through camera
  if (patternBuf) {
    drawObj(patternBuf, identity(), patternColor, 0.12);
  }
}

/** Draw background stars — world space, scrolls with camera */
export function drawStars(phase, regionStarColor) {
  gl.useProgram(starProg);
  bindBuf(starProg, starBuf);

  const brightness = 0.4 + 0.15 * Math.sin(phase);
  const c = regionStarColor || [brightness, brightness, brightness * 1.1, 1.0];

  gl.uniformMatrix4fv(US.camera, false, currentCamera);
  gl.uniform4f(US.color, c[0], c[1], c[2], 1.0);
  gl.uniform1f(US.alpha, brightness);
  gl.uniform1f(US.pointSize, 1.8);
  gl.drawArrays(gl.POINTS, 0, starBuf.count);
}

/** Draw region boundary lines across the world */
// Move these to the top of Section 9
const line1Buf = makeBuffer([0, 799, 2400, 799, 2400, 801, 0, 799, 2400, 801, 0, 801]);
const line2Buf = makeBuffer([0, 1599, 2400, 1599, 2400, 1601, 0, 1599, 2400, 1601, 0, 1601]);

export function drawRegionBoundaries() {
  drawObj(line1Buf, identity(), [0.3, 0.4, 0.6, 1.0], 0.25);
  drawObj(line2Buf, identity(), [0.5, 0.35, 0.2, 1.0], 0.25);
}

/**
 * Draw the player ship.
 * Selects geometry buffer based on vessel type.
 * Model matrix = Translate(x,y) × Rotz(angle) × Scale(s,s)
 */
export function drawShip(x, y, angle, vesselKey, color, alpha = 1.0) {
  // Select correct geometry per vessel
  const buf = vesselKey === 'freighter' ? freighterBuf
    : vesselKey === 'probe' ? probeBuf_
      : scoutBuf;

  const v = vesselKey === 'freighter' ? 1.0
    : vesselKey === 'probe' ? 0.65
      : 1.0;

  const T = translate(x, y);
  const R = rotz(angle);
  const S = scaleM(v, v);
  // Combine: translate to world pos, rotate to face direction, scale
  const M = mulMat4(T, mulMat4(R, S));
  drawObj(buf, M, color, alpha);
}

/** Draw thruster flame — inherits ship rotation */
export function drawFlame(x, y, angle, flicker) {
  const T = translate(x, y);
  const R = rotz(angle);
  const S = scaleM(flicker, flicker);
  const M = mulMat4(T, mulMat4(R, S));
  drawObj(flameBuf, M, [1.0, 0.55, 0.1, 1.0]);
}

/** Draw a waypoint marker with pulse animation */
export function drawWaypoint(x, y, phase, color) {
  const pulse = 1.0 + 0.14 * Math.sin(phase * 2.5);
  const T = translate(x, y);
  const S = scaleM(pulse, pulse);
  const M = mulMat4(T, S);
  drawObj(waypointBuf, M, color, 0.85);
}

/** Draw expanding scan ring */
export function drawScanRing(x, y, radius, maxR, color) {
  const alpha = 1.0 - (radius / maxR);
  const T = translate(x, y);
  const S = scaleM(radius, radius);
  const M = mulMat4(T, S);
  drawObj(ringBuf, M, color, Math.max(0, alpha));
}

/** Draw one fog cell */
export function drawFogCell(x, y, size, alpha) {
  const T = translate(x, y);
  const S = scaleM(size, size);
  const M = mulMat4(T, S);
  drawObj(fogCellBuf, M, [0.0, 0.0, 0.0, 1.0], alpha);
}

/** Draw a debris particle */
export function drawDebris(x, y, angle, alpha, color) {
  const T = translate(x, y);
  const R = rotz(angle);
  const M = mulMat4(T, R);
  drawObj(debrisBuf, M, color, alpha);
}

/**
 * Draw region background patterns.
 * Called from main.js with the current pattern buffers.
 */
export function drawVoidPattern() {
  drawObj(voidPatternBuf_, identity(),
    [0.3, 0.35, 0.6, 1.0], 0.15);
}

export function drawOceanPattern() {
  drawObj(oceanPatternBuf_, identity(),
    [0.1, 0.5, 0.55, 1.0], 0.18);
}

export function drawAtmoPattern() {
  drawObj(atmoPatternBuf_, identity(),
    [0.6, 0.4, 0.15, 1.0], 0.14);
}

/** Set WebGL viewport — called once at startup */
export function initViewport() {
  gl.viewport(0, 0, W, H);
}