/**
 * Shared sculpted 1996 Quake 1 `v_axe` first-person viewmodel geometry.
 *
 * Local Axe Space (meters, right-handed):
 *   +Y : up along wooden axe handle (y=-0.22 pommel, y=0 palm grip, y=+0.29 eye crown)
 *   -X : cutting edge direction (single-bit flared steel blade points -X; flat iron poll +X)
 *   +Z : viewer-facing blade cheek thickness
 *
 * UV layout matches `public/textures/quake/axe_skin.png` (256x256):
 *   Band 0 (v 0.000..0.375): hammered forged steel cheek -> honed silver bevel + gritty dried blood
 *   Band 1 (v 0.375..0.562): heavy forged dark charcoal iron poll & eye socket
 *   Band 2 (v 0.562..0.750): weathered ash/oak wooden haft + leather grip ring
 *   Band 3 (v 0.750..1.000): u 0..0.48 Ranger armored forearm/cuff; u 0.50..0.76 hand; u 0.77..1.0 leather wrap
 */

export interface AxeMeshVertex {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  u: number;
  v: number;
  spec: number;
}

export interface AxeMeshData {
  /** Interleaved WebGL buffer: [x, y, z, nx, ny, nz, u, v, spec] (9 floats/vertex, unindexed triangles) */
  webglVerts: Float32Array;
  /** Indexed representation for Quake MDL v6 export */
  verts: AxeMeshVertex[];
  tris: Array<[number, number, number]>;
}

type RingPt = readonly [number, number, number, number, number]; // x, y, z, u, v

/** Default first-person camera-space placement (right-handed: +X right, +Y up, -Z forward). */
export const QUAKE_AXE_IDLE_POSE = {
  pivotX: 0.195,
  pivotY: -0.220,
  pivotZ: -0.485,
  yaw: -0.66,   // Turns single-bit blade ~38 deg forward-left so broad steel cheek & bloody honed edge face viewer
  pitch: -0.13, // Slight forward lean away from camera
  roll: 0.19,   // Handle rises diagonally inward from Ranger's right hand toward lower-center-right
} as const;

/**
 * Builds the authentic single-bit Quake 1 Battle Axe + Ranger armored forearm, fist, fingers & thumb
 * in Local Axe Space (centered at the hand grip pivot `(0, 0, 0)`).
 */
