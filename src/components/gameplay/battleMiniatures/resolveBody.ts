/** Exact, presentation-only lookup of an authorized body reference, or an
 * authorized custom snapshot's frame keys, to a workshop recipe. The caller
 * authorizes the input; this module never reads equipment, ownership, token
 * state or game rules. Anything missing, ambiguous, unavailable or
 * conflicting resolves to `undefined` so the board keeps the procedural kit.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import type { IUnitIndexEntry } from '@/types/unit/UnitIndex';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { logger } from '@/utils/logger';

import type { IMiniatureRecipe } from '../miniatureWorkshop/recipe';

import {
  indexWorkshop,
  modelConfiguration,
} from '../miniatureWorkshop/catalog';
import { mechId } from './mechId';

type BodyIndexEntry = Pick<IUnitIndexEntry, 'id' | 'chassis' | 'tonnage'>;

export interface IBodyResolverOptions {
  /** Strict Mech index loader. Defaults to the client-safe canonical service. */
  readonly load?: () => Promise<readonly BodyIndexEntry[]>;
  /** Attempts per load, including the first. Defaults to 3. */
  readonly attempts?: number;
  /** Delay between attempts; injectable for tests. */
  readonly wait?: (ms: number) => Promise<void>;
}

/** The matched design: its bare canonical id and index tonnage. */
export interface IResolvedBody {
  readonly recipe: IMiniatureRecipe;
  readonly tonnage: number;
  readonly id: string;
}

export type BodyResolver = (
  reference: string,
  tonnage?: number,
  configuration?: string,
) => Promise<IResolvedBody | undefined>;

export type CustomBodyResolver = (
  chassis: string,
  tonnage: number,
  configuration: string,
) => Promise<IMiniatureRecipe | undefined>;

export interface IBodyResolvers {
  readonly resolveBody: BodyResolver;
  readonly resolveCustomBody: CustomBodyResolver;
}

interface IBodyLookup {
  readonly entries: ReadonlyMap<string, BodyIndexEntry | null>;
  readonly bodies: ReturnType<typeof indexWorkshop>;
}

const CONFIGURATIONS: ReadonlySet<string> = new Set(
  Object.values(MechConfiguration),
);
const BACKOFF_MS = 250;

function loadStrictMechIndex(): Promise<readonly BodyIndexEntry[]> {
  return getCanonicalUnitService().getIndex({
    family: 'battlemechs',
    strict: true,
  });
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

const validTonnage = (tonnage: number) =>
  Number.isFinite(tonnage) && tonnage > 0;
const validConfiguration = (configuration: string) =>
  CONFIGURATIONS.has(configuration);

function buildLookup(units: readonly BodyIndexEntry[]): IBodyLookup {
  const bodies = indexWorkshop(units);
  const entries = new Map<string, BodyIndexEntry | null>();
  // A repeated id is ambiguous, so it never matches.
  for (const unit of units)
    entries.set(unit.id, entries.has(unit.id) ? null : unit);
  return { entries, bodies };
}

function fits(recipe: IMiniatureRecipe, configuration?: string): boolean {
  return (
    configuration === undefined ||
    modelConfiguration(recipe.stance) === configuration
  );
}

export function createBodyResolver({
  load = loadStrictMechIndex,
  attempts = 3,
  wait = sleep,
}: IBodyResolverOptions = {}): IBodyResolvers {
  let pending: Promise<IBodyLookup | undefined> | undefined;

  async function attemptLoad(): Promise<IBodyLookup | undefined> {
    const tries = Math.max(1, attempts);
    for (let attempt = 1; ; attempt++) {
      try {
        return buildLookup(await load());
      } catch (error) {
        if (attempt >= tries) {
          logger.debug('Battle miniature bodies unavailable', error);
          return undefined;
        }
        await wait(BACKOFF_MS * 2 ** (attempt - 1));
      }
    }
  }

  /** One shared load; kept only when it succeeds so a later call retries. */
  function lookup(): Promise<IBodyLookup | undefined> {
    if (!pending) {
      const current = attemptLoad();
      pending = current;
      void current.then((result) => {
        if (!result && pending === current) pending = undefined;
      });
    }
    return pending;
  }

  const resolveBody: BodyResolver = async (
    reference,
    tonnage,
    configuration,
  ) => {
    const id = mechId(reference);
    if (
      id === undefined ||
      (tonnage !== undefined && !validTonnage(tonnage)) ||
      (configuration !== undefined && !validConfiguration(configuration))
    )
      return undefined;
    const found = await lookup();
    const entry = found?.entries.get(id);
    if (!found || !entry) return undefined;
    if (tonnage !== undefined && tonnage !== entry.tonnage) return undefined;
    const recipe = found.bodies.get(entry.chassis)?.get(entry.tonnage);
    if (!recipe || !fits(recipe, configuration)) return undefined;
    return { recipe, tonnage: entry.tonnage, id: entry.id };
  };

  /** Custom snapshots match only on exact chassis, tonnage and layout. */
  const resolveCustomBody: CustomBodyResolver = async (
    chassis,
    tonnage,
    configuration,
  ) => {
    if (
      typeof chassis !== 'string' ||
      !chassis ||
      chassis !== chassis.trim() ||
      !validTonnage(tonnage) ||
      !validConfiguration(configuration)
    )
      return undefined;
    const recipe = (await lookup())?.bodies.get(chassis)?.get(tonnage);
    return recipe && fits(recipe, configuration) ? recipe : undefined;
  };

  return { resolveBody, resolveCustomBody };
}

const shared = createBodyResolver();

/** Board resolvers sharing one strict canonical Mech index load. */
export const resolveBody: BodyResolver = shared.resolveBody;
export const resolveCustomBody: CustomBodyResolver = shared.resolveCustomBody;
