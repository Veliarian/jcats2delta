/**
 * Fixed-width parser for JCATS datorg0000.dat (<prefix>datorg0000.dat).
 *
 * Verified byte layout (55 chars/line):
 *   [0..2)   SIDE      (integer)
 *   [2..14)  SIDENAME  (12 chars)
 *   [14..16) FORCE     (integer)
 *   [16..28) FORCENAME (12 chars)
 *   [28..30) TF        (integer)
 *   [30..42) TFNAME    (12 chars)
 *   [42..54) COLOR     (12 chars: red, blue, navy, green, etc.)
 *   [54..55) SHADOW    ('Y' or 'N')
 */

/**
 * Infer default APP-6D Standard Identity digit (position 4, 1-based):
 *   '3' = Friend, '6' = Hostile, '4' = Neutral, '1' = Unknown
 */
export function inferDefaultIdentity(sideName, forceName, color) {
  const sn = (sideName || '').toUpperCase();
  const fn = (forceName || '').toUpperCase();
  const col = (color || '').toLowerCase();

  // Explicit force-level override (e.g. Side 3 Neutrals -> "BPLA BLUE")
  if (fn.includes('BLUE') || fn.includes('UKR') || fn.includes('FRIEND')) return '3';
  if (fn.includes('RED') || fn.includes('OPFOR') || fn.includes('HOSTILE')) return '6';

  if (col === 'blue' || sn.includes('UKRAINE') || sn.includes('BLUE')) return '3';
  if (col === 'red' || sn.includes('MOSKAL') || sn.includes('RED') || sn.includes('OPFOR') || sn.includes('RUS')) return '6';
  if (col === 'green' || col === 'navy' || sn.includes('NEUTRAL') || sn.includes('CIV')) return '4';
  return '1';
}

export function parseDatorg(text) {
  const sides = new Map();
  const forces = new Map();
  const taskForces = new Map();

  if (!text) return { sides: {}, forces: {}, taskForces: {} };

  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    if (rawLine.length < 40) continue;
    const sideId = parseInt(rawLine.slice(0, 2).trim(), 10);
    const sideName = rawLine.slice(2, 14).trim();
    const forceId = parseInt(rawLine.slice(14, 16).trim(), 10);
    const forceName = rawLine.slice(16, 28).trim();
    const tfId = parseInt(rawLine.slice(28, 30).trim(), 10);
    const tfName = rawLine.slice(30, 42).trim();
    const color = rawLine.slice(42, 54).trim();
    const shadow = rawLine.slice(54, 55).trim().toUpperCase() === 'Y';

    if (Number.isNaN(sideId) || Number.isNaN(forceId)) continue;

    if (!sides.has(sideId)) {
      sides.set(sideId, {
        sideId,
        sideName,
        color,
        defaultIdentity: inferDefaultIdentity(sideName, '', color),
      });
    }

    const forceKey = `${sideId}:${forceId}`;
    if (!forces.has(forceKey)) {
      forces.set(forceKey, {
        key: forceKey,
        sideId,
        sideName,
        forceId,
        forceName,
        color,
        shadow,
        defaultIdentity: inferDefaultIdentity(sideName, forceName, color),
      });
    }

    if (!Number.isNaN(tfId)) {
      const tfKey = `${sideId}:${forceId}:${tfId}`;
      taskForces.set(tfKey, { sideId, forceId, tfId, tfName });
    }
  }

  return {
    sides: Object.fromEntries(sides),
    forces: Object.fromEntries(forces),
    taskForces: Object.fromEntries(taskForces),
  };
}
