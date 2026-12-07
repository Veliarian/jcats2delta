/**
 * APP-6D symbology constants, SIDC patching, and cached milsymbol SVG / Image rendering.
 */

export const IDENTITY_OPTIONS = [
  { value: '3', label: '03 Свій (Friend)' },
  { value: '6', label: '06 Противник (Hostile)' },
  { value: '4', label: '04 Нейтральний (Neutral)' },
  { value: '1', label: '01 Невідомий (Unknown)' },
  { value: '2', label: '02 Ймовірно свій' },
  { value: '5', label: '05 Підозрілий (Suspect)' },
];

export const ECHELON_VALUES = [
  ['00', '00 — Не вказано'],
  ['11', '11 — Розрахунок / Екіпаж (Team/Crew)'],
  ['12', '12 — Відділення (Squad)'],
  ['13', '13 — Секція (Section)'],
  ['14', '14 — Взвод (Platoon)'],
  ['15', '15 — Рота / Батарея (Company/Battery)'],
  ['16', '16 — Батальйон / Дивізіон (Battalion)'],
  ['17', '17 — Полк / Група (Regiment)'],
  ['18', '18 — Бригада (Brigade)'],
  ['21', '21 — Дивізія (Division)'],
  ['22', '22 — Корпус (Corps)'],
];

export const MOBILITY_VALUES = [
  ['00', '00 — Не вказано'],
  ['31', '31 — Колісна обмеженої прохідності'],
  ['32', '32 — Колісна підвищеної прохідності'],
  ['33', '33 — Гусенична (Tracked)'],
  ['34', '34 — Колісно-гусенична'],
  ['35', '35 — Причіпна / Буксирована (Towed)'],
  ['36', '36 — Залізнична'],
  ['52', '52 — Амфібія'],
];

const svgCache = new Map();
const imageCache = new Map();

export function patchSidc(sidc, { identity, status, context = '0' } = {}) {
  const s = /^\d{20}$/.test(sidc) ? sidc : '10031000000000000000';
  return (
    s.slice(0, 2) +
    (context ?? s.slice(2, 3)) +
    (identity ?? s.slice(3, 4)) +
    s.slice(4, 6) +
    (status ?? s.slice(6, 7)) +
    s.slice(7)
  );
}

// DELTA custom entity codes not yet in upstream milsymbol -> render with standard NATO frame + clear label
const DELTA_VISUAL_FALLBACKS = {
  '10:129800': { entity: '121100', type: 'MG' },
  '10:129900': { entity: '121100', type: 'AGL' },
  '10:129600': { entity: '121100', type: 'UGV' },
  '15:201600': { entity: '200000', type: 'UAV' },
  '15:201700': { entity: '200000', type: 'VTOL' },
  '27:110299': { entity: '110200', type: 'UAV' },
};

function createMilsymbol(sidc, size) {
  const ss = sidc.slice(4, 6);
  const ent = sidc.slice(10, 16);
  const custom = DELTA_VISUAL_FALLBACKS[`${ss}:${ent}`];
  if (custom) {
    const renderSidc = sidc.slice(0, 10) + custom.entity + sidc.slice(16);
    return new window.ms.Symbol(renderSidc, { size, type: custom.type });
  }
  return new window.ms.Symbol(sidc, { size });
}

export function renderSymbolSvg(sidc, size = 24) {
  const key = `${sidc}@${size}`;
  if (svgCache.has(key)) return svgCache.get(key);
  if (typeof window.ms === 'undefined') return '';
  const sym = createMilsymbol(sidc, size);
  const svg = sym.asSVG();
  svgCache.set(key, svg);
  return svg;
}

export function getSymbolCanvasImage(sidc, onReady, size = 22) {
  const key = `${sidc}@${size}`;
  let entry = imageCache.get(key);
  if (entry) return entry;
  if (typeof window.ms === 'undefined') return null;

  const sym = createMilsymbol(sidc, size);
  const anchor = sym.getAnchor();
  const dims = sym.getSize();
  const img = new Image();
  entry = { img, anchorX: anchor.x, anchorY: anchor.y, w: dims.width, h: dims.height, ready: false };
  imageCache.set(key, entry);

  img.onload = () => {
    entry.ready = true;
    if (onReady) onReady();
  };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(sym.asSVG());
  return entry;
}
