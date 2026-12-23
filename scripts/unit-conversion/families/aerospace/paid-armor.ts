/**
 * The paid armor tonnage of a Small Craft `<armorWeight>` block.
 *
 * The app owns the parsing and the comparison with the installed armor
 * (`smallCraftArmorWeight.ts`, `BlkExportAerospaceMetadata.ts`). This file only
 * checks the facts that the comparison needs, in the order that decides which
 * error is reported.
 */
import { resolveSmallCraftBlkArmorWeightDivergence } from '@/services/conversion/BlkExportAerospaceMetadata';
import { parseNativeSmallCraftArmorWeight } from '@/services/conversion/smallCraftArmorWeight';
import { TechBase } from '@/types/enums/TechBase';
import { isClanTechLevel } from '@/types/formats/ArmorTechSide';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';

import type { BlkTags } from '../../source';
import type { AerospaceArmor } from './armor';

import { Float } from '../../json';
import { SourceError, filledLines, repr } from '../../python-values';
import { blkTechnology } from '../../tables';
import { SMALL_CRAFT_ARCS } from './armor';

const WHOLE = /^[+-]?\d+$/;

/** The blocks of one name in any case; a second spelling is an error. */
function onlyBlock(tags: BlkTags, name: string) {
  const lower = name.toLowerCase();
  const found = [...tags].filter(([key]) => key.toLowerCase() === lower);
  if (found.length > 1)
    throw new SourceError(`Duplicate SmallCraft <${name}> tags`);
  return found[0];
}

function lines(value: string | readonly string[]): string[] {
  return typeof value === 'string' ? filledLines(value) : [...value];
}

function strictInteger(
  value: string | readonly string[],
  label: string,
  minimum: number,
  maximum: number,
): number {
  const [line, ...more] = lines(value);
  if (line === undefined || more.length > 0 || !WHOLE.test(line))
    throw new SourceError(`Invalid SmallCraft ${label}: ${repr(value)}`);
  const number = Number(line) + 0;
  if (number < minimum || number > maximum)
    throw new SourceError(
      `Invalid SmallCraft ${label}: ${BigInt(line)} (expected ${minimum}..${maximum})`,
    );
  return number;
}

/** BLKSmallCraftFile.java:125-128. */
function structuralIntegrity(tags: BlkTags): number {
  for (const name of ['structural_integrity', 'SI', 'si']) {
    const block = onlyBlock(tags, name);
    if (block) return strictInteger(block[1], block[0], 0, 1_000_000);
  }
  throw new SourceError(
    'Missing required SmallCraft <structural_integrity> tag for <armorWeight>',
  );
}

/** Exactly one whole, non-negative value per arc (BLKSmallCraftFile.java:170-183). */
function strictArmorByArc(tags: BlkTags): Readonly<Record<string, number>> {
  const block = onlyBlock(tags, 'armor');
  if (!block)
    throw new SourceError(
      'Missing required SmallCraft <armor> tag for <armorWeight>',
    );
  const values = lines(block[1]);
  if (values.length !== SMALL_CRAFT_ARCS.length)
    throw new SourceError(
      `Expected ${SMALL_CRAFT_ARCS.length} SmallCraft armor values, found ${values.length}`,
    );
  return Object.fromEntries(
    values.map((line, index) => {
      if (!WHOLE.test(line))
        throw new SourceError(`Invalid SmallCraft armor value: ${repr(line)}`);
      const points = Number(line) + 0;
      if (points < 0)
        throw new SourceError(
          `Invalid SmallCraft armor value: ${BigInt(line)}`,
        );
      return [SMALL_CRAFT_ARCS[index] ?? '', points];
    }),
  );
}

/** `armor_tech_level` before `armor_tech` (BLKFile.java:1950-1958). */
function armorTechLevel(tags: BlkTags, armorType: string): number | undefined {
  if (armorType === 'PATCHWORK') return undefined;
  for (const name of ['armor_tech_level', 'armor_tech']) {
    const block = onlyBlock(tags, name);
    if (block) return strictInteger(block[1], name, -1, 999);
  }
  return undefined;
}

interface SmallCraftFacts {
  readonly tags: BlkTags;
  readonly tonnage: number;
  readonly techType: string;
  readonly motionType: string;
  readonly armor: AerospaceArmor;
}

/** The paid tonnage when it differs from the installed armor, else undefined. */
export function paidArmorTonnage({
  tags,
  tonnage,
  techType,
  motionType,
  armor,
}: SmallCraftFacts): number | Float | undefined {
  const keys = [...tags.keys()].filter(
    (key) => key.toLowerCase() === 'armorweight',
  );
  const [key, ...more] = keys;
  if (key === undefined) return undefined;
  if (more.length > 0)
    throw new SourceError(
      `Duplicate SmallCraft <armorWeight> tags: ${repr(keys)}`,
    );
  if (tonnage <= 0) {
    const shown = Number.isInteger(tonnage) ? tonnage : new Float(tonnage);
    throw new SourceError(
      `Invalid SmallCraft tonnage for <armorWeight>: ${repr(shown)}`,
    );
  }
  const { chassisTechBase } = blkTechnology(techType);
  const integrity = structuralIntegrity(tags);
  const points = strictArmorByArc(tags);
  const level = armorTechLevel(tags, armor.type);

  const parsed = parseNativeSmallCraftArmorWeight({
    armorWeight: tags.get(key) ?? '',
  });
  if (!parsed.ok) throw new SourceError(parsed.error);
  if (!parsed.present) return undefined;

  let effective = chassisTechBase;
  if (level !== undefined)
    effective = isClanTechLevel(level) ? TechBase.CLAN : TechBase.INNER_SPHERE;
  let paid: number | undefined;
  try {
    paid = resolveSmallCraftBlkArmorWeightDivergence({
      paidTonnage: parsed.value,
      tonnage,
      techBase: chassisTechBase,
      chassisTechBase,
      effectiveArmorTechBase: effective,
      motionType:
        motionType === 'SPHEROID'
          ? AerospaceMotionType.SPHEROID
          : AerospaceMotionType.AERODYNE,
      structuralIntegrity: integrity,
      armorTypeTag: armor.type,
      armorTypeByArc: armor.typeByArc && Object.fromEntries(armor.typeByArc),
      armorByArc: points,
    });
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    throw new SourceError(error.message);
  }
  if (paid === undefined) return undefined;
  return Number.isInteger(paid) ? paid + 0 : new Float(paid);
}
