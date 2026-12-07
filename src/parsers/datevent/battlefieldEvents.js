/**
 * Indirect-fire (SA/IA/EA), Mount-Kill (MK), and Engineering Barriers / Minefields (BC)
 * parsers for JCATS v17.1 258-char fixed-width datevent0000.dat records.
 *
 * Verified column layout:
 *  - [0..3]   : Event code (SA, IA, EA, MK, BC)
 *  - [3..12]  : Sim clock in minutes
 *  - [12..17] : Shot sequence ID
 *  - [17..20] : Result / effect subtype (HE, DUD, SUS, FP, MOB, MFP, KK, PAS)
 *  - [20..22] : Actor side, [26..32] Actor unitId, [32..44] Actor name
 *  - [82..94] : Weapon name (or Barrier type for BC: AtStrip, ApStrip, Wire, Ditch, Foxhole, VehicleHole, Camouflage, Crater)
 *  - [94..106]: Munition name
 *  - [106..108]: Target side, [112..118] Target unitId, [118..130] Target name
 *  - [168..192]: Primary (x1, y1, z1) in km (%8.3f x 3) — aimpoint/impact/target/barrier center
 *  - [222..246]: Secondary (x2, y2, z2) (%8.3f x 3) — firer coords for SA/IA; (lengthM, widthM, angleRad) for BC
 *  - [246..254]: Barrier ID (BC) or rounds count (SA)
 */

import { DAMAGE_RANK, DAMAGE_LABELS } from './directFire.js';

export const BARRIER_META = {
  atstrip: { canonical: 'AtStrip', category: 'minefield', label: 'Протитанкове мінне поле', linear: true },
  apstrip: { canonical: 'ApStrip', category: 'minefield', label: 'Протипіхотне мінне поле', linear: true },
  wire: { canonical: 'Wire', category: 'obstacle', label: 'Колючий дріт / МПП', linear: true },
  ditch: { canonical: 'Ditch', category: 'obstacle', label: 'Протитанковий рів', linear: true },
  breach: { canonical: 'Breach', category: 'breach', label: 'Прохід у загородженні (Breach)', linear: true },
  clearlane: { canonical: 'ClearLane', category: 'breach', label: 'Прохід у мінному полі (ClearLane)', linear: true },
  vehiclehole: { canonical: 'VehicleHole', category: 'fortification', label: 'Окоп для техніки (капонір)', linear: false },
  vehiclefort: { canonical: 'VehicleFort', category: 'fortification', label: 'Укриття для техніки', linear: false },
  foxhole: { canonical: 'Foxhole', category: 'fortification', label: 'Стрілецький окоп', linear: false },
  sandbag: { canonical: 'Sandbag', category: 'fortification', label: 'Укріплення (мішки з піском)', linear: false },
  camouflage: { canonical: 'Camouflage', category: 'fortification', label: 'Маскувальна позиція', linear: false },
  rubble: { canonical: 'Rubble', category: 'obstacle', label: 'Завал / руїни', linear: false },
  crater: { canonical: 'Crater', category: 'crater', label: 'Вирва від розриву', linear: false },
};

function parseSecTriple(line) {
  if (line.length < 246) return null;
  const a = parseFloat(line.slice(222, 230));
  const b = parseFloat(line.slice(230, 238));
  const c = parseFloat(line.slice(238, 246));
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return { a, b, c: Number.isFinite(c) ? c : 0 };
}