export function buildQuakeAxeLocalMesh(): AxeMeshData {
  const verts: AxeMeshVertex[] = [];
  const tris: Array<[number, number, number]> = [];
  const glFloats: number[] = [];

  const pushTri = (
    p0: RingPt,
    p1: RingPt,
    p2: RingPt,
    spec: number,
    outHint?: readonly [number, number, number]
  ) => {
    let a = p0;
    let b = p1;
    let c = p2;
    let ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    let vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    if (outHint && nx * outHint[0] + ny * outHint[1] + nz * outHint[2] < 0) {
      const tmp = b;
      b = c;
      c = tmp;
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;

    const baseIdx = verts.length;
    for (const p of [a, b, c]) {
      verts.push({ x: p[0], y: p[1], z: p[2], nx, ny, nz, u: p[3], v: p[4], spec });
      glFloats.push(p[0], p[1], p[2], nx, ny, nz, p[3], p[4], spec);
    }
    tris.push([baseIdx, baseIdx + 1, baseIdx + 2]);
  };

  const pushQuad = (
    p0: RingPt,
    p1: RingPt,
    p2: RingPt,
    p3: RingPt,
    spec: number,
    outHint?: readonly [number, number, number]
  ) => {
    pushTri(p0, p1, p2, spec, outHint);
    pushTri(p0, p2, p3, spec, outHint);
  };

  /** Lofts a watertight tube through an ordered sequence of K-point cross-section rings. */
  const addLoft = (
    rings: readonly (readonly RingPt[])[],
    spec: number,
    capStart = true,
    capEnd = true
  ) => {
    const nRings = rings.length;
    if (nRings < 2) return;
    const k = rings[0].length;

    const ringCenter = (ring: readonly RingPt[]): [number, number, number] => {
      let cx = 0, cy = 0, cz = 0;
      for (const p of ring) {
        cx += p[0];
        cy += p[1];
        cz += p[2];
      }
      return [cx / ring.length, cy / ring.length, cz / ring.length];
    };

    for (let r = 0; r < nRings - 1; r++) {
      const r0 = rings[r];
      const r1 = rings[r + 1];
      const c0 = ringCenter(r0);
      const c1 = ringCenter(r1);
      const midC: [number, number, number] = [
        (c0[0] + c1[0]) * 0.5,
        (c0[1] + c1[1]) * 0.5,
        (c0[2] + c1[2]) * 0.5,
      ];
      for (let i = 0; i < k; i++) {
        const j = (i + 1) % k;
        const a = r0[i];
        const b = r0[j];
        const c = r1[j];
        const d = r1[i];
        const hx = (a[0] + b[0] + c[0] + d[0]) * 0.25 - midC[0];
        const hy = (a[1] + b[1] + c[1] + d[1]) * 0.25 - midC[1];
        const hz = (a[2] + b[2] + c[2] + d[2]) * 0.25 - midC[2];
        pushQuad(a, b, c, d, spec, [hx, hy, hz]);
      }
    }

    if (capStart) {
      const r0 = rings[0];
      const c0 = ringCenter(r0);
      const c1 = ringCenter(rings[1]);
      const outDir: [number, number, number] = [c0[0] - c1[0], c0[1] - c1[1], c0[2] - c1[2]];
      const uAvg = r0.reduce((s, p) => s + p[3], 0) / k;
      const vAvg = r0.reduce((s, p) => s + p[4], 0) / k;
      const cp: RingPt = [c0[0], c0[1], c0[2], uAvg, vAvg];
      for (let i = 0; i < k; i++) {
        pushTri(cp, r0[(i + 1) % k], r0[i], spec, outDir);
      }
    }
    if (capEnd) {
      const rN = rings[nRings - 1];
      const cN = ringCenter(rN);
      const cPrev = ringCenter(rings[nRings - 2]);
      const outDir: [number, number, number] = [cN[0] - cPrev[0], cN[1] - cPrev[1], cN[2] - cPrev[2]];
      const uAvg = rN.reduce((s, p) => s + p[3], 0) / k;
      const vAvg = rN.reduce((s, p) => s + p[4], 0) / k;
      const cp: RingPt = [cN[0], cN[1], cN[2], uAvg, vAvg];
      for (let i = 0; i < k; i++) {
        pushTri(cp, rN[i], rN[(i + 1) % k], spec, outDir);
      }
    }
  };

  /** Creates an 8-sided oval cross-section ring in the XZ plane at height y. */
  const makeHaftRing = (
    cx: number,
    y: number,
    cz: number,
    rx: number,
    rz: number,
    u: number,
    vMin: number,
    vMax: number
  ): RingPt[] => {
    const ring: RingPt[] = [];
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const v = vMin + (0.5 + 0.5 * Math.sin(ang)) * (vMax - vMin);
      ring.push([cx + Math.cos(ang) * rx, y, cz + Math.sin(ang) * rz, u, v]);
    }
    return ring;
  };

  // =========================================================================
  // 1. CURVED OCTAGONAL WEATHERED ASH/OAK WOODEN HAFT (Band 2: v = 0.58..0.73)
  //    Subtle authentic woodcutter S-curve + fawn's-foot pommel swell + wedged crown
  // =========================================================================
  const haftSpec: ReadonlyArray<readonly [number, number, number, number, number]> = [
    // [cx, y, rx, rz, u]
    [+0.015, -0.220, 0.025, 0.0155, 0.03], // Fawn's-foot pommel butt
    [+0.008, -0.172, 0.020, 0.0140, 0.14], // Pommel neck
    [+0.001, -0.095, 0.0185, 0.0132, 0.28], // Lower grip
    [-0.002, -0.012, 0.0185, 0.0132, 0.44], // Upper grip
    [+0.001, +0.068, 0.0195, 0.0138, 0.60], // Mid shaft
    [+0.002, +0.145, 0.0215, 0.0145, 0.76], // Swell below iron eye
    [+0.000, +0.195, 0.0220, 0.0150, 0.87], // Eye seat
    [+0.000, +0.282, 0.0200, 0.0140, 0.94], // Top of iron eye
    [+0.000, +0.295, 0.0145, 0.0102, 0.98], // Rounded wood wedge crown peeking out top
  ];
  addLoft(
    haftSpec.map(([cx, y, rx, rz, u]) => makeHaftRing(cx, y, 0, rx, rz, u, 0.58, 0.73)),
    0.14,
    true,
    true
  );

  // =========================================================================
  // 2. HEAVY FORGED-IRON EYE SOCKET & FLAT SQUARED HAMMER POLL (Band 1: v = 0.39..0.54)
  //    Authentic Quake 1 utilitarian flat blunt poll (NO fantasy rear spike!)
  // =========================================================================
  const makePollRing = (
    x: number,
    yBot: number,
    yTop: number,
    halfZ: number,
    chamferY: number,
    chamferZ: number,
    u: number
  ): RingPt[] => {
    const v0 = 0.395;
    const v1 = 0.540;
    const vm = (v0 + v1) * 0.5;
    // 8-vertex beveled octagon in YZ plane
    return [
      [x, yTop, -halfZ + chamferZ, u, v0],
      [x, yTop, +halfZ - chamferZ, u, v0],
      [x, yTop - chamferY, +halfZ, u, v0 + 0.03],
      [x, yBot + chamferY, +halfZ, u, v1 - 0.03],
      [x, yBot, +halfZ - chamferZ, u, v1],
      [x, yBot, -halfZ + chamferZ, u, v1],
      [x, yBot + chamferY, -halfZ, u, vm + 0.03],
      [x, yTop - chamferY, -halfZ, u, vm - 0.03],
    ];
  };
  const pollStations: ReadonlyArray<readonly [number, number, number, number, number, number, number]> = [
    // [x, yBot, yTop, halfZ, chY, chZ, u]
    [+0.056, 0.200, 0.270, 0.0175, 0.006, 0.005, 0.05], // Flat beveled rear hammer-poll face
    [+0.048, 0.193, 0.277, 0.0215, 0.006, 0.005, 0.18], // Poll corner shoulder
    [+0.022, 0.187, 0.281, 0.0245, 0.007, 0.006, 0.40], // Rear eye cheek
    [+0.000, 0.182, 0.285, 0.0265, 0.008, 0.007, 0.58], // Bulging iron eye center around haft
    [-0.024, 0.186, 0.283, 0.0210, 0.007, 0.006, 0.80], // Front eye shoulder
    [-0.036, 0.189, 0.282, 0.0142, 0.005, 0.004, 0.95], // Blade neck transition
  ];
  addLoft(
    pollStations.map(([x, yb, yt, hz, cy, cz, u]) => makePollRing(x, yb, yt, hz, cy, cz, u)),
    0.50,
    true,
    true
  );

  // =========================================================================
  // 3. ICONIC SINGLE-BIT FLARED QUAKE 1 CHOPPING BLADE (Band 0: v = 0.02..0.36)
  //    7 vertical stations from upper toe to bearded lower heel, 4 tapered bevel strips
  // =========================================================================
  // Each station: [neckX, neckY, cheekX, cheekY, bevelX, bevelY, edgeX, edgeY]
  const bladeStations: ReadonlyArray<readonly [number, number, number, number, number, number, number, number]> = [
    [-0.034, 0.282, -0.100, 0.298, -0.134, 0.308, -0.156, 0.315], // j=0: sharp upper toe
    [-0.035, 0.266, -0.108, 0.275, -0.146, 0.281, -0.171, 0.284], // j=1
    [-0.036, 0.250, -0.112, 0.248, -0.151, 0.247, -0.178, 0.246], // j=2
    [-0.036, 0.234, -0.112, 0.219, -0.150, 0.212, -0.176, 0.205], // j=3: broad convex belly
    [-0.035, 0.218, -0.107, 0.189, -0.143, 0.176, -0.167, 0.166], // j=4
    [-0.034, 0.203, -0.098, 0.159, -0.132, 0.141, -0.154, 0.129], // j=5
    [-0.034, 0.189, -0.086, 0.132, -0.116, 0.112, -0.136, 0.098], // j=6: heavy bearded lower heel
  ];
  const bladeThickness = [0.0138, 0.0106, 0.0064, 0.0014] as const;
  const bladeU = [0.04, 0.54, 0.72, 0.98] as const;
  const bladeSpec = [0.62, 0.82, 1.08] as const;

  const sampleBladePt = (j: number, s: number, zSign: 1 | -1): RingPt => {
    const st = bladeStations[j];
    const x = st[s * 2];
    const y = st[s * 2 + 1];
    const z = zSign * bladeThickness[s];
    const v = 0.025 + (j / (bladeStations.length - 1)) * 0.33;
    return [x, y, z, bladeU[s], v];
  };

  // Viewer (+Z) and far (-Z) sculpted blade cheeks & hollow-grind cutting bevels
  for (let j = 0; j < bladeStations.length - 1; j++) {
    for (let s = 0; s < 3; s++) {
      // +Z cheek (faces viewer)
      pushQuad(
        sampleBladePt(j, s, 1),
        sampleBladePt(j + 1, s, 1),
        sampleBladePt(j + 1, s + 1, 1),
        sampleBladePt(j, s + 1, 1),
        bladeSpec[s],
        [0, 0, 1]
      );
      // -Z cheek (far side)
      pushQuad(
        sampleBladePt(j, s, -1),
        sampleBladePt(j, s + 1, -1),
        sampleBladePt(j + 1, s + 1, -1),
        sampleBladePt(j + 1, s, -1),
        bladeSpec[s],
        [0, 0, -1]
      );
    }
    // Thin gleaming honed cutting apex edge cap (s=3)
    pushQuad(
      sampleBladePt(j, 3, 1),
      sampleBladePt(j + 1, 3, 1),
      sampleBladePt(j + 1, 3, -1),
      sampleBladePt(j, 3, -1),
      1.15,
      [-1, 0, 0]
    );
  }
  // Top blade spine cap (j=0) & curved bearded underside cap (j=6)
  for (let s = 0; s < 3; s++) {
    pushQuad(
      sampleBladePt(0, s, 1),
      sampleBladePt(0, s + 1, 1),
      sampleBladePt(0, s + 1, -1),
      sampleBladePt(0, s, -1),
      0.58,
      [0, 1, 0]
    );
    const last = bladeStations.length - 1;
    pushQuad(
      sampleBladePt(last, s, 1),
      sampleBladePt(last, s, -1),
      sampleBladePt(last, s + 1, -1),
      sampleBladePt(last, s + 1, 1),
      0.58,
      [0, -1, 0]
    );
  }

  // =========================================================================
  // 4. RANGER'S ARMORED RIGHT FOREARM, STUDDED WRIST CUFF, CHUNKY QUAKE FIST & THUMB
  //    Band 3: forearm u = 0.02..0.48, weathered hand u = 0.52..0.75, leather glove wrap u = 0.78..0.96
  // =========================================================================
  const makeTubeRing = (
    cx: number,
    cy: number,
    cz: number,
    tx: number,
    ty: number,
    tz: number,
    rx: number,
    ry: number,
    u: number,
    vMin: number,
    vMax: number,
    sides = 8
  ): RingPt[] => {
    // Build true orthonormal frame (B1, B2) perpendicular to tangent T so rings NEVER collapse!
    const tLen = Math.hypot(tx, ty, tz) || 1;
    const nx = tx / tLen, ny = ty / tLen, nz = tz / tLen;
    const upX = Math.abs(ny) < 0.9 ? 0 : 1;
    const upY = Math.abs(ny) < 0.9 ? 1 : 0;
    const upZ = 0;
    let b1x = upY * nz - upZ * ny;
    let b1y = upZ * nx - upX * nz;
    let b1z = upX * ny - upY * nx;
    const b1Len = Math.hypot(b1x, b1y, b1z) || 1;
    b1x /= b1Len; b1y /= b1Len; b1z /= b1Len;
    const b2x = ny * b1z - nz * b1y;
    const b2y = nz * b1x - nx * b1z;
    const b2z = nx * b1y - ny * b1x;

    const ring: RingPt[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const v = vMin + (0.5 + 0.5 * sa) * (vMax - vMin);
      ring.push([
        cx + b1x * ca * rx + b2x * sa * ry,
        cy + b1y * ca * rx + b2y * sa * ry,
        cz + b1z * ca * rx + b2z * sa * ry,
        u,
        v,
      ]);
    }
    return ring;
  };

  // Forearm bracer rising cleanly from bottom-right off-screen into Ranger's studded leather wrist cuff
  const armDir: readonly [number, number, number] = [-0.22, 0.27, -0.17];
  addLoft(
    [
      makeTubeRing(+0.26, -0.34, +0.20, armDir[0], armDir[1], armDir[2], 0.052, 0.048, 0.03, 0.77, 0.98),
      makeTubeRing(+0.18, -0.24, +0.13, armDir[0], armDir[1], armDir[2], 0.047, 0.044, 0.18, 0.77, 0.98),
      makeTubeRing(+0.105, -0.145, +0.070, armDir[0], armDir[1], armDir[2], 0.043, 0.040, 0.34, 0.77, 0.98),
      makeTubeRing(+0.062, -0.092, +0.036, armDir[0], armDir[1], armDir[2], 0.042, 0.039, 0.42, 0.77, 0.98), // Leather cuff
      makeTubeRing(+0.036, -0.060, +0.018, armDir[0], armDir[1], armDir[2], 0.037, 0.034, 0.48, 0.77, 0.98), // Wrist collar
    ],
    0.18,
    true,
    true
  );

  // Authentic chunky 1996 Quake 1 gloved fist gripping the wooden handle (solid sculpted mitt, zero ribbon gaps!)
  // Back of palm + leather glove cuff on right/back of shaft
  addLoft(
    [
      makeHaftRing(+0.014, -0.078, +0.006, 0.035, 0.028, 0.80, 0.78, 0.96),
      makeHaftRing(+0.008, -0.048, +0.004, 0.041, 0.033, 0.86, 0.78, 0.96),
      makeHaftRing(+0.005, -0.010, +0.004, 0.042, 0.034, 0.92, 0.78, 0.96),
      makeHaftRing(+0.006, +0.026, +0.005, 0.038, 0.031, 0.84, 0.78, 0.96),
      makeHaftRing(+0.008, +0.042, +0.004, 0.027, 0.023, 0.78, 0.78, 0.96),
    ],
    0.15,
    true,
    true
  );

  // 4 chunky curled finger ridges on the front/viewer grip side (proper orthonormal tube rings -> solid 3D cylinders!)
  const fingerYs = [-0.058, -0.032, -0.006, +0.020] as const;
  for (let fi = 0; fi < fingerYs.length; fi++) {
    const fy = fingerYs[fi];
    const r = fi === 0 ? 0.0125 : 0.0138;
    const vBand = 0.79 + fi * 0.052;
    addLoft(
      [
        makeTubeRing(+0.008, fy, -0.022, -1, 0, 0.25, r, r * 0.92, 0.56, vBand, vBand + 0.035, 6),
        makeTubeRing(-0.022, fy + 0.002, -0.012, -0.25, 0, 1, r * 1.04, r * 0.95, 0.62, vBand, vBand + 0.035, 6),
        makeTubeRing(-0.020, fy + 0.003, +0.018, 0.6, 0, 0.8, r * 1.02, r * 0.94, 0.68, vBand, vBand + 0.035, 6),
        makeTubeRing(+0.004, fy + 0.002, +0.024, 1, 0, 0.1, r * 0.88, r * 0.84, 0.74, vBand, vBand + 0.035, 6),
      ],
      0.11,
      true,
      true
    );
  }

  // Sculpted chunky opposable thumb locking across the top-viewer side of the wooden shaft
  addLoft(
    [
      makeTubeRing(+0.026, -0.004, +0.022, -0.45, 0.85, 0.25, 0.0165, 0.0145, 0.55, 0.80, 0.88, 6),
      makeTubeRing(+0.012, +0.024, +0.028, -0.75, 0.55, -0.25, 0.0158, 0.0140, 0.63, 0.80, 0.88, 6),
      makeTubeRing(-0.012, +0.038, +0.022, -0.85, 0.15, -0.50, 0.0142, 0.0125, 0.70, 0.80, 0.88, 6),
      makeTubeRing(-0.026, +0.036, +0.008, -0.80, -0.20, -0.55, 0.0115, 0.0102, 0.75, 0.80, 0.88, 6),
    ],
    0.11,
    true,
    true
  );

  return {
    webglVerts: new Float32Array(glFloats),
    verts,
    tris,
  };
}
