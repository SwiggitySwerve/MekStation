/**
 * The name and price of one 'Mech engine. A campaign part that names its
 * engine's rating, type and the tons of the unit it is for fits only such an
 * engine: MekHQ e7adc2c6f campaign/parts/EnginePart.java:173-183 and
 * missing/MissingEnginePart.java:176-189 compare those and the technology
 * side. A part without a rating (`Engine`) is not one of these.
 */
import {
  mapEngineType,
  mapTechBase,
} from '@/services/units/unitLoaderService/componentMappers';
import { EngineType } from '@/types/construction/EngineType';

import { engineCost, fellBack } from './mechSystemCost';

/** How each engine type reads in a part name. */
const TYPE_WORDS: Readonly<Record<EngineType, string>> = {
  [EngineType.STANDARD]: 'Fusion',
  [EngineType.XL_IS]: 'XL',
  [EngineType.XL_CLAN]: 'Clan XL',
  [EngineType.LIGHT]: 'Light',
  [EngineType.XXL]: 'XXL',
  [EngineType.XXL_CLAN]: 'Clan XXL',
  [EngineType.COMPACT]: 'Compact',
  [EngineType.ICE]: 'Combustion',
  [EngineType.FUEL_CELL]: 'Fuel Cell',
  [EngineType.FISSION]: 'Fission',
};

/** Types whose side the type itself says, whatever the unit's technology. */
const INNER_SPHERE_ONLY: ReadonlySet<EngineType> = new Set([
  EngineType.XL_IS,
  EngineType.XXL,
  EngineType.LIGHT,
]);

const slug = (text: string): string =>
  text.toLowerCase().replace(/[^a-z0-9]+/g, '-');

export interface IRatedEngine {
  readonly rating: number;
  readonly type: EngineType;
  readonly clan: boolean;
  /** Tons of the unit the engine is for. */
  readonly tonnage: number;
}

function partName({ rating, type, clan, tonnage }: IRatedEngine): string {
  const words = TYPE_WORDS[type];
  const side = clan && !words.startsWith('Clan') ? 'Clan ' : '';
  return `Engine ${rating} ${side}${words} (${tonnage} Tons)`;
}

/**
 * The part name of a unit file's or saved design's engine, for example
 * `Engine 200 Fusion (50 Tons)`; undefined when it does not give a rating,
 * the tonnage or a known engine type.
 */
export function ratedEngineName(design: unknown): string | undefined {
  const { engine, tonnage, techBase } = (design ?? {}) as {
    readonly engine?: { readonly type?: unknown; readonly rating?: unknown };
    readonly tonnage?: unknown;
    readonly techBase?: unknown;
  };
  const source = engine?.type;
  const rating = Number(engine?.rating);
  const tons = Number(tonnage);
  if (typeof source !== 'string' || !Number.isInteger(rating) || rating < 1)
    return;
  if (!Number.isInteger(tons) || tons < 1) return;
  const side = mapTechBase(String(techBase ?? ''));
  const type = mapEngineType(source, side);
  if (fellBack(type === EngineType.STANDARD, source)) return;
  const clan =
    type === EngineType.XL_CLAN ||
    type === EngineType.XXL_CLAN ||
    (!INNER_SPHERE_ONLY.has(type) && /clan/i.test(String(techBase)));
  return partName({ rating, type, clan, tonnage: tons });
}

/** The engine a rated part name or part id stands for. */
export function ratedEngine(part: string): IRatedEngine | undefined {
  const match = /^engine-(\d+)-(.+)-(\d+)-tons-?$/.exec(slug(part));
  if (!match) return;
  const [, rating, words = '', tonnage] = match;
  // `clan-xl` is a type of its own; `clan-fusion` is Fusion on the Clan side.
  const named = (label: string) =>
    Object.entries(TYPE_WORDS).find(([, one]) => slug(one) === label)?.[0];
  const exact = named(words);
  const type = (exact ?? named(words.replace(/^clan-/, ''))) as
    | EngineType
    | undefined;
  if (!type) return;
  return {
    rating: Number(rating),
    type,
    clan: words.startsWith('clan-'),
    tonnage: Number(tonnage),
  };
}

/** C-bills for a rated engine, by the unit cost's engine rule. */
export function ratedEnginePrice(part: string): number | undefined {
  const engine = ratedEngine(part);
  if (!engine) return;
  const { rating, type, clan, tonnage } = engine;
  return engineCost(
    {
      engine: { type, rating },
      techBase: clan ? 'CLAN' : 'INNER_SPHERE',
      tonnage,
    },
    new Set(),
  );
}
