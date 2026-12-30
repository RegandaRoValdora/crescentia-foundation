import * as THREE from 'three';

const RIBBON_Z = -18;

const DESKTOP_ROWS = [
  { ids: [1, 2, 3, 4], dir: 1 },   // Row 1: L -> R
  { ids: [5, 6, 7, 8], dir: -1 },  // Row 2: R -> L
  { ids: [9, 10, 11, 12], dir: 1 }, // Row 3: L -> R
  { ids: [13, 14, 15], dir: -1 },  // Row 4: R -> L / Center
];

const TABLET_ROWS = [
  { ids: [1, 2], dir: 1 },
  { ids: [3, 4], dir: -1 },
  { ids: [5, 6], dir: 1 },
  { ids: [7, 8], dir: -1 },
  { ids: [9, 10], dir: 1 },
  { ids: [11, 12], dir: -1 },
  { ids: [13, 14], dir: 1 },
  { ids: [15], dir: -1 },
];

function lookupAnchor(anchorMap, id) {
  if (!anchorMap) return null;
  const padded = String(id).padStart(2, '0');
  const plain = String(id);
  if (anchorMap instanceof Map) {
    return (
      anchorMap.get(id) ??
      anchorMap.get(plain) ??
      anchorMap.get(padded) ??
      null
    );
  }
  return anchorMap[id] ?? anchorMap[plain] ?? anchorMap[padded] ?? null;
}

function getAnchorWorldPoint(entry, secRect, z = RIBBON_Z) {
  if (!entry) return null;

  let rect = null;
  if (typeof entry.getBoundingClientRect === 'function') {
    rect = entry.getBoundingClientRect();
  } else if (typeof entry.left === 'number' && typeof entry.top === 'number') {
    rect = entry;
  } else if (typeof entry.x === 'number' && typeof entry.y === 'number') {
    return {
      x: entry.x,
      y: entry.y,
      halfW: (entry.width || 160) * 0.5,
      halfH: (entry.height || 140) * 0.5,
      vec: new THREE.Vector3(entry.x, entry.y, z),
    };
  }

  if (!rect || (rect.width < 1 && rect.height < 1)) return null;

  const cx = rect.left + rect.width * 0.5;
  const cy = rect.top + rect.height * 0.5;

  // Orthographic world space: 1 unit = 1 CSS px, origin at center X & top of section Y-down -> Y-up
  const x = cx - (secRect.left + secRect.width * 0.5);
  const y = -(cy - secRect.top);

  return {
    x,
    y,
    halfW: rect.width * 0.5,
    halfH: rect.height * 0.5,
    vec: new THREE.Vector3(x, y, z),
  };
}

/**
 * Builds the smooth serpentine CatmullRomCurve3 connecting roadmap anchors
 * `01 -> 15` in section-local orthographic world space (1 unit = 1 CSS px, z = -18).
 * Injects smooth outer U-bend control points between rows so the silk ribbon
 * sweeps around the outside of each turn and NEVER cuts across an island.
 *
 * @param {HTMLElement} sectionEl
 * @param {Map<string|number, HTMLElement>|Record<string, HTMLElement>} anchorMap
 * @param {{ bendPad?: number, isTablet?: boolean }} [options]
 * @returns {THREE.CatmullRomCurve3|null}
 */
export function buildSerpentineCurve(sectionEl, anchorMap, options = {}) {
  if (!sectionEl) return null;

  const { bendPad = 76, isTablet = false } = options;
  const secRect = sectionEl.getBoundingClientRect();
  if (secRect.width < 1 || secRect.height < 1) return null;

  const halfSecW = secRect.width * 0.5;
  const rowDefs = isTablet ? TABLET_ROWS : DESKTOP_ROWS;

  const resolvedRows = [];
  for (const def of rowDefs) {
    const pts = [];
    for (const id of def.ids) {
      const p = getAnchorWorldPoint(lookupAnchor(anchorMap, id), secRect, RIBBON_Z);
      if (p) pts.push({ id, ...p });
    }
    if (pts.length > 0) {
      resolvedRows.push({ dir: def.dir, pts });
    }
  }

  if (resolvedRows.length < 2) {
    const flat = resolvedRows.flatMap((r) => r.pts.map((p) => p.vec));
    if (flat.length < 2) return null;
    return new THREE.CatmullRomCurve3(flat, false, 'centripetal', 0.5);
  }

  const controlPoints = [];

  for (let r = 0; r < resolvedRows.length; r++) {
    const row = resolvedRows[r];
    for (let i = 0; i < row.pts.length; i++) {
      controlPoints.push(row.pts[i].vec.clone());
    }

    const nextRow = resolvedRows[r + 1];
    if (!nextRow) continue;

    const last = row.pts[row.pts.length - 1];
    const next = nextRow.pts[0];
    const side = row.dir >= 0 ? 1 : -1;
    const dy = Math.abs(last.y - next.y);

    // Push outer U-bend smoothly beyond both row edge anchors so it clears every island
    const lastOuter = last.x + side * (last.halfW + bendPad * 0.55);
    const nextOuter = next.x + side * (next.halfW + bendPad * 0.55);
    let outerX = side > 0 ? Math.max(lastOuter, nextOuter) : Math.min(lastOuter, nextOuter);

    // Add gentle outer margin without clipping past the canvas edge
    outerX += side * Math.min(bendPad * 0.45, 36);
    const maxSafeX = Math.max(120, halfSecW - 14);
    outerX = Math.max(-maxSafeX, Math.min(maxSafeX, outerX));

    // Lead smoothly into upper & lower U-bend shoulders
    const shoulderY1 = last.y - dy * 0.27;
    const shoulderY2 = next.y + dy * 0.27;

    // Slight gentle apex flare keeps the turn feeling architectural and unhurried
    controlPoints.push(new THREE.Vector3(outerX, shoulderY1, RIBBON_Z));
    controlPoints.push(new THREE.Vector3(outerX, shoulderY2, RIBBON_Z));
  }

  return new THREE.CatmullRomCurve3(controlPoints, false, 'centripetal', 0.5);
}

