/**
 * Direct-fire event parsing (SD = Shot Direct, ID = Impact Direct, ED = Effect Direct)
 * for JCATS 258-char fixed-width datevent0000.dat records.
 */

export const DAMAGE_RANK = {
  NE: 0,
  SUS: 1,
  FP: 2,
  FRP: 2,
  MOB: 3,
  MFP: 4,
  MFR: 4,
  KK: 5,
};

export const DAMAGE_LABELS = {
  KK: 'Знищено (Catastrophic Kill)',
  MFP: 'Пошкоджено: втрата ходу та вогню (MFP)',
  MFR: 'Пошкоджено: втрата ходу та вогню (MFP)',
  MOB: 'Пошкоджено: втрата ходу (MOB)',
  FP: 'Пошкоджено: втрата вогневої здатності (FP)',
  FRP: 'Пошкоджено: втрата вогневої здатності (FP)',
  SUS: 'Подавлено вогнем (Suppressed)',
};

export function createDamageSummaryAccumulator() {
  const damage = new Map();
  let edCount = 0;

  return {
    get edCount() {
      return edCount;
    },
    processEd(clock, subtype, tgtId) {
      edCount++;
      const rank = DAMAGE_RANK[subtype] ?? 0;
      if (rank === 0) return;

      let drec = damage.get(tgtId);
      if (!drec) {
        drec = { worstCode: subtype, worstRank: rank, lastClock: clock, codes: new Set([subtype]) };
        damage.set(tgtId, drec);
      } else {
        drec.codes.add(subtype);
        drec.lastClock = clock;
        if (rank > drec.worstRank) {
          drec.worstCode = subtype;
          drec.worstRank = rank;
        }
      }
    },
    toSerializable() {
      const damageByTarget = {};
      for (const [tgtId, drec] of damage.entries()) {
        damageByTarget[tgtId] = {
          worstCode: drec.worstCode,
          label: DAMAGE_LABELS[drec.worstCode] || drec.worstCode,
          lastClock: Number(drec.lastClock.toFixed(2)),
          codes: [...drec.codes],
        };
      }
      return damageByTarget;
    },
  };
}

export function createDirectFireTimelineAccumulator(project) {
  const shotsBySeq = new Map();
  const fireEvents = [];
  const effectEvents = [];
  const damageByTarget = new Map();

  let sdCount = 0;
  let edNonNeCount = 0;

  function recordDamage(tgtId, clock, code, rank, label, lat = null, lon = null) {
    let arr = damageByTarget.get(tgtId);
    if (!arr) {
      arr = [];
      damageByTarget.set(tgtId, arr);
    }
    const prevRank = arr.length ? arr[arr.length - 1].rank : 0;
    if (rank > prevRank) {
      const entry = {
        t: Number(clock.toFixed(2)),
        code,
        rank,
        status: code === 'KK' ? '4' : ['MFP', 'MOB', 'FP'].includes(code) ? '3' : '0',
        label,
      };
      if (lat !== null && lon !== null) {
        entry.lat = lat;
        entry.lon = lon;
      }
      arr.push(entry);
    }
  }

  return {
    get sdCount() {
      return sdCount;
    },
    get edNonNeCount() {
      return edNonNeCount;
    },
    recordDamage,
    processSd(line, base) {
      sdCount++;
      const weapon = line.slice(82, 94).trim();
      const munition = line.slice(94, 106).trim();
      const fromPt = project(base.x, base.y);
      const rec = {
        t: Number(base.clock.toFixed(2)),
        kind: 'fire',
        code: 'SD',
        shotSeq: base.shotSeq,
        firerSide: base.side1,
        firerId: base.id1,
        firerName: base.name1,
        targetSide: base.side2,
        targetId: base.id2,
        targetName: base.name2,
        weapon,
        munition,
        fromLat: fromPt?.lat ?? null,
        fromLon: fromPt?.lon ?? null,
        toLat: null,
        toLon: null,
        hit: false,
      };
      shotsBySeq.set(base.shotSeq, rec);
      fireEvents.push(rec);
    },
    processId(base) {
      const toPt = project(base.x, base.y);
      const sd = shotsBySeq.get(base.shotSeq);
      if (sd && toPt) {
        sd.toLat = toPt.lat;
        sd.toLon = toPt.lon;
        if (base.subtype === 'HT') sd.hit = true;
      }
    },
    processEd(line, base) {
      const rank = DAMAGE_RANK[base.subtype] ?? 0;
      if (rank === 0) return;

      edNonNeCount++;
      const munition = line.slice(94, 106).trim();
      const toPt = project(base.x, base.y);
      const sd = shotsBySeq.get(base.shotSeq);
      const kind = base.subtype === 'KK' ? 'kill' : base.subtype === 'SUS' ? 'suppress' : 'damage';
      const label = DAMAGE_LABELS[base.subtype] || base.subtype;

      const effLat = toPt?.lat ?? sd?.toLat ?? null;
      const effLon = toPt?.lon ?? sd?.toLon ?? null;

      // Avoid flooding combatEvents with thousands of pure infantry suppression lines
      if (kind !== 'suppress' || base.subtype !== 'SUS') {
        effectEvents.push({
          t: Number(base.clock.toFixed(2)),
          kind,
          code: base.subtype,
          shotSeq: base.shotSeq,
          firerSide: base.side1,
          firerId: base.id1,
          firerName: base.name1,
          targetSide: base.side2,
          targetId: base.id2,
          targetName: base.name2,
          weapon: sd?.weapon || '',
          munition: munition || sd?.munition || '',
          fromLat: sd?.fromLat ?? null,
          fromLon: sd?.fromLon ?? null,
          toLat: effLat,
          toLon: effLon,
          label,
        });
      }

      recordDamage(base.id2, base.clock, base.subtype, rank, label, effLat, effLon);
    },
    finalize(extraCombatEvents = []) {
      const validFires = fireEvents.filter((f) => f.fromLat !== null && f.toLat !== null);
      const combatEvents = [...effectEvents, ...validFires, ...extraCombatEvents].sort(
        (a, b) => a.t - b.t || (a.kind === 'fire' || a.kind === 'arty_fire' ? -1 : 1)
      );
      combatEvents.forEach((e, idx) => {
        e.id = idx + 1;
      });
      return { combatEvents, damageByTarget };
    },
  };
}
