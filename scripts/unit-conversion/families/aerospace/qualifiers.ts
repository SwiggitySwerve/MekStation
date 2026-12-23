/** Facts an aircraft file states itself; no construction default is applied. */
import type { JsonObject, JsonValue } from '../../json';
import type { BlkTags } from '../../source';

import {
  findTagName,
  getText,
  parseSourceInteger,
  parseSourceNumber,
  sourceQualifiers,
} from '../../blk-fields';
import { Float } from '../../json';
import { SourceError, repr } from '../../python-values';

// BLKFixedWingSupportFile.java:132-147; TechRating indices A=0 to F=5.
const TECH_RATINGS = [
  ['structural_tech_rating', 'structuralTechRating'],
  ['engine_tech_rating', 'engineTechRating'],
  ['armor_tech_rating', 'armorTechRating'],
] as const;

/** The tech ratings and Omni fire-control weight that only fixed-wing support units state. */
function supportQualifiers(tags: BlkTags): JsonObject {
  const result: Record<string, JsonValue> = {};
  for (const [tag, field] of TECH_RATINGS) {
    const name = findTagName(tags, tag);
    if (name === undefined) continue;
    const raw = tags.get(name) ?? '';
    const rating = parseSourceInteger(name, raw);
    if (rating < 0 || rating > 5)
      throw new SourceError(
        `Invalid BLK ${name}: ${repr(raw)} (expected integer 0..5)`,
      );
    result[field] = rating;
  }
  const name = findTagName(tags, 'baseChassisFireConWeight');
  if (name !== undefined) {
    const raw = tags.get(name) ?? '';
    const weight = parseSourceNumber(name, raw);
    if (weight < 0)
      throw new SourceError(
        `Invalid BLK ${name}: ${repr(raw)} (expected >= 0)`,
      );
    result.baseChassisFireConWeight = new Float(weight === 0 ? 0 : weight);
  }
  return result;
}

export function aerospaceQualifiers(tags: BlkTags): JsonObject {
  const heatSinks = tags.get('omnipodheatsinks');
  const unitType = getText(tags, 'UnitType');
  return {
    ...sourceQualifiers(tags),
    sourceTechType: tags.has('type')
      ? (getText(tags, 'type') ?? null)
      : undefined,
    omniPodHeatSinks:
      heatSinks === undefined
        ? undefined
        : parseSourceInteger('omnipodheatsinks', heatSinks),
    ...(unitType === 'FixedWingSupport' ? supportQualifiers(tags) : {}),
    // BLKConvFighterFile.java:165-167: the block being there is enough.
    vstol:
      unitType === 'ConvFighter' && findTagName(tags, 'vstol') !== undefined
        ? true
        : undefined,
  };
}
