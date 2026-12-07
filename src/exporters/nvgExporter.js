/**
 * DELTA Monitor NVG XML Exporter (verified against "Імпорт об'єктів на шар.pdf", pp. 46-55, 59-60).
 *
 * Key verified rules:
 *  - Root: <ns2:nvg xmlns="https://org.c4isr.delta/nvg/extension"
 *                   xmlns:ns2="https://tide.act.nato.int/schemas/2012/10/nvg"
 *                   xmlns:ns3="http://purl.org/dc/elements/1.1/"
 *                   xmlns:ns4="http://purl.org/dc/terms/">
 *    (NO version attribute! HTTPS namespace URI!)
 *  - Point: <ns2:point x="lon" y="lat" symbol="app6d:<20-digit SIDC>" uri="urn:guid:<UUID4>" label="..." modifiers="...">
 *  - uri="urn:guid:<UUID4>" is MANDATORY in NVG
 *  - Quantity modifier: "R" for Symbol Set 27 (Dismounted Individual), "C" for all others
 *  - Observation timestamp modifier "W": DDHHMMSSZmmmYY or Unix ms
 *  - <ns2:textInfo> supports keyed in-place updates ("key:value;") on re-import!
 */

import { isValidSidc20 } from '../symbology/sidcHelper.js';

const MONTHS_EN = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

function escapeXmlAttr(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXmlText(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sanitizeModifierVal(str, maxLen) {
  return String(str ?? '')
    .replace(/[;:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Format observation_datetime ("yyyy-MM-ddThh:mm:ss") as NATO DTG "DDHHMMSSZmmmYY".
 */
function formatNatoDtg(isoLocal) {
  const d = isoLocal ? new Date(isoLocal) : new Date();
  if (Number.isNaN(d.getTime())) return String(Date.now());
  const pad = (n) => String(n).padStart(2, '0');
  const dd = pad(d.getUTCDate());
  const hh = pad(d.getUTCHours());
  const mm = pad(d.getUTCMinutes());
  const ss = pad(d.getUTCSeconds());
  const mmm = MONTHS_EN[d.getUTCMonth()];
  const yy = String(d.getUTCFullYear()).slice(-2);
  return `${dd}${hh}${mm}${ss}Z${mmm}${yy}`;
}

export function exportDeltaNvg(items, uuidsByEntityKey = {}) {
  const warnings = [];
  const lines = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<ns2:nvg xmlns="https://org.c4isr.delta/nvg/extension" xmlns:ns2="https://tide.act.nato.int/schemas/2012/10/nvg" xmlns:ns3="http://purl.org/dc/elements/1.1/" xmlns:ns4="http://purl.org/dc/terms/">',
  ];

  let exported = 0;

  for (const item of items) {
    if (!Number.isFinite(item.lon) || !Number.isFinite(item.lat)) {
      warnings.push(`Пропущено ${item.name} (ID ${item.unitId}): некоректні координати`);
      continue;
    }
    if (!isValidSidc20(item.sidc)) {
      warnings.push(`Невалідний SIDC "${item.sidc}" для ${item.name}`);
    }

    const uuid = uuidsByEntityKey[item.entityKey];
    if (!uuid) {
      warnings.push(`Відсутній UUID4 для ${item.entityKey} — NVG вимагає обов'язковий uri="urn:guid:<UUID4>"`);
      continue;
    }

    const symbolSet = item.sidc.slice(4, 6);
    const mods = [];
    mods.push(`W:${formatNatoDtg(item.observationDatetime)}`);

    if (item.quantity !== undefined && item.quantity !== null && Number(item.quantity) > 0) {
      const qtyKey = symbolSet === '27' ? 'R' : 'C';
      mods.push(`${qtyKey}:${Math.round(Number(item.quantity))}`);
    }
    if (item.reliabilityCredibility) {
      mods.push(`J:${sanitizeModifierVal(item.reliabilityCredibility, 4)}`);
    }
    if (item.platformType) {
      mods.push(`AD:${sanitizeModifierVal(item.platformType, 12)}`);
    }
    if (item.staffComments) {
      mods.push(`G:${sanitizeModifierVal(item.staffComments, 20)}`);
    }
    if (item.higherFormation) {
      mods.push(`M:${sanitizeModifierVal(item.higherFormation, 30)}`);
    }
    if (item.additionalInfo) {
      mods.push(`H:${sanitizeModifierVal(item.additionalInfo, 20)}`);
    }
    if (item.unitType) {
      mods.push(`V:${sanitizeModifierVal(item.unitType, 24)}`);
    }
    if (item.speed > 0) {
      mods.push(`Z:${Number(item.speed).toFixed(1)}`);
      mods.push(`Q:${Number(item.direction || 0).toFixed(1)}`);
    } else if (item.platClass === 700 && item.direction > 0) {
      mods.push(`Q:${Number(item.direction).toFixed(1)}`);
    }

    const modifiersAttr = `${mods.join(';')};`;
    const label = String(item.name || '').slice(0, 100);

    // Keyed textInfo entries update in-place by key in DELTA on re-import!
    const textEntries = [
      `jcats_id:${sanitizeModifierVal(item.unitId, 20)}`,
      `jcats_type:${sanitizeModifierVal(item.unitType, 40)}`,
      `jcats_force:${sanitizeModifierVal(`${item.sideName} / ${item.forceName}`, 60)}`,
    ];
    if (item.elevM > 0) textEntries.push(`elev_m:${Math.round(item.elevM)}`);
    if (item.passengerCount > 0) textEntries.push(`passengers:${item.passengerCount}`);
    if (item.isAggregated) textEntries.push(`strength:alive ${item.alive} losses ${item.losses}`);
    if (item.damageDetails) textEntries.push(`damage:${sanitizeModifierVal(item.damageDetails, 120)}`);
    if (item.intel?.everSpotted) {
      const st = item.intel.currentlyAcquired
        ? `tracked (${item.intel.activeObserverCount})`
        : `last T+${item.intel.lastClock}m`;
      textEntries.push(`intel:${sanitizeModifierVal(`${item.intel.maxLevelLabel || 'AQ'} ${st}`, 80)}`);
    }
    const textInfo = `${textEntries.join(';')};`.slice(0, 2048);

    lines.push(
      `  <ns2:point x="${item.lon.toFixed(6)}" y="${item.lat.toFixed(6)}" symbol="app6d:${item.sidc}" uri="urn:guid:${uuid}" label="${escapeXmlAttr(label)}" modifiers="${escapeXmlAttr(modifiersAttr)}">`
    );
    lines.push(`    <ns2:textInfo>${escapeXmlText(textInfo)}</ns2:textInfo>`);
    lines.push('  </ns2:point>');
    exported++;
  }

  lines.push('</ns2:nvg>');

  if (exported > 6500) {
    warnings.push(`Перевищено ліміт Delta (6 500 об'єктів/файл): експортовано ${exported}.`);
  }

  const content = lines.join('\n');
  return {
    content,
    featureCount: exported,
    byteSize: Buffer.byteLength(content, 'utf8'),
    warnings,
  };
}
