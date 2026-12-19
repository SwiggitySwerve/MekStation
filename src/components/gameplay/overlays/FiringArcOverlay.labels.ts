// @spec openspec/specs/tactical-map-interface/spec.md
import type {
  ArcHexClassification,
  UiFiringArc,
} from '@/utils/overlays/arcClassifier';

import { coordToKey } from '@/utils/gameplay/hexMath';

const MAX_TEXT_LABELS_PER_ARC = 4;

function representativeLabelKeysForArc(
  arcHexes: readonly ArcHexClassification[],
): readonly string[] {
  if (arcHexes.length <= MAX_TEXT_LABELS_PER_ARC) {
    return arcHexes.map(({ hex }) => coordToKey(hex));
  }

  const ordered = [...arcHexes].sort((left, right) => {
    if (left.distance !== right.distance) return left.distance - right.distance;
    return coordToKey(left.hex).localeCompare(coordToKey(right.hex));
  });
  const indexes = new Set<number>([
    0,
    Math.round((ordered.length - 1) / 3),
    Math.round(((ordered.length - 1) * 2) / 3),
    ordered.length - 1,
  ]);

  return Array.from(indexes)
    .sort((left, right) => left - right)
    .map((index) => coordToKey(ordered[index].hex));
}

export function buildRepresentativeArcKeySet(
  arcHexes: readonly ArcHexClassification[],
): ReadonlySet<string> {
  const labelsByArc = new Map<
    Exclude<UiFiringArc, 'out-of-arc'>,
    ArcHexClassification[]
  >();
  for (const classification of arcHexes) {
    if (classification.arc === 'out-of-arc') continue;
    const arc = classification.arc;
    const labels = labelsByArc.get(arc) ?? [];
    labels.push(classification);
    labelsByArc.set(arc, labels);
  }

  return new Set(
    Array.from(labelsByArc.values()).flatMap(representativeLabelKeysForArc),
  );
}
