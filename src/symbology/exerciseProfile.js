/**
 * Exercise-type profile: detects border-guard (ДПСУ) and police aggregated units so they are
 * rendered with APP-6D "Law Enforcement" entities instead of army infantry / mechanized symbols.
 *
 * Modes:
 *  - 'auto'   (default) classify each unit by its own unitType (застава / комендатура / TER UPR / POLICE ...)
 *  - 'army'   never classify as border/police (pure armed-forces behaviour)
 *  - 'border' same as 'auto' + units from forces/sides named BORDER / DPSU / ДПСУ that are not army-like
 *             (BRG/OMBR/BTN/MECH/...) and not plain infantry sections (inf-NN) are treated as border units
 */

export const EXERCISE_TYPES = ['auto', 'army', 'border'];

export function normalizeExerciseType(value) {
  const s = String(value || '').toLowerCase();
  return EXERCISE_TYPES.includes(s) ? s : 'auto';
}

// NB: JS \b is ASCII-only, so Cyrillic keywords are matched without word boundaries.
const BORDER_UNIT_RE = /(?:^|[^A-Z0-9])(?:PRYK[ZK]|TER[ _-]?UPR|BORDER|DPSU)|ДПСУ|ПРИКОРД|ЗАСТАВ|КОМЕНДАТУР/i;
const BORDER_FORCE_RE = /BORDER|DPSU|ДПСУ|ПРИКОРД/i;
const POLICE_RE = /(?:^|[^A-Z0-9])POLICE(?:[^A-Z0-9]|$)|ПОЛІЦ/i;
const ARMY_LIKE_RE =
  /(?:^|[^A-Z0-9])(?:BRG|BDE|OMBR|BTN|BN|MECH|PKSHR|MOTO|ARM|ARTY|TANK|COMMAND|STAFF)(?:[^A-Z0-9]|$)/i;
const INF_SECTION_RE = /^\s*inf[-_ ]/i;

const ENTITY_BORDER_PATROL = '200200';
const ENTITY_POLICE = '200700';

const ECHELON_LABELS = {
  18: 'бригада / загін',
  16: 'батальйон / відділ',
  15: 'рота',
  14: 'взвод',
  12: 'відділення',
};

function detectEchelon(entity, kind) {
  const unitType = (entity.unitType || '').toUpperCase();
  const symbolTail = String(entity.symbol || '')
    .toUpperCase()
    .split('\\')
    .pop();

  const fromText = (txt) => {
    if (/\b(BDE|BRG)\b/.test(txt)) return '18';
    if (/\bBN\b|\bBTN\b/.test(txt)) return '16';
    if (/\b(CO|COY)\b/.test(txt)) return '15';
    if (/\b(PLT|PL)\b/.test(txt)) return '14';
    if (/\b(SEC|SQD)\b/.test(txt)) return '12';
    return null;
  };

  if (/\bPRYKZ\b/.test(unitType)) return '16';
  if (/\bPRYKK\b|КОМЕНДАТУР/.test(unitType)) return '16';

  const ech = fromText(symbolTail) || fromText(unitType);
  if (ech) return ech;
  if (kind === 'police') return '14';
  return '15'; // застава ≈ рота
}

function buildLabel(entity, kind, ech) {
  const unitType = (entity.unitType || '').toUpperCase();
  const echLabel = ECHELON_LABELS[Number(ech)] || '';
  let base;
  if (kind === 'police') base = 'Поліція';
  else if (/\bPRYKZ\b/.test(unitType)) base = 'Прикордонний загін';
  else if (/PRYKZAS|ЗАСТАВ/.test(unitType)) base = 'Прикордонна застава';
  else if (/PRYKK|КОМЕНДАТУР/.test(unitType)) base = 'Прикордонна комендатура / штаб';
  else if (/TER[ _-]?UPR/.test(unitType)) base = 'Територіальне управління ДПСУ';
  else base = 'Прикордонний підрозділ';
  return echLabel ? `${base} (${echLabel})` : base;
}

/**
 * Returns `{ sidc, label, kind }` when the aggregated unit is border guard / police, otherwise null.
 */
export function classifyBorderUnit(entity, exerciseType = 'auto') {
  const mode = normalizeExerciseType(exerciseType);
  if (mode === 'army' || entity?.platClass !== 830) return null;

  const unitType = entity.unitType || '';
  let kind = null;

  if (POLICE_RE.test(`${unitType} ${entity.symbol || ''}`)) {
    kind = 'police';
  } else if (BORDER_UNIT_RE.test(unitType)) {
    kind = 'border';
  } else if (
    mode === 'border' &&
    BORDER_FORCE_RE.test(`${entity.forceName || ''} ${entity.sideName || ''}`) &&
    !ARMY_LIKE_RE.test(unitType) &&
    !INF_SECTION_RE.test(unitType)
  ) {
    kind = 'border';
  }

  if (!kind) return null;

  const ech = detectEchelon(entity, kind);
  const hq = /\bHQ\b/i.test(String(entity.symbol || '')) ? '2' : '0';
  const code = kind === 'police' ? ENTITY_POLICE : ENTITY_BORDER_PATROL;
  return {
    sidc: `1003100${hq}${ech}${code}0000`,
    label: buildLabel(entity, kind, ech),
    kind,
  };
}
