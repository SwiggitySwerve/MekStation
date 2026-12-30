/** Local cosmetic choices, independent of designs, sides and game factions. */
import { isRecord } from '@/utils/isRecord';

interface IPaintColors {
  readonly armor: string;
  readonly trim: string;
}

export type MiniaturePaint =
  | { readonly kind: 'team' }
  | { readonly kind: 'faction'; readonly code: string }
  | ({ readonly kind: 'custom' } & IPaintColors);

export const TEAM_PAINT: MiniaturePaint = { kind: 'team' };

interface IFactionPaint extends IPaintColors {
  readonly code: string;
  readonly name: string;
}

/** Original faction-inspired combinations, independent of map colors and
 * historical unit liveries. Only the code is saved. */
export const FACTION_PAINTS: readonly IFactionPaint[] = [
  { code: 'FS', name: 'House Davion', armor: '#35578c', trim: '#e6dec5' },
  { code: 'DC', name: 'House Kurita', armor: '#992e35', trim: '#dfa653' },
  { code: 'CC', name: 'House Liao', armor: '#27674f', trim: '#d8b664' },
  { code: 'FWL', name: 'House Marik', armor: '#664783', trim: '#c6cddd' },
  { code: 'LC', name: 'House Steiner', armor: '#c7d4df', trim: '#295698' },
  { code: 'CW', name: 'Clan Wolf', armor: '#585458', trim: '#d3ad7a' },
  { code: 'CJF', name: 'Clan Jade Falcon', armor: '#34756e', trim: '#e1cf60' },
  { code: 'CGB', name: 'Clan Ghost Bear', armor: '#426681', trim: '#b1e7ef' },
  { code: 'CSJ', name: 'Clan Smoke Jaguar', armor: '#393f49', trim: '#b7bcc4' },
];

const factionPaint = (code: unknown) =>
  FACTION_PAINTS.find((p) => p.code === code);

function isColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

function customColors(armor: unknown, trim: unknown): IPaintColors | undefined {
  if (!isColor(armor) || !isColor(trim)) return undefined;
  return { armor: armor.toLowerCase(), trim: trim.toLowerCase() };
}

/** Keep only supported fields when reading or writing the preference. */
export function normalizePaint(value: unknown): MiniaturePaint {
  if (!isRecord(value)) return TEAM_PAINT;
  if (value.kind === 'faction') {
    const paint = factionPaint(value.code);
    if (paint) return { kind: 'faction', code: paint.code };
  }
  if (value.kind === 'custom') {
    const colors = customColors(value.armor, value.trim);
    if (colors) return { kind: 'custom', ...colors };
  }
  return TEAM_PAINT;
}

export function paintColors(choice: MiniaturePaint): IPaintColors | undefined {
  if (choice.kind === 'custom') return customColors(choice.armor, choice.trim);
  if (choice.kind === 'faction') {
    const paint = factionPaint(choice.code);
    if (paint) return { armor: paint.armor, trim: paint.trim };
  }
  return undefined;
}
