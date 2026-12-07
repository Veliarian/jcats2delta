/**
 * DELTA Monitor GeoJSON Exporter (verified against "Імпорт об'єктів на шар.pdf", pp. 7-14, 60-66).
 *
 * Key verified rules:
 *  - Feature.id: strict RFC 4122 UUID4 (updates existing object on same layer without duplicates)
 *  - geometry.coordinates: [lon, lat] or [lon, lat, elevM] (WGS-84, Longitude FIRST!)
 *  - properties.sidc: 20-digit APP-6D SIDC
 *  - properties.observation_datetime: "yyyy-MM-ddThh:mm:ss"
 *  - properties.quantity / direction / speed: strings per Delta spec examples
 *  - properties.staff_comments <= 20, additional_information <= 20, higher_formation <= 21
 *  - properties.comments: array of strings (total <= 2048 chars)
 *  - Max 6,500 features per file, max 100 MB
 */

import { isValidSidc20 } from '../symbology/sidcHelper.js';

const UUID4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function exportDeltaGeoJson(items, uuidsByEntityKey = {}, { includeAltitude = true, includeUuids = true } = {}) {
  const warnings = [];
  const features = [];

  for (const item of items) {
    if (!Number.isFinite(item.lon) || !Number.isFinite(item.lat)) {
      warnings.push(`Пропущено ${item.name} (ID ${item.unitId}): некоректні координати`);
      continue;
    }
    if (!isValidSidc20(item.sidc)) {
      warnings.push(`Невалідний SIDC "${item.sidc}" для ${item.name} (ID ${item.unitId})`);
    }

    const props = {
      sidc: item.sidc,
      name: item.name,
      observation_datetime: item.observationDatetime,
    };

    if (item.reliabilityCredibility) {
      props.reliability_credibility = item.reliabilityCredibility;
    }
    if (item.platformType) {
      props.platform_type = item.platformType;
    }
    if (item.staffComments) {
      props.staff_comments = item.staffComments.slice(0, 20);
    }
    if (item.higherFormation) {
      props.higher_formation = item.higherFormation.slice(0, 21);
    }
    if (item.additionalInfo) {
      props.additional_information = item.additionalInfo.slice(0, 20);
    }
    if (item.quantity !== undefined && item.quantity !== null && Number(item.quantity) > 0) {
      props.quantity = String(Math.round(Number(item.quantity)));
    }
    if (item.speed > 0) {
      props.speed = String(Math.round(item.speed));
      props.direction = String(Math.round(item.direction || 0));
    } else if (item.platClass === 700 && item.direction > 0) {
      props.direction = String(Math.round(item.direction));
    }
    if (item.comments) {
      props.comments = [item.comments.slice(0, 2048)];
    }

    const coordinates = includeAltitude && Number.isFinite(item.elevM) && item.elevM > 0
      ? [Number(item.lon.toFixed(6)), Number(item.lat.toFixed(6)), Math.round(item.elevM)]
      : [Number(item.lon.toFixed(6)), Number(item.lat.toFixed(6))];

    const feature = {
      type: 'Feature',
      properties: props,
      geometry: {
        type: 'Point',
        coordinates,
      },
    };

    if (includeUuids) {
      const uuid = uuidsByEntityKey[item.entityKey];
      if (uuid && UUID4_RE.test(uuid)) {
        feature.id = uuid;
      } else {
        warnings.push(`Відсутній валідний UUID4 для ${item.entityKey}`);
      }
    }

    features.push(feature);
  }

  if (features.length > 6500) {
    warnings.push(`Перевищено ліміт Delta (6 500 об'єктів/файл): експортовано ${features.length}.`);
  }

  const geojson = {
    type: 'FeatureCollection',
    features,
  };

  const content = JSON.stringify(geojson, null, 2);
  return {
    content,
    featureCount: features.length,
    byteSize: Buffer.byteLength(content, 'utf8'),
    warnings,
  };
}