/**
 * Generates a flat camera-facing ribbon BufferGeometry along `curve` with
 * arc-length-parameterized UVs (`u ∈ [0,1]` along curve, `v ∈ [0,1]` across width).
 *
 * @param {THREE.Curve} curve
 * @param {number} [segments=320]
 * @param {number} [halfWidth=4.5]
 * @returns {THREE.BufferGeometry}
 */
export function buildRibbonGeometry(curve, segments = 320, halfWidth = 4.5) {
  const geo = new THREE.BufferGeometry();
  if (!curve) return geo;

  const segCount = Math.max(8, Math.floor(segments));
  const vertCount = (segCount + 1) * 2;

  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = new Uint32Array(segCount * 6);

  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();

  for (let i = 0; i <= segCount; i++) {
    const u = i / segCount;
    curve.getPointAt(u, pt);
    curve.getTangentAt(u, tan);

    // Camera faces -Z, so perpendicular in XY plane is (-tan.y, tan.x)
    const len = Math.hypot(tan.x, tan.y) || 1;
    const nx = -tan.y / len;
    const ny = tan.x / len;

    const vIdx = i * 2;
    const pBase = vIdx * 3;
    const uBase = vIdx * 2;

    // Left / inner edge (v = 0)
    positions[pBase] = pt.x - nx * halfWidth;
    positions[pBase + 1] = pt.y - ny * halfWidth;
    positions[pBase + 2] = pt.z;

    // Right / outer edge (v = 1)
    positions[pBase + 3] = pt.x + nx * halfWidth;
    positions[pBase + 4] = pt.y + ny * halfWidth;
    positions[pBase + 5] = pt.z;

    normals[pBase] = 0;
    normals[pBase + 1] = 0;
    normals[pBase + 2] = 1;
    normals[pBase + 3] = 0;
    normals[pBase + 4] = 0;
    normals[pBase + 5] = 1;

    uvs[uBase] = u;
    uvs[uBase + 1] = 0;
    uvs[uBase + 2] = u;
    uvs[uBase + 3] = 1;

    if (i < segCount) {
      const iBase = i * 6;
      indices[iBase] = vIdx;
      indices[iBase + 1] = vIdx + 1;
      indices[iBase + 2] = vIdx + 2;

      indices[iBase + 3] = vIdx + 1;
      indices[iBase + 4] = vIdx + 3;
      indices[iBase + 5] = vIdx + 2;
    }
  }

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Samples the approximate arc-length parameter `u ∈ [0, 1]` along `curve`
 * closest to each island anchor (`1..15`).
 *
 * @param {THREE.Curve} curve
 * @param {Map<string|number, HTMLElement>|Record<string, HTMLElement>} anchorMap
 * @param {HTMLElement} sectionEl
 * @returns {Record<number, number>}
 */
export function sampleIslandUs(curve, anchorMap, sectionEl) {
  const result = {};
  if (!curve || !sectionEl) return result;

  const secRect = sectionEl.getBoundingClientRect();
  if (secRect.width < 1 || secRect.height < 1) return result;

  // Pre-sample 400 arc-length points once for fast monotonic nearest-match
  const SAMPLES = 400;
  const lutX = new Float32Array(SAMPLES + 1);
  const lutY = new Float32Array(SAMPLES + 1);
  const tmp = new THREE.Vector3();

  for (let i = 0; i <= SAMPLES; i++) {
    curve.getPointAt(i / SAMPLES, tmp);
    lutX[i] = tmp.x;
    lutY[i] = tmp.y;
  }

  let minSearchIdx = 0;
  for (let id = 1; id <= 15; id++) {
    const p = getAnchorWorldPoint(lookupAnchor(anchorMap, id), secRect, RIBBON_Z);
    if (!p) continue;

    let bestIdx = minSearchIdx;
    let bestDistSq = Infinity;

    for (let i = minSearchIdx; i <= SAMPLES; i++) {
      const dx = lutX[i] - p.x;
      const dy = lutY[i] - p.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }

    // Fine-refine around bestIdx for sub-millimeter precision
    let lo = Math.max(0, (bestIdx - 1) / SAMPLES);
    let hi = Math.min(1, (bestIdx + 1) / SAMPLES);
    for (let iter = 0; iter < 8; iter++) {
      const m1 = lo + (hi - lo) / 3;
      const m2 = hi - (hi - lo) / 3;
      curve.getPointAt(m1, tmp);
      const d1 = (tmp.x - p.x) ** 2 + (tmp.y - p.y) ** 2;
      curve.getPointAt(m2, tmp);
      const d2 = (tmp.x - p.x) ** 2 + (tmp.y - p.y) ** 2;
      if (d1 < d2) {
        hi = m2;
      } else {
        lo = m1;
      }
    }

    result[id] = (lo + hi) * 0.5;
    minSearchIdx = bestIdx;
  }

  return result;
}
