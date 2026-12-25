import { parseRulesLevel } from '@/types/enums/RulesLevel';
/** Stored enum spellings as a player reads them. */
import { Era } from '@/types/temporal/Era';

const ACRONYMS = new Set(
  'IS XL XXL ICE UMU MP VTOL BA BAR LAM MASC TSM VRRP FLL FRL RLL RRL'.split(
    ' ',
  ),
);

/** `'LEFT_ARM'` -> `'Left Arm'`; text that is not all capitals stays as written. */
export function enumWords(value: string): string {
  if (value !== value.toUpperCase()) return value;
  return value
    .split(/[_ ]+/)
    .filter(Boolean)
    .map((word) =>
      ACRONYMS.has(word) ? word : word.charAt(0) + word.slice(1).toLowerCase(),
    )
    .join(' ');
}

/** `'AGE_OF_WAR'` -> `'Age of War'`; a name stays as written. */
export function eraName(era: string): string {
  return Era[era as keyof typeof Era] ?? era;
}

/** `'STANDARD'` -> `'Standard'`; an unknown level stays as written. */
export function rulesLevelName(level: string): string {
  return parseRulesLevel(level) ?? level;
}
