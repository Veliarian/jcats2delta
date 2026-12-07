/**
 * Loads the APP-6D symbology catalog from local `milstd` JSON files
 * and merges verified DELTA Monitor custom extensions (from DELTA OBJECTS.pdf).
 */

import fs from 'node:fs';
import path from 'node:path';

const SYMBOL_SET_FILES = [
  ['01', 'APP6-D 01 air.json'],
  ['10', 'APP6-D 10 land-unit.json'],
  ['15', 'APP6-D 15 land-equipment.json'],
  ['20', 'APP6-D 20 land-installation.json'],
  ['25', 'APP6-D 25 control-measure.json'],
  ['27', 'APP6-D 27 dismounted-individual.json'],
  ['30', 'APP6-D 30 sea-surface.json'],
  ['35', 'APP6-D 35 sea-subsurface.json'],
];

const DELTA_CUSTOM_EXTENSIONS = {
  '10': [
    { code: '129800', label: '[DELTA] Machine Gun Unit — Кулеметний підрозділ', remarks: 'DELTA custom' },
    { code: '129900', label: '[DELTA] Grenade Launcher Unit — Гранатометний підрозділ', remarks: 'DELTA custom' },
    { code: '129600', label: '[DELTA] Unmanned Ground Vehicles Unit — Підрозділ НРК', remarks: 'DELTA custom' },
  ],
  '15': [
    { code: '201600', label: '[DELTA] UAV Take-off Point (Fixed-Wing) — Точка зльоту БпЛА', remarks: 'DELTA custom' },
    { code: '201700', label: '[DELTA] VT-UAV Take-off Point — Точка зльоту коптера', remarks: 'DELTA custom' },
  ],
  '27': [
    { code: '110299', label: '[DELTA] Unmanned Systems Pilot — Пілот БПС', remarks: 'DELTA custom' },
  ],
};

const UA_SYNONYMS = {
  '01': {
    '110100': 'літак авіація',
    '110200': 'вертоліт гелікоптер мі-8 мі-24',
    '110300': 'бпла дрон літаковий лелека орлан',
    '110400': 'коптер дрон квадрокоптер fpv mavic dji',
  },
  '10': {
    '111000': 'звʼязок зв\'язок',
    '120400': 'протитанковий птрк',
    '120500': 'танковий бронетанковий',
    '121100': 'піхота піхотний стрілецький',
    '121102': 'механізований бмп',
    '121104': 'моторизований мотострілецький бтр',
    '121300': 'розвідка розвідувальний',
    '121500': 'снайпер снайперський',
    '122000': 'бпла дрон бпс',
    '130100': 'ппо зенітний пзрк',
    '130300': 'артилерія артилерійський',
    '130301': 'сау самохідна артилерія',
    '130800': 'міномет мінометний',
    '140700': 'інженер сапер інженерний',
    '160600': 'забезпечення тил логістика css',
    '161300': 'медичний медик санчастина',
    '163400': 'постачання підвіз мтз',
  },
  '15': {
    '110801': 'спг безвідкатна гармата',
    '110902': 'сау гаубиця 122мм 2с1 гвоздика',
    '110903': 'сау гаубиця 152мм 2с3 2с5 гіацинт акація',
    '111100': 'пзрк ігла стінгер ппо',
    '111202': 'птрк метис конкурс стугна 9п148',
    '111402': 'міномет 82мм 2б14',
    '111403': 'міномет 120мм 2с12 сані',
    '111602': 'рсзв град бм-21 ураган',
    '120101': 'бмп ббм брм бойова машина піхоти',
    '120102': 'кшм командно-штабна р-149',
    '120103': 'бтр бронетранспортер',
    '120110': 'брдм бронеавтомобіль',
    '120203': 'танк т-80 т-72 т-64',
    '130100': 'мостоукладач мту-72 міст',
    '130200': 'міст тмм-3',
    '130801': 'землерийна пзм-2 екскаватор',
    '130902': 'розмінування ур-77 кмт трал',
    '131002': 'мінний загороджувач гмз-3',
    '131200': 'імр інженерна машина розгородження',
    '140800': 'вантажівка камаз краз урал газ-66',
    '140900': 'паливозаправник автоцистерна пмм',
    '141200': 'ремонтна мто трм евакуатор',
    '210200': 'протипіхотна міна',
    '210300': 'протитанкова міна',
  },
  '27': {
    '110101': 'піхотинець стрілець ак-74',
    '110201': 'сапер інженер розмінування',
    '110209': 'снайпер свд',
    '110306': 'легкий кулемет рпк',
    '110307': 'середній кулемет пкм',
    '110308': 'важкий кулемет нсв 12.7 дшк',
    '110312': 'гранатомет агс-17 mk-19',
    '110316': 'гранатометник рпг протитанковий',
  },
};

export function loadMilstdCatalog(milstdJsonDir) {
  const catalog = {};

  for (const [code, file] of SYMBOL_SET_FILES) {
    const fullPath = path.join(milstdJsonDir, file);
    if (!fs.existsSync(fullPath)) continue;
    const raw = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
    const uaMap = UA_SYNONYMS[code] || {};
    catalog[code] = {
      symbolset: code,
      name: raw.name || code,
      mainIcons: (raw['main icon'] || []).map((item) => {
        const base = [item.entity, item['entity type'], item['entity subtype']].filter(Boolean).join(' — ');
        const ua = uaMap[item.code];
        return {
          code: item.code,
          label: ua ? `${base} (${ua})` : base,
          remarks: item.remarks || '',
        };
      }),
      mod1: (raw['modifier 1'] || []).map((m) => ({ code: m.code, label: m.modifier || m.code })),
      mod2: (raw['modifier 2'] || []).map((m) => ({ code: m.code, label: m.modifier || m.code })),
    };
  }

  for (const [ss, extras] of Object.entries(DELTA_CUSTOM_EXTENSIONS)) {
    if (!catalog[ss]) continue;
    for (const item of extras) {
      if (!catalog[ss].mainIcons.some((x) => x.code === item.code)) {
        catalog[ss].mainIcons.push(item);
      }
    }
  }

  return catalog;
}
