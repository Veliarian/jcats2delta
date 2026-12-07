/**
 * APP-6D / MIL-STD-2525D 20-digit SIDC manipulation & validation utilities.
 *
 * 20-digit APP-6D SIDC layout (1-based positions):
 *   1-2:   Version            ("10")
 *   3:     Context            ("0" Reality, "1" Exercise, "2" Simulation)
 *   4:     Standard Identity  ("1" Unknown, "2" Assumed Friend, "3" Friend, "4" Neutral, "5" Suspect, "6" Hostile)
 *   5-6:   Symbol Set         ("01" Air, "10" Land Unit, "15" Land Equipment, "20" Installation, "27" Dismounted, ...)
 *   7:     Status             ("0" Present, "1" Anticipated, "2" Fully Capable, "3" Damaged, "4" Destroyed, "5" Full)
 *   8:     HQ / TF / Dummy    ("0" None, "2" HQ, "4" Task Force, "6" TF HQ, ...)
 *   9-10:  Amplifier/Echelon  ("00" Unspecified, "11" Team/Crew, "12" Squad, "13" Section, "14" Platoon, "15" Co/Btry, "16" Bn, ...)
 *   11-16: Entity / Type / Subtype (6 digits)
 *   17-18: Modifier 1 (2 digits)
 *   19-20: Modifier 2 (2 digits)
 */

export const IDENTITY_LABELS = {
  '1': 'Невідомий (Unknown)',
  '2': 'Ймовірно свій (Assumed Friend)',
  '3': 'Свій (Friend)',
  '4': 'Нейтральний (Neutral)',
  '5': 'Підозрілий (Suspect)',
  '6': 'Противник (Hostile)',
};

export const STATUS_LABELS = {
  '0': 'Наявний (Present)',
  '1': 'Запланований / Очікуваний',
  '2': 'Боєздатний (Fully Capable)',
  '3': 'Пошкоджений (Damaged)',
  '4': 'Знищений (Destroyed)',
  '5': 'Повністю укомплектований',
};

export function isValidSidc20(sidc) {
  return typeof sidc === 'string' && /^\d{20}$/.test(sidc);
}

export function parseSidc(sidc) {
  const s = isValidSidc20(sidc) ? sidc : '10031000000000000000';
  return {
    version: s.slice(0, 2),
    context: s.slice(2, 3),
    identity: s.slice(3, 4),
    symbolSet: s.slice(4, 6),
    status: s.slice(6, 7),
    hqtfd: s.slice(7, 8),
    amplifier: s.slice(8, 10),
    entity: s.slice(10, 16),
    mod1: s.slice(16, 18),
    mod2: s.slice(18, 20),
  };
}

export function buildSidc(parts) {
  return (
    String(parts.version ?? '10').padStart(2, '0').slice(0, 2) +
    String(parts.context ?? '0').slice(0, 1) +
    String(parts.identity ?? '3').slice(0, 1) +
    String(parts.symbolSet ?? '10').padStart(2, '0').slice(0, 2) +
    String(parts.status ?? '0').slice(0, 1) +
    String(parts.hqtfd ?? '0').slice(0, 1) +
    String(parts.amplifier ?? '00').padStart(2, '0').slice(0, 2) +
    String(parts.entity ?? '000000').padStart(6, '0').slice(0, 6) +
    String(parts.mod1 ?? '00').padStart(2, '0').slice(0, 2) +
    String(parts.mod2 ?? '00').padStart(2, '0').slice(0, 2)
  );
}

/**
 * Apply dynamic identity (Friend/Hostile/Neutral/Unknown), context (0=Reality, 1=Exercise, 2=Sim),
 * and operational status (0=Present, 3=Damaged, 4=Destroyed) onto a 20-digit template SIDC.
 */
export function applyDynamicSidc(templateSidc, { identity, status, context = '0' } = {}) {
  const p = parseSidc(templateSidc);
  if (context !== undefined && context !== null) p.context = String(context);
  if (identity !== undefined && identity !== null) p.identity = String(identity);
  if (status !== undefined && status !== null) p.status = String(status);
  return buildSidc(p);
}
