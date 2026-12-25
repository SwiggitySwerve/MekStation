import { blkEngineName } from '@/services/conversion/blkEngineIdentity';
import armorCodes from '@/types/formats/blk-armor-codes.json';

export class BlkProjectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BlkProjectionError';
  }
}

export type RawTags = Readonly<Record<string, string | string[]>>;

const CONTRACT_MAX_ENGINE_RATING = 1000;

/** Whether a BLK engine rating is within the unit contract's bounds. */
export function isContractEngineRating(
  rating: number | undefined,
): rating is number {
  return (
    rating !== undefined &&
    Number.isFinite(rating) &&
    rating >= 0 &&
    rating <= CONTRACT_MAX_ENGINE_RATING
  );
}

export function findRawTag(
  rawTags: RawTags,
  key: string,
): string | string[] | undefined {
  if (Object.hasOwn(rawTags, key)) return rawTags[key];
  const lower = key.toLowerCase();
  const matched = Object.keys(rawTags).find((k) => k.toLowerCase() === lower);
  return matched === undefined ? undefined : rawTags[matched];
}

export function firstTagValue(
  raw: string | string[] | undefined,
): string | undefined {
  if (raw === undefined) return undefined;
  const text = Array.isArray(raw) ? raw[0] : raw.split(/\r?\n/)[0];
  const trimmed = text?.trim();
  return trimmed ? trimmed : undefined;
}

export function parseStrictInt(
  raw: string | string[] | undefined,
  label: string,
  min: number,
  max: number,
): number {
  const value = firstTagValue(raw);
  if (value === undefined || !/^[+-]?\d+$/.test(value))
    throw new BlkProjectionError(
      `Invalid BLK ${label}: ${JSON.stringify(raw)}`,
    );
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max)
    throw new BlkProjectionError(
      `Invalid BLK ${label}: ${parsed} (expected ${min}..${max})`,
    );
  return parsed;
}

export function parseStrictNonNegativeNumber(
  raw: string | string[] | undefined,
  label: string,
): number {
  const value = firstTagValue(raw);
  const parsed = value === undefined ? NaN : Number(value);
  if (!Number.isFinite(parsed) || parsed < 0)
    throw new BlkProjectionError(
      `Invalid BLK ${label}: ${JSON.stringify(raw)}`,
    );
  return parsed;
}

export function resolveContractArmorType(code: number | undefined): string {
  const name = Object.entries(armorCodes).find(
    ([key]) => Number(key) === code,
  )?.[1];
  if (!name)
    throw new BlkProjectionError(`Unsupported BLK armor_type: ${code}`);
  return name;
}

export function resolveContractEngineName(code: number): string {
  try {
    return blkEngineName(code);
  } catch (error) {
    throw new BlkProjectionError(
      error instanceof Error ? error.message : String(error),
    );
  }
}
