/**
 * Native decimal equipment size parsing and pinned MegaMek legacy variable-size
 * lookup names (MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587).
 *
 * Citations:
 * - loaders/BLKFile.java:272-278,289-326,371-376
 * - loaders/MtfFile.java:210-228
 * - equipment/Mounted.java:138,1091-1104
 * - equipment/MiscType.java:7634-7642,8603-8629,8649-8655,8771-8791
 */

export type PinnedLegacySizedCanonicalId =
  | 'cargo'
  | 'liquid-storage'
  | 'communications-equipment'
  | 'ladder';

export interface PinnedLegacySizedEquipment {
  readonly canonicalId: PinnedLegacySizedCanonicalId;
  readonly size: number;
}

const PINNED_LEGACY_SIZED_EQUIPMENT: ReadonlyMap<
  string,
  PinnedLegacySizedEquipment
> = new Map<string, PinnedLegacySizedEquipment>([
  // MiscType.java:8603-8629 (createCargo): 0.5..11 tons, singular for 1 and 8.
  ['cargo (0.5 tons)', { canonicalId: 'cargo', size: 0.5 }],
  ['cargo (1 ton)', { canonicalId: 'cargo', size: 1 }],
  ['cargo (1.5 tons)', { canonicalId: 'cargo', size: 1.5 }],
  ['cargo (2 tons)', { canonicalId: 'cargo', size: 2 }],
  ['cargo (2.5 tons)', { canonicalId: 'cargo', size: 2.5 }],
  ['cargo (3 tons)', { canonicalId: 'cargo', size: 3 }],
  ['cargo (3.5 tons)', { canonicalId: 'cargo', size: 3.5 }],
  ['cargo (4 tons)', { canonicalId: 'cargo', size: 4 }],
  ['cargo (4.5 tons)', { canonicalId: 'cargo', size: 4.5 }],
  ['cargo (5 tons)', { canonicalId: 'cargo', size: 5 }],
  ['cargo (5.5 tons)', { canonicalId: 'cargo', size: 5.5 }],
  ['cargo (6 tons)', { canonicalId: 'cargo', size: 6 }],
  ['cargo (6.5 tons)', { canonicalId: 'cargo', size: 6.5 }],
  ['cargo (7 tons)', { canonicalId: 'cargo', size: 7 }],
  ['cargo (7.5 tons)', { canonicalId: 'cargo', size: 7.5 }],
  ['cargo (8 ton)', { canonicalId: 'cargo', size: 8 }],
  ['cargo (8.5 tons)', { canonicalId: 'cargo', size: 8.5 }],
  ['cargo (9 tons)', { canonicalId: 'cargo', size: 9 }],
  ['cargo (9.5 tons)', { canonicalId: 'cargo', size: 9.5 }],
  ['cargo (10 tons)', { canonicalId: 'cargo', size: 10 }],
  ['cargo (10.5 tons)', { canonicalId: 'cargo', size: 10.5 }],
  ['cargo (11 tons)', { canonicalId: 'cargo', size: 11 }],
  // MiscType.java:8649-8655 (createLiquidCargo).
  ['liquid storage (0.5 tons)', { canonicalId: 'liquid-storage', size: 0.5 }],
  ['liquid storage (1 ton)', { canonicalId: 'liquid-storage', size: 1 }],
  // MiscType.java:8774-8791 (createCommsGear): 1..15 ton, all singular.
  [
    'communications equipment (1 ton)',
    { canonicalId: 'communications-equipment', size: 1 },
  ],
  [
    'communications equipment (2 ton)',
    { canonicalId: 'communications-equipment', size: 2 },
  ],
  [
    'communications equipment (3 ton)',
    { canonicalId: 'communications-equipment', size: 3 },
  ],
  [
    'communications equipment (4 ton)',
    { canonicalId: 'communications-equipment', size: 4 },
  ],
  [
    'communications equipment (5 ton)',
    { canonicalId: 'communications-equipment', size: 5 },
  ],
  [
    'communications equipment (6 ton)',
    { canonicalId: 'communications-equipment', size: 6 },
  ],
  [
    'communications equipment (7 ton)',
    { canonicalId: 'communications-equipment', size: 7 },
  ],
  [
    'communications equipment (8 ton)',
    { canonicalId: 'communications-equipment', size: 8 },
  ],
  [
    'communications equipment (9 ton)',
    { canonicalId: 'communications-equipment', size: 9 },
  ],
  [
    'communications equipment (10 ton)',
    { canonicalId: 'communications-equipment', size: 10 },
  ],
  [
    'communications equipment (11 ton)',
    { canonicalId: 'communications-equipment', size: 11 },
  ],
  [
    'communications equipment (12 ton)',
    { canonicalId: 'communications-equipment', size: 12 },
  ],
  [
    'communications equipment (13 ton)',
    { canonicalId: 'communications-equipment', size: 13 },
  ],
  [
    'communications equipment (14 ton)',
    { canonicalId: 'communications-equipment', size: 14 },
  ],
  [
    'communications equipment (15 ton)',
    { canonicalId: 'communications-equipment', size: 15 },
  ],
  // MiscType.java:7634-7642 (createLadder).
  ['ladder (20m)', { canonicalId: 'ladder', size: 20 }],
  ['ladder (40m)', { canonicalId: 'ladder', size: 40 }],
  ['ladder (60m)', { canonicalId: 'ladder', size: 60 }],
  ['ladder (80m)', { canonicalId: 'ladder', size: 80 }],
  ['ladder (100m)', { canonicalId: 'ladder', size: 100 }],
]);