export function createBattlefieldEventsAccumulator(project, recordDamage) {
  const artyBySeq = new Map();
  const mineSuppressBySeq = new Map();
  const artyFireEvents = [];
  const artyImpactEvents = [];
  const artyEffectEvents = [];
  const activeBreaches = new Map(); // unitId -> { t, side, id, name, act, x, y, lat, lon }
  const barriers = [];

  let saCount = 0;
  let iaCount = 0;
  let eaNonNeCount = 0;
  let emCount = 0;
  let breachCount = 0;
  let mkCount = 0;
  let bcCount = 0;

  return {
    get saCount() { return saCount; },
    get iaCount() { return iaCount; },
    get eaNonNeCount() { return eaNonNeCount; },
    get emCount() { return emCount; },
    get breachCount() { return breachCount; },
    get mkCount() { return mkCount; },
    get bcCount() { return bcCount; },

    processSa(line, clock) {
      const shotSeq = line.slice(12, 17).trim();
      const side1 = parseInt(line.slice(20, 22).trim(), 10);
      const id1 = line.slice(26, 32).trim();
      if (!id1 || Number.isNaN(side1)) return;

      const name1 = line.slice(32, 44).trim();
      const weapon = line.slice(82, 94).trim();
      const munition = line.slice(94, 106).trim();
      const tx = parseFloat(line.slice(168, 176));
      const ty = parseFloat(line.slice(176, 184));
      const sec = parseSecTriple(line);

      const toPt = project(tx, ty);
      const fromPt = sec ? project(sec.a, sec.b) : null;
      saCount++;

      const rec = {
        t: Number(clock.toFixed(2)),
        impactT: null,
        kind: 'arty_fire',
        code: 'SA',
        indirect: true,
        shotSeq,
        firerSide: side1,
        firerId: id1,
        firerName: name1,
        targetSide: null,
        targetId: '',
        targetName: '',
        weapon,
        munition,
        fromLat: fromPt?.lat ?? null,
        fromLon: fromPt?.lon ?? null,
        toLat: toPt?.lat ?? null,
        toLon: toPt?.lon ?? null,
        result: '',
        dud: false,
      };
      if (shotSeq) artyBySeq.set(shotSeq, rec);
      artyFireEvents.push(rec);
    },

    processIa(line, clock) {
      const shotSeq = line.slice(12, 17).trim();
      const subtype = line.slice(17, 20).trim(); // HE, DUD, ICM, SMK
      const side1 = parseInt(line.slice(20, 22).trim(), 10);
      const id1 = line.slice(26, 32).trim();
      if (!id1 || Number.isNaN(side1)) return;

      const name1 = line.slice(32, 44).trim();
      const munition = line.slice(94, 106).trim();
      const ix = parseFloat(line.slice(168, 176));
      const iy = parseFloat(line.slice(176, 184));
      const sec = parseSecTriple(line);

      const toPt = project(ix, iy);
      const fromPt = sec ? project(sec.a, sec.b) : null;
      iaCount++;

      const sa = shotSeq ? artyBySeq.get(shotSeq) : null;
      const tImp = Number(clock.toFixed(2));
      if (sa) {
        sa.impactT = tImp;
        sa.result = subtype;
        sa.dud = subtype === 'DUD';
        if (toPt) {
          sa.toLat = toPt.lat;
          sa.toLon = toPt.lon;
        }
        if (fromPt && sa.fromLat === null) {
          sa.fromLat = fromPt.lat;
          sa.fromLon = fromPt.lon;
        }
      }

      if (toPt) {
        const iaLabel =
          subtype === 'DUD'
            ? 'Нерозірваний снаряд (DUD)'
            : subtype === 'ATF'
              ? 'Дистанційне ПТ-мінування (FASCAM)'
              : subtype === 'APF'
                ? 'Дистанційне ПП-мінування (FASCAM)'
                : subtype === 'MCL'
                  ? 'Заряд розмінування (MICLIC)'
                  : `Арт. влучання (${munition || subtype || 'HE'})`;

        artyImpactEvents.push({
          t: tImp,
          launchT: sa?.t ?? tImp,
          kind: 'arty_impact',
          code: subtype || 'HE',
          indirect: true,
          dud: subtype === 'DUD',
          shotSeq,
          firerSide: side1,
          firerId: id1,
          firerName: name1,
          targetSide: null,
          targetId: '',
          targetName: '',
          weapon: sa?.weapon || '',
          munition: munition || sa?.munition || '',
          fromLat: fromPt?.lat ?? sa?.fromLat ?? null,
          fromLon: fromPt?.lon ?? sa?.fromLon ?? null,
          toLat: toPt.lat,
          toLon: toPt.lon,
          label: iaLabel,
        });
      }
    },

    processEa(line, base) {
      const rank = DAMAGE_RANK[base.subtype] ?? 0;
      if (rank === 0) return;

      eaNonNeCount++;
      const munition = line.slice(94, 106).trim();
      const toPt = project(base.x, base.y);
      const sa = base.shotSeq ? artyBySeq.get(base.shotSeq) : null;
      const kind = base.subtype === 'KK' ? 'kill' : base.subtype === 'SUS' ? 'suppress' : 'damage';
      const label = DAMAGE_LABELS[base.subtype] || base.subtype;

      // Keep Battle Log clean: record kills & structural damage (KK/MFP/MOB/FP) in combatEvents;
      // massive artillery suppression (thousands of SUS per salvo) still updates damageByTarget if needed.
      if (kind !== 'suppress') {
        artyEffectEvents.push({
          t: Number(base.clock.toFixed(2)),
          kind,
          code: base.subtype,
          indirect: true,
          shotSeq: base.shotSeq,
          firerSide: base.side1,
          firerId: base.id1,
          firerName: base.name1,
          targetSide: base.side2,
          targetId: base.id2,
          targetName: base.name2,
          weapon: sa?.weapon || 'ARTY',
          munition: munition || sa?.munition || '',
          fromLat: sa?.fromLat ?? null,
          fromLon: sa?.fromLon ?? null,
          toLat: toPt?.lat ?? sa?.toLat ?? null,
          toLon: toPt?.lon ?? sa?.toLon ?? null,
          label: `${label} (арт.)`,
        });
      }

      recordDamage(base.id2, base.clock, base.subtype, rank, label, toPt?.lat ?? null, toPt?.lon ?? null);
    },

    /**
     * Target-only casualty events where S* (firer) is blank:
     *  - EM  = Effect Minefield (mine detonation / kill / mobility kill)
     *  - CON = Controller Kill
     *  - EW  = Untreated Wound Kill
     */
    processTargetCasualty(evCode, line, clock) {
      const subtype = line.slice(17, 20).trim() || (evCode === 'EW' ? 'KK' : '');
      const rank = DAMAGE_RANK[subtype] ?? 0;
      if (rank === 0) return;

      const side2 = parseInt(line.slice(106, 108).trim(), 10);
      const id2 = line.slice(112, 118).trim();
      if (!id2 || Number.isNaN(side2)) return;

      const shotSeq = line.slice(12, 17).trim();
      const name2 = line.slice(118, 130).trim();
      const weapon = line.slice(82, 94).trim() || (evCode === 'EM' ? 'MINEFIELD' : evCode);
      const munition = line.slice(94, 106).trim();
      const tx = parseFloat(line.slice(168, 176));
      const ty = parseFloat(line.slice(176, 184));
      const toPt = project(tx, ty);

      if (evCode === 'EM') emCount++;
      const kind = subtype === 'KK' ? 'kill' : subtype === 'SUS' ? 'suppress' : 'damage';
      const baseLabel = DAMAGE_LABELS[subtype] || subtype;
      const srcTag = evCode === 'EM' ? (munition || 'міна') : evCode === 'EW' ? 'поранення' : 'контролер';
      const firerDisplay = evCode === 'EM' ? 'Мінне поле' : evCode === 'EW' ? 'Поранення (EW)' : 'Контролер (CON)';

      if (evCode === 'EM' && kind === 'suppress') {
        const tVal = Number(clock.toFixed(2));
        const key = shotSeq || String(tVal);
        const existing = mineSuppressBySeq.get(key);
        if (existing) {
          existing.affectedCount++;
          existing.label = `Підрив на ${existing.munition || 'міні'} (подавлено: ${existing.affectedCount})`;
        } else {
          const rec = {
            t: tVal,
            kind: 'suppress',
            code: subtype,
            mine: true,
            indirect: true,
            shotSeq,
            firerSide: 0,
            firerId: '',
            firerName: firerDisplay,
            targetSide: side2,
            targetId: id2,
            targetName: name2,
            affectedCount: 1,
            weapon,
            munition,
            fromLat: null,
            fromLon: null,
            toLat: toPt?.lat ?? null,
            toLon: toPt?.lon ?? null,
            label: `Підрив на ${munition || 'міні'} (подавлено)`,
          };
          mineSuppressBySeq.set(key, rec);
          artyEffectEvents.push(rec);
        }
      } else if (kind !== 'suppress') {
        artyEffectEvents.push({
          t: Number(clock.toFixed(2)),
          kind,
          code: subtype,
          mine: evCode === 'EM',
          indirect: true,
          shotSeq,
          firerSide: 0,
          firerId: '',
          firerName: firerDisplay,
          targetSide: side2,
          targetId: id2,
          targetName: name2,
          weapon,
          munition,
          fromLat: null,
          fromLon: null,
          toLat: toPt?.lat ?? null,
          toLon: toPt?.lon ?? null,
          label: `${baseLabel} (${srcTag})`,
        });
      }

      recordDamage(id2, clock, subtype, rank, `${baseLabel} (${srcTag})`, toPt?.lat ?? null, toPt?.lon ?? null);
    },

    /**
     * Movement Activity Start/End (MAS / MAE) for minefield lane clearing (CL),
     * obstacle breaching (BL), and charge detonation (DT).
     */
    processMas(line, clock) {
      const act = line.slice(82, 94).trim().toUpperCase();
      if (act !== 'CL' && act !== 'BL' && act !== 'DT') return;
      const side1 = parseInt(line.slice(20, 22).trim(), 10);
      const id1 = line.slice(26, 32).trim();
      if (!id1 || Number.isNaN(side1)) return;

      const x = parseFloat(line.slice(168, 176));
      const y = parseFloat(line.slice(176, 184));
      const pt = project(x, y);
      if (!pt) return;

      activeBreaches.set(`${id1}:${act}`, {
        t: Number(clock.toFixed(2)),
        side1,
        id1,
        name1: line.slice(32, 44).trim(),
        act,
        x,
        y,
        lat: pt.lat,
        lon: pt.lon,
      });
    },

    processMae(line, clock) {
      const act = line.slice(82, 94).trim().toUpperCase();
      if (act !== 'CL' && act !== 'BL' && act !== 'DT') return;
      const side1 = parseInt(line.slice(20, 22).trim(), 10);
      const id1 = line.slice(26, 32).trim();
      if (!id1 || Number.isNaN(side1)) return;

      const x = parseFloat(line.slice(168, 176));
      const y = parseFloat(line.slice(176, 184));
      const endPt = project(x, y);
      if (!endPt) return;

      const key = `${id1}:${act}`;
      const start = activeBreaches.get(key);
      activeBreaches.delete(key);

      const tEnd = Number(clock.toFixed(2));
      const lengthM = start ? Math.round(Math.hypot(x - start.x, y - start.y) * 1000) : 0;
      const actLabel =
        act === 'CL'
          ? 'Прохід у мінному полі'
          : act === 'BL'
            ? 'Прохід у загородженні'
            : 'Підрив заряду розмінування';

      breachCount++;

      // Emit full-length cleared corridor starting from MAS (`start.t`) and completing at MAE (`tEnd`)
      if (start && lengthM >= 2) {
        barriers.push({
          id: `cl_${id1}_${breachCount}`,
          t: start.t,
          tDone: tEnd,
          type: 'ClearLane',
          category: 'breach',
          label: `${actLabel} (${lengthM} м)`,
          lat: Number(((start.lat + endPt.lat) / 2).toFixed(6)),
          lon: Number(((start.lon + endPt.lon) / 2).toFixed(6)),
          lat1: Number(start.lat.toFixed(6)),
          lon1: Number(start.lon.toFixed(6)),
          lat2: Number(endPt.lat.toFixed(6)),
          lon2: Number(endPt.lon.toFixed(6)),
          lengthM,
          widthM: 4,
        });
      }

      artyEffectEvents.push({
        t: tEnd,
        kind: 'breach',
        code: act,
        indirect: false,
        shotSeq: '',
        firerSide: side1,
        firerId: id1,
        firerName: start?.name1 || line.slice(32, 44).trim(),
        targetSide: null,
        targetId: '',
        targetName: '',
        weapon: act,
        munition: lengthM > 0 ? `${lengthM} м` : '',
        fromLat: start?.lat ?? null,
        fromLon: start?.lon ?? null,
        toLat: endPt.lat,
        toLon: endPt.lon,
        label: lengthM > 0 ? `${actLabel} (${lengthM} м)` : actLabel,
      });
    },

    processMk(base) {
      mkCount++;
      const toPt = project(base.x, base.y);
      recordDamage(
        base.id2,
        base.clock,
        'KK',
        DAMAGE_RANK.KK,
        'Знищено у техніці (Mount Kill)',
        toPt?.lat ?? null,
        toPt?.lon ?? null
      );
    },

    processBc(line, clock) {
      const barrierType = line.slice(82, 106).trim();
      if (!barrierType) return;
      const cx = parseFloat(line.slice(168, 176));
      const cy = parseFloat(line.slice(176, 184));
      const center = project(cx, cy);
      if (!center) return;

      const sec = parseSecTriple(line);
      const lengthM = sec ? Number(sec.a.toFixed(1)) : 1;
      const widthM = sec ? Number(sec.b.toFixed(1)) : 1;
      const angleRad = sec ? sec.c : 0;
      const barrierId = line.length >= 254 ? line.slice(246, 254).trim() : '';

      const meta = BARRIER_META[barrierType.toLowerCase()] || {
        canonical: barrierType,
        category: 'obstacle',
        label: barrierType,
        linear: lengthM > widthM * 1.5,
      };
      const rec = {
        id: barrierId || `bc_${bcCount + 1}`,
        t: Number(clock.toFixed(2)),
        type: meta.canonical || barrierType,
        category: meta.category,
        label: meta.label,
        lat: Number(center.lat.toFixed(6)),
        lon: Number(center.lon.toFixed(6)),
        lengthM,
        widthM,
        ...(meta.canonical === 'ClearLane' && lengthM < 2 ? { stub: true } : {}),
      };

      if (meta.linear && (lengthM > 1 || meta.canonical === 'ClearLane')) {
        const lenKm = Math.max(lengthM, 2) / 2000;
        const dx = Math.cos(angleRad) * lenKm;
        const dy = Math.sin(angleRad) * lenKm;
        const p1 = project(cx - dx, cy - dy);
        const p2 = project(cx + dx, cy + dy);
        if (p1 && p2) {
          rec.lat1 = Number(p1.lat.toFixed(6));
          rec.lon1 = Number(p1.lon.toFixed(6));
          rec.lat2 = Number(p2.lat.toFixed(6));
          rec.lon2 = Number(p2.lon.toFixed(6));
        }
      }

      bcCount++;
      barriers.push(rec);
    },

    finalize() {
      const validFires = artyFireEvents.filter((f) => f.fromLat !== null && f.toLat !== null);
      return {
        artyEvents: [...validFires, ...artyImpactEvents, ...artyEffectEvents],
        barriers,
      };
    },
  };
}
