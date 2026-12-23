import type { BlkTags } from '../../source';

import { parseNumber } from '../../blk-fields';
import { SourceError, repr, strip, truncate } from '../../python-values';

/**
 * One infantry number: finite and at least `minimum`. A whole number must be
 * written as digits, so `4.0` is rejected here although other families take it.
 */
export function infantryNumber(
  name: string,
  value: string | readonly string[] | undefined,
  { integer = true, minimum = 0 } = {},
): number {
  const number = parseNumber(value);
  if (
    number === undefined ||
    !Number.isFinite(number) ||
    number < minimum ||
    (integer && !/^[+-]*[0-9]+$/.test(strip(String(value))))
  )
    throw new SourceError(`Invalid infantry <${name}>: ${repr(value)}`);
  return integer ? truncate(number) : number;
}

/** `infantryNumber` for a block that has a default when the file does not have it. */
export function infantryNumberOr(
  tags: BlkTags,
  name: string,
  fallback: number,
  rules?: { readonly integer?: boolean; readonly minimum?: number },
): number {
  return tags.has(name)
    ? infantryNumber(name, tags.get(name), rules)
    : fallback;
}
