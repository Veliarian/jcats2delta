/**
 * Border-guard (ДПСУ) / police aggregated-unit classification tests.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ms from 'milsymbol';

import { createMappingResolver } from '../src/symbology/defaultMappings.js';
import { classifyBorderUnit, normalizeExerciseType } from '../src/symbology/exerciseProfile.js';
import { getEchelonTier, synthesizeAggregatedCoords, inferHigherFormations } from '../src/parsers/echelonHelper.js';
import { parseFplan } from '../src/parsers/fplan.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REAL_FPLAN = path.resolve(__dirname, '../../scenario/DPSU_16-20.11.2026.fplan');

const unit = (unitType, symbol, extra = {}) => ({
  platClass: 830,
  unitType,
  symbol,
  mappingKey: `830|${unitType}|${symbol}`,
  forceName: 'BORDERGUARD',
  sideName: 'BORDERGUARD',
  ...extra,
});

export function runBorderTests() {
  assert.equal(normalizeExerciseType('BORDER'), 'border');
  assert.equal(normalizeExerciseType('???'), 'auto');

  const auto = createMappingResolver({}, { exerciseType: 'auto' });
  const army = createMappingResolver({}, { exerciseType: 'army' });
  const border = createMappingResolver({}, { exerciseType: 'border' });

  // Border posts / commandant offices / territorial management
  const zastava = unit('10 prykzas BILOPILLYA', 'BLUE INF UNITS\\PLT INF');
  const rZ = auto(zastava);
  assert.equal(rZ.sidc.slice(10, 16), '200200');
  assert.equal(rZ.sidc.slice(8, 10), '14');
  assert.match(rZ.label, /Прикордонна застава/);
  assert.equal(rZ.source, 'default');

  const prykk = auto(unit('2 prykk MYROPILLYA', 'BLUE INF UNITS\\HQ PLT INF'));
  assert.equal(prykk.sidc.slice(10, 16), '200200');
  assert.equal(prykk.sidc.slice(8, 10), '16');
  assert.equal(prykk.sidc[7], '2', 'HQ flag expected for commandant office');

  const prykz = auto(unit('4 PRYKZ', 'BLUE INF UNITS\\CO INF'));
  assert.equal(prykz.sidc.slice(10, 16), '200200');
  assert.equal(prykz.sidc.slice(8, 10), '16');
  assert.match(prykz.label, /Прикордонний загін/);

  const terUpr = auto(unit('1 SEC TER UPR', 'BLUE INF UNITS\\SQD INF'));
  assert.equal(terUpr.sidc.slice(10, 16), '200200');
  assert.equal(terUpr.sidc.slice(8, 10), '12');

  // Police
  const police = auto(unit('1 CO POLICE', 'CIVILIAN\\POLICE COY'));
  assert.equal(police.sidc.slice(10, 16), '200700');
  assert.equal(police.sidc.slice(8, 10), '15');
  const policeSec = auto(unit('1 SEC POLICE', 'BLUE MECH UNITS\\SEC MECH BMP'));
  assert.equal(policeSec.sidc.slice(10, 16), '200700');

  // Army units under the border side stay armed forces — in every mode
  for (const resolve of [auto, border, army]) {
    for (const u of [
      unit('72 BRG', 'BLUE MECH UNITS\\BDE MECH'),
      unit('1 BTN 72 OMBR', 'BLUEFOR UNITS\\MECH BN'),
      unit('1 MECH CO BLUE', 'BLUE MECH UNITS\\CO MECH BMP'),
      unit('PKShR_SUMY', 'BLUE MECH UNITS\\BN MECH'),
      unit('Command SUMY', 'BLUE SBCT UNITS\\STAFF BN SBCT'),
    ]) {
      const r = resolve(u);
      assert.notEqual(r.sidc.slice(10, 16), '200200', `${u.unitType} must not be border`);
      assert.notEqual(r.sidc.slice(10, 16), '200700', `${u.unitType} must not be police`);
    }
  }

  // Plain infantry sections stay infantry in every mode (user decision: inf-NN is just infantry)
  for (const resolve of [auto, border, army]) {
    const r = resolve(unit('inf-10', 'BLUE INF UNITS\\SEC INF'));
    assert.equal(r.sidc.slice(10, 16), '121100');
    assert.equal(r.sidc.slice(8, 10), '12');
  }

  // 'army' mode disables border detection entirely
  assert.notEqual(army(zastava).sidc.slice(10, 16), '200200');

  // 'border' mode widens detection to generic units of a BORDER-named force only
  const generic = unit('GROUP X', 'BLUE INF UNITS\\SEC INF');
  assert.equal(auto(generic).sidc.slice(10, 16), '121100');
  assert.equal(border(generic).sidc.slice(10, 16), '200200');
  assert.equal(border(unit('GROUP X', 'BLUE INF UNITS\\SEC INF', { forceName: 'ShadowForce', sideName: 'BLUE' })).sidc.slice(10, 16), '121100');

  // Non-aggregated entities are never reclassified
  assert.equal(classifyBorderUnit({ platClass: 400, unitType: 'prykzas' }, 'border'), null);

  // Echelon tier filter keeps working for border units
  assert.equal(getEchelonTier(rZ.sidc), '14');
  assert.equal(getEchelonTier(prykz.sidc), '16');

  // Cross-force & still-aggregated subordinate synthesis
  const synthEnts = [
    {
      sideId: 1, forceId: 4, unitId: '49589', isAggregated: true, hasCoords: false, alive: 0,
      platClass: 830, unitType: '105 PRYKZ', symbol: 'BLUE INF UNITS\\CO INF',
      mappingKey: '830|105 PRYKZ|BLUE INF UNITS\\CO INF', forceName: 'GR_PR_ON_1', sideName: 'BORDERGUARD',
    },
    {
      sideId: 1, forceId: 8, unitId: '49590', isAggregated: true, hasCoords: false, alive: 0,
      platClass: 830, unitType: '1 PL', symbol: 'BLUE INF UNITS\\PLT INF',
      mappingKey: '830|1 PL|BLUE INF UNITS\\PLT INF', forceName: 'GR_P_2', sideName: 'BORDERGUARD',
    },
    {
      sideId: 1, forceId: 8, unitId: '49594', isAggregated: false, hasCoords: true, alive: 1,
      lat: 51.5, lon: 34.2, elevM: 150, platClass: 400, unitType: 'RIFLEMAN AK-74',
    },
    {
      sideId: 1, forceId: 2, unitId: '59822', isAggregated: true, hasCoords: false, alive: 0,
      platClass: 830, unitType: '91 BRG', symbol: 'BLUE MECH UNITS\\BDE MECH',
      mappingKey: '830|91 BRG|BLUE MECH UNITS\\BDE MECH', forceName: 'BORDERGUARD', sideName: 'BORDERGUARD',
    },
    {
      sideId: 1, forceId: 2, unitId: '59823', isAggregated: true, hasCoords: true, alive: 30,
      lat: 50.95, lon: 34.8, elevM: 140, platClass: 830, unitType: '1 BTN 91 OMBR', symbol: 'BLUEFOR UNITS\\MECH BN',
      mappingKey: '830|1 BTN 91 OMBR|BLUEFOR UNITS\\MECH BN', forceName: 'BORDERGUARD', sideName: 'BORDERGUARD',
    },
  ];
  const synth = synthesizeAggregatedCoords(synthEnts, auto);
  assert.ok(synth.has('49589'), '105 PRYKZ must synthesize coords across forces');
  assert.ok(synth.has('49590'), '1 PL must synthesize coords');
  assert.ok(synth.has('59822'), '91 BRG must synthesize coords from aggregated 1 BTN 91 OMBR');

  // Higher-formation chain inference for map labels
  const chainEnts = [
    {
      sideId: 1, forceId: 2, unitId: '42312', isAggregated: true, hasCoords: true, alive: 327,
      platClass: 830, unitType: '3 BTN 72 OMBR', symbol: 'BLUEFOR UNITS\\MECH BN',
      mappingKey: '830|3 BTN 72 OMBR|BLUEFOR UNITS\\MECH BN', forceName: 'BORDERGUARD', sideName: 'BORDERGUARD',
    },
    {
      sideId: 1, forceId: 2, unitId: '44340', isAggregated: true, hasCoords: true, alive: 1,
      platClass: 830, unitType: 'ZONE SEC TER UPR GLUHIV', symbol: 'BLUE MECH UNITS\\PLT MECH BMP',
      mappingKey: '830|ZONE SEC TER UPR GLUHIV|BLUE MECH UNITS\\PLT MECH BMP', forceName: 'BORDERGUARD', sideName: 'BORDERGUARD',
    },
    {
      sideId: 1, forceId: 2, unitId: '44425', isAggregated: true, hasCoords: true, alive: 5,
      platClass: 830, unitType: '1 CO POLICE', symbol: 'CIVILIAN\\POLICE COY',
      mappingKey: '830|1 CO POLICE|CIVILIAN\\POLICE COY', forceName: 'BORDERGUARD', sideName: 'BORDERGUARD',
    },
    {
      sideId: 1, forceId: 7, unitId: '44426', isAggregated: true, hasCoords: false, alive: 0,
      platClass: 830, unitType: '1 PL POLICE', symbol: 'CIVILIAN\\POLICE PLT',
      mappingKey: '830|1 PL POLICE|CIVILIAN\\POLICE PLT', forceName: 'GR_P_1', sideName: 'BORDERGUARD',
    },
    {
      sideId: 1, forceId: 7, unitId: '44429', isAggregated: true, hasCoords: true, alive: 10,
      platClass: 830, unitType: '1 SEC POLICE', symbol: 'BLUE MECH UNITS\\SEC MECH BMP',
      mappingKey: '830|1 SEC POLICE|BLUE MECH UNITS\\SEC MECH BMP', forceName: 'GR_P_1', sideName: 'BORDERGUARD',
    },
    ...synthEnts,
    {
      sideId: 1, forceId: 8, unitId: '49593', isAggregated: true, hasCoords: false, alive: 0,
      platClass: 830, unitType: '1 SEC', symbol: 'BLUE INF UNITS\\SEC INF',
      mappingKey: '830|1 SEC|BLUE INF UNITS\\SEC INF', forceName: 'GR_P_2', sideName: 'BORDERGUARD',
    },
  ];
  const higher = inferHigherFormations(chainEnts, auto);
  assert.equal(higher.get('49590'), '105 PRYKZ');
  assert.equal(higher.get('49593'), '1 PL · 105 PRYKZ');
  assert.equal(higher.get('44426'), '1 CO POLICE');
  assert.equal(higher.get('44429'), '1 PL POLICE · 1 CO POLICE');
  assert.equal(higher.get('44340') || '', '', 'Distant 3 BTN 72 OMBR must not pollute ZONE SEC TER UPR GLUHIV');

  // Symbol must actually render in milsymbol (APP-6D Law Enforcement entity)
  const svg = new ms.Symbol(rZ.sidc, { size: 30 }).asSVG();
  assert.ok(svg.includes('<svg'));

  // Real .fplan hierarchy parsing (4 PRYKZ -> 1 PL (49773) -> 1 SEC (49774))
  if (fs.existsSync(REAL_FPLAN)) {
    const fplan = parseFplan(fs.readFileSync(REAL_FPLAN));
    assert.equal(fplan.unitCount, 1010);
    assert.equal(fplan.higherFormationByUnitId.get('49773'), '4 PRYKZ');
    assert.equal(fplan.higherFormationByUnitId.get('49774'), '1 PL · 4 PRYKZ');
    assert.equal(fplan.higherFormationByUnitId.get('49590'), '105 PRYKZ');
    assert.equal(fplan.higherFormationByUnitId.get('44426'), '1 CO POLICE');

    const fplanSynth = synthesizeAggregatedCoords(
      [
        {
          sideId: 1, forceId: 4, unitId: '40900', isAggregated: true, hasCoords: false, alive: 0,
          platClass: 830, unitType: '4 PRYKZ', symbol: 'BLUE INF UNITS\\CO INF',
          mappingKey: '830|4 PRYKZ|BLUE INF UNITS\\CO INF', forceName: 'GR_PR_ON_1', sideName: 'BORDERGUARD',
        },
        {
          sideId: 1, forceId: 7, unitId: '49773', isAggregated: true, hasCoords: false, alive: 0,
          platClass: 830, unitType: '1 PL', symbol: 'BLUE INF UNITS\\PLT INF',
          mappingKey: '830|1 PL|BLUE INF UNITS\\PLT INF', forceName: 'GR_P_1', sideName: 'BORDERGUARD',
        },
        {
          sideId: 1, forceId: 7, unitId: '49774', isAggregated: false, hasCoords: true, alive: 1,
          lat: 51.5, lon: 34.2, elevM: 150, platClass: 400, unitType: 'RIFLEMAN AK-74',
        },
      ],
      auto,
      { fplan }
    );
    assert.ok(fplanSynth.has('40900'), '4 PRYKZ must synthesize coords from 1 PL (49773) via .fplan');
  }

  console.log('✓ [border.test.js] ДПСУ / police classification, army exclusion & mode switch verified');
}
