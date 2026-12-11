/**
 * Pinned MegaMek 48fcb2f64 armor-block observations (BlkArmorInt.pinned-cases.json):
 * BuildingBlock.getDataAsInt("armor") and MekFileParser.getEntity for one
 * mm-data 50f7efef source per BLK family, with the armor block varied.
 */
import pinned from './BlkArmorInt.pinned-cases.json';

export interface BlkArmorCase {
  readonly family: string;
  readonly case: string;
  /** Armor block lines as written; null when the block is absent. */
  readonly lines: readonly string[] | null;
  /** getDataAsInt("armor"); null when the block is absent. */
  readonly javaArmor: readonly number[] | null;
  readonly javaOutcome: 'LOADED' | 'REFUSED';
  readonly javaDetail: string;
}

export const BLK_ARMOR_CASES = pinned.cases as readonly BlkArmorCase[];

/** Cases that change the block's length rather than a token's content. */
export const BLK_ARMOR_LENGTH_CASES: ReadonlySet<string> = new Set([
  'short',
  'long',
  'empty_block',
  'missing_block',
]);

export function blkArmorCaseText(
  family: string,
  lines: readonly string[] | null,
): string {
  const { template } = (
    pinned.families as Record<string, { readonly template: string }>
  )[family];
  return template.replace('@ARMOR@', () =>
    lines === null
      ? ''
      : `<armor>\n${lines.map((line) => `${line}\n`).join('')}</armor>\n`,
  );
}
