/**
 * Coordinate parsing & sub-meter coordinate recovery for JCATS DATSPOT files.
 *
 * JCATS datspot files store:
 *  - LATIT:  A7 string "N492705" (1-arcsecond precision, ~30 m)
 *  - LONGIT: A8 string "E0272131" (1-arcsecond precision, ~20 m)
 *  - XCOORD, YCOORD: local planar coordinates in km to 0.0001 km (0.1 m precision)
 *  - ZCOORD: elevation in km (e.g. 0.310255 km = 310.3 m)
 *
 * When enough distinct valid points exist, we fit a 2nd-order polynomial (6-term OLS)
 * mapping (x, y) -> (lat, lon) against the DDMMSS coordinates. Across a 50+ km theater
 * this recovers true sub-meter WGS84 coordinates (RMS ~0.29", matching pure 1" rounding).
 */

export function parseDms(str) {
  if (!str || typeof str !== 'string') return null;
  const s = str.trim().toUpperCase();
  if (s.length < 7) return null;
  const dir = s[0];
  let deg, min, sec;
  if (dir === 'N' || dir === 'S') {
    if (s.length < 7) return null;
    deg = parseInt(s.slice(1, 3), 10);
    min = parseInt(s.slice(3, 5), 10);
    sec = parseInt(s.slice(5, 7), 10);
  } else if (dir === 'E' || dir === 'W') {
    if (s.length < 8) return null;
    deg = parseInt(s.slice(1, 4), 10);
    min = parseInt(s.slice(4, 6), 10);
    sec = parseInt(s.slice(6, 8), 10);
  } else {
    return null;
  }
  if (Number.isNaN(deg) || Number.isNaN(min) || Number.isNaN(sec)) return null;
  const dec = deg + min / 60 + sec / 3600;
  return (dir === 'S' || dir === 'W') ? -dec : dec;
}

function solveLinearSystem(matrix) {
  const n = matrix.length;
  const A = matrix.map((row) => row.slice());
  for (let i = 0; i < n; i++) {
    let maxRow = i;
    for (let r = i + 1; r < n; r++) {
      if (Math.abs(A[r][i]) > Math.abs(A[maxRow][i])) maxRow = r;
    }
    if (Math.abs(A[maxRow][i]) < 1e-12) return null;
    [A[i], A[maxRow]] = [A[maxRow], A[i]];
    const pivot = A[i][i];
    for (let j = i; j <= n; j++) A[i][j] /= pivot;
    for (let k = 0; k < n; k++) {
      if (k === i) continue;
      const factor = A[k][i];
      for (let j = i; j <= n; j++) A[k][j] -= factor * A[i][j];
    }
  }
  return A.map((row) => row[n]);
}

function fitModel(points, basisFn, targetKey) {
  const m = basisFn(points[0]).length;
  const normal = Array.from({ length: m }, () => Array(m + 1).fill(0));
  for (const p of points) {
    const b = basisFn(p);
    const t = p[targetKey];
    for (let i = 0; i < m; i++) {
      for (let j = 0; j < m; j++) normal[i][j] += b[i] * b[j];
      normal[i][m] += b[i] * t;
    }
  }
  const coeffs = solveLinearSystem(normal);
  if (!coeffs) return null;

  let maxErrSec = 0;
  let sumSq = 0;
  for (const p of points) {
    const b = basisFn(p);
    let pred = 0;
    for (let i = 0; i < m; i++) pred += coeffs[i] * b[i];
    const errSec = Math.abs(pred - p[targetKey]) * 3600;
    if (errSec > maxErrSec) maxErrSec = errSec;
    sumSq += errSec * errSec;
  }
  return {
    coeffs,
    maxErrSec,
    rmsSec: Math.sqrt(sumSq / points.length),
  };
}

/**
 * Fit an (x, y) -> (lat, lon) projection model from control points.
 * Uses 2nd-order polynomial when >= 12 spatially spread points are available,
 * falling back to 1st-order affine when >= 4 points, or null otherwise.
 */
export function fitCoordinateTransform(points) {
  // Deduplicate identical (x, y) to avoid ill-conditioned matrices
  const seen = new Set();
  const unique = [];
  for (const p of points) {
    if (p.lat === null || p.lon === null || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const key = `${p.x.toFixed(4)},${p.y.toFixed(4)}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(p);
    }
  }
  if (unique.length < 4) return null;

  // Center coordinates for numerical stability
  let mx = 0, my = 0;
  for (const p of unique) {
    mx += p.x;
    my += p.y;
  }
  mx /= unique.length;
  my /= unique.length;
  const centered = unique.map((p) => ({
    cx: p.x - mx,
    cy: p.y - my,
    lat: p.lat,
    lon: p.lon,
  }));

  const poly2Basis = (p) => [1, p.cx, p.cy, p.cx * p.cy, p.cx * p.cx, p.cy * p.cy];
  const affineBasis = (p) => [1, p.cx, p.cy];

  let mode = null;
  let latModel = null;
  let lonModel = null;

  if (centered.length >= 12) {
    const p2Lat = fitModel(centered, poly2Basis, 'lat');
    const p2Lon = fitModel(centered, poly2Basis, 'lon');
    if (p2Lat && p2Lon && p2Lat.maxErrSec < 2.0 && p2Lon.maxErrSec < 2.0) {
      mode = 'poly2';
      latModel = p2Lat;
      lonModel = p2Lon;
    }
  }
  if (!mode) {
    const aLat = fitModel(centered, affineBasis, 'lat');
    const aLon = fitModel(centered, affineBasis, 'lon');
    if (aLat && aLon && aLat.rmsSec < 2.0 && aLon.rmsSec < 2.0) {
      mode = 'affine';
      latModel = aLat;
      lonModel = aLon;
    }
  }
  if (!mode) return null;

  const evalBasis = mode === 'poly2'
    ? (cx, cy) => [1, cx, cy, cx * cy, cx * cx, cy * cy]
    : (cx, cy) => [1, cx, cy];

  return {
    mode,
    pointCount: unique.length,
    latRmsSec: Number(latModel.rmsSec.toFixed(3)),
    lonRmsSec: Number(lonModel.rmsSec.toFixed(3)),
    latMaxErrSec: Number(latModel.maxErrSec.toFixed(3)),
    lonMaxErrSec: Number(lonModel.maxErrSec.toFixed(3)),
    project(x, y) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      const b = evalBasis(x - mx, y - my);
      let lat = 0, lon = 0;
      for (let i = 0; i < b.length; i++) {
        lat += latModel.coeffs[i] * b[i];
        lon += lonModel.coeffs[i] * b[i];
      }
      return {
        lat: Number(lat.toFixed(6)),
        lon: Number(lon.toFixed(6)),
      };
    },
  };
}