/** Native decimal equipment size token; callers retain trimming and errors. */
export function parseEquipmentSizeNumber(token: string): number | undefined {
  const decimal = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?[df]?$/i;
  const value = Number(token.replace(/[df]$/i, ''));
  return decimal.test(token) && Number.isFinite(value) ? value : undefined;
}

/** Exact lookup of pinned MegaMek legacy variable-size equipment names only. */
export function resolvePinnedLegacySizedEquipment(
  name: string,
): PinnedLegacySizedEquipment | undefined {
  return PINNED_LEGACY_SIZED_EQUIPMENT.get(name.trim().toLowerCase());
}

/** BLKFile.java:289-326: strip trailing mount decorators before exact lookup. */
function stripBlkMountDecorators(name: string): string {
  let equipName = name.trim();
  if (equipName.toUpperCase().endsWith(':OMNI')) {
    equipName = equipName.slice(0, equipName.length - 5).trim();
  }
  if (equipName.toUpperCase().endsWith('(PT)')) {
    equipName = equipName.slice(0, equipName.length - 4).trim();
  }
  if (equipName.toUpperCase().endsWith('(ST)')) {
    equipName = equipName.slice(0, equipName.length - 4).trim();
  }
  for (const facing of ['(F)', '(FL)', '(FR)', '(RL)', '(RR)', '(R)']) {
    if (equipName.toUpperCase().endsWith(facing)) {
      equipName = equipName.slice(0, equipName.length - facing.length).trim();
    }
  }
  return equipName;
}

/**
 * Shared mount source size reader (BLKFile.java:272-278,371-376; Mounted.java:138).
 *
 * Returns NaN on malformed or negative `:SIZE:` tokens (never defaults to 1);
 * falls back to a pinned legacy size on absent `:SIZE:` or explicit `:SIZE:0`;
 * otherwise returns Mounted's default size 1 when no size is specified.
 */
export function parseMountSourceSize(sourceId: string): number {
  const trimmed = sourceId.trim();
  const sizeIndex = trimmed.toUpperCase().indexOf(':SIZE:');
  if (sizeIndex !== -1) {
    if (sizeIndex === 0) return Number.NaN;
    const rawSize = trimmed.slice(sizeIndex + 6).trim();
    const parsed = parseEquipmentSizeNumber(rawSize);
    if (parsed === undefined || parsed < 0 || Object.is(parsed, -0)) {
      return Number.NaN;
    }
    if (parsed === 0) {
      const base = stripBlkMountDecorators(trimmed.slice(0, sizeIndex));
      return resolvePinnedLegacySizedEquipment(base)?.size ?? 0;
    }
    return parsed;
  }
  const base = stripBlkMountDecorators(trimmed);
  return resolvePinnedLegacySizedEquipment(base)?.size ?? 1;
}
