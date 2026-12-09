/**
 * Parser for JCATS v17.1 binary `.fplan` Force Plan / Force Organization files.
 * Extracts exact `unitId -> parentUnitId` hierarchy from `Type: UnitDeclarationData;`
 * blocks so disaggregated 830 formations get 100% accurate parent-child links.
 */

const UNIT_TAG = Buffer.from('Type: UnitDeclarationData;');
const END_TAG = Buffer.from('\x04\x00\x00\x00end;');

export function parseFplan(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const byInternalId = new Map();
  const unitsById = new Map();

  let pos = 0;
  while ((pos = buf.indexOf(UNIT_TAG, pos)) !== -1) {
    const nl = buf.indexOf(0x0a, pos);
    if (nl === -1) break;
    let p = nl + 1;
    if (p + 4 > buf.length) break;

    const nameLen = buf.readUInt32LE(p);
    p += 4;
    if (nameLen > 512 || p + nameLen > buf.length) {
      pos = nl + 1;
      continue;
    }
    const name = buf.subarray(p, p + nameLen).toString('utf8').trim();
    p += nameLen;

    const nextUnit = buf.indexOf(UNIT_TAG, p);
    const limit = nextUnit === -1 ? buf.length : nextUnit;

    let e = p;
    outer: while ((e = buf.indexOf(END_TAG, e)) !== -1 && e < limit) {
      const base = e + END_TAG.length;
      for (const shift of [0, 4]) {
        if (base + shift + 4 > limit) continue;
        const flen = buf.readUInt32LE(base + shift);
        if (flen > 64 || base + shift + 4 + flen + 24 > limit) continue;

        const fbuf = buf.subarray(base + shift + 4, base + shift + 4 + flen);
        const isAscii = fbuf.every((b) => b >= 32 && b < 127);
        if (!isAscii) continue;

        const a = base + shift + 4 + flen;
        const m1 = buf.readInt32LE(a + 12);
        const m2 = buf.readInt32LE(a + 16);
        const v1 = buf.readUInt32LE(a + 20);
        const uid = buf.readUInt32LE(a + 4);

        if (m1 === -1 && m2 === -1 && (v1 === 1 || v1 === 0) && uid > 0) {
          const intId = buf.readUInt32LE(a);
          const parInt = buf.readInt32LE(a + 8);
          const force = fbuf.toString('utf8').trim();
          const rec = {
            unitId: String(uid),
            internalId: intId,
            parentInternalId: parInt >= 0 ? parInt : null,
            parentUnitId: null,
            name,
            force,
          };
          byInternalId.set(intId, rec);
          unitsById.set(rec.unitId, rec);
          break outer;
        }
      }
      e += END_TAG.length;
    }

    pos = nl + 1;
  }

  const parentByUnitId = new Map();
  let linkedCount = 0;
  for (const rec of unitsById.values()) {
    if (rec.parentInternalId !== null) {
      const parent = byInternalId.get(rec.parentInternalId);
      if (parent && parent.unitId !== rec.unitId) {
        rec.parentUnitId = parent.unitId;
        parentByUnitId.set(rec.unitId, parent.unitId);
        linkedCount++;
      }
    }
  }

  const higherFormationByUnitId = new Map();
  for (const rec of unitsById.values()) {
    const ancestors = [];
    const seen = new Set([rec.unitId]);
    let cur = rec.parentUnitId;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const p = unitsById.get(cur);
      if (!p) break;
      if (p.name && p.name.toLowerCase() !== rec.name.toLowerCase()) {
        ancestors.push(p.name);
      }
      cur = p.parentUnitId;
    }
    if (ancestors.length === 1) {
      higherFormationByUnitId.set(rec.unitId, ancestors[0]);
    } else if (ancestors.length >= 2) {
      const immediate = ancestors[0];
      const top = ancestors[ancestors.length - 1];
      higherFormationByUnitId.set(rec.unitId, immediate === top ? top : `${immediate} · ${top}`);
    }
  }

  return {
    unitCount: unitsById.size,
    linkedCount,
    unitsById,
    parentByUnitId,
    higherFormationByUnitId,
  };
}
