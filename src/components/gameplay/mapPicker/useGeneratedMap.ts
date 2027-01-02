import { useEffect, useMemo, useRef, useState } from 'react';

import type {
  IBattlefield,
  IBattlefieldOrigin,
  IBattlefieldRecipe,
  IGeneratorNeeds,
} from '@/types/battlefield/Battlefield';
import type { IMapPlace } from '@/types/battlefield/MapChoice';
import type { IMapConfiguration } from '@/types/encounter';
import type { EncounterMission } from '@/types/scenario/BattleMission';

import { FIRST_RECIPE } from '@/lib/sandbox/sandboxSetup';
import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generate';
import { originOf, storedMapOf } from '@/utils/gameplay/battlefield/origin';
import { encounterNeeds } from '@/utils/gameplay/battlefield/prepare';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';
import { changeSite } from '@/utils/gameplay/battlefield/siteChoice';
import { settlementDroppedText } from '@/utils/gameplay/battlefield/siteWords';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

import { MAP_NOT_SAVED, NO_MAP, WAITING_FOR_MAP } from './mapKinds';
import {
  type IAskedMap,
  type IDrawnMap,
  useBattlefield,
} from './useBattlefield';

type StoredMap = Pick<
  IMapConfiguration,
  'radius' | 'board' | 'origin' | 'place'
>;

/** What the page holds of the map while it is open, beyond what is stored. */
interface IVisit {
  readonly id?: string;
  /** Shown when this was last looked at. */
  readonly wasShown?: boolean;
  /** The generated map chosen, also while another kind is shown. */
  readonly asked?: IAskedMap;
  /**
   * The stored map is from another version of the generator, which cannot make
   * it again: it stays as it is while the battle has these needs.
   */
  readonly keptFor?: IGeneratorNeeds;
  /** The `codeOf` the map last sent to be stored. */
  readonly sent?: string;
  /** Said of that map. */
  readonly note?: string;
  /** Said of the first map, when the size before is not one of its sizes. */
  readonly resized?: string;
}

export interface IGeneratedMap {
  readonly asked?: IAskedMap;
  readonly ask: (choice: IAskedMap) => void;
  readonly battlefield: Omit<IDrawnMap, 'shown'> & {
    readonly shown?: Pick<IBattlefield, 'recipe' | 'hexes' | 'works'>;
  };
  /** Why the map was made anew and what did not fit on it, for the player. */
  readonly note?: string;
  /** Stores the map again, after a save that failed. */
  readonly saveAgain?: () => void;
  /** Why a launch on it has to wait, or cannot be. */
  readonly reason?: string;
}

const ofToday = (recipe: IBattlefieldRecipe): IBattlefieldRecipe => ({
  ...recipe,
  generatorVersion: GENERATOR_VERSION,
});

/** The first map offered, in the size nearest to the one the battle has. */
function firstMap(radius: number): Pick<IVisit, 'asked' | 'resized'> {
  const size = SUPPORTED_MAP_RADII.reduce((best, one) =>
    Math.abs(one - radius) < Math.abs(best - radius) ? one : best,
  );
  const { recipe } = changeSite({ recipe: FIRST_RECIPE }, undefined, {
    size: { radius: size },
  });
  return {
    asked: { recipe },
    resized:
      size === radius
        ? undefined
        : `Generated maps have no radius ${radius}, so this one has radius ${size}.`,
  };
}

/** A map and its planet: the same text, nothing to store anew. */
const codeOf = (
  { hexesHash, recipe }: IBattlefieldOrigin,
  place: IMapPlace | null | undefined,
): string =>
  [hexesHash, recipeText(recipe), place?.system, place?.date].join(' ');

/** Why the map of the same number is another one than that stored before. */
function anewNote(
  stored: IBattlefieldOrigin | undefined,
  made: IBattlefieldOrigin,
): string | undefined {
  if (!stored || stored.hexesHash === made.hexesHash) return undefined;
  const { recipe: before } = stored;
  const { recipe: now } = made;
  if (before.seed !== now.seed) return undefined;
  if (before.radius !== now.radius || before.halfWidth !== now.halfWidth)
    return `Map ${now.seed} was made anew for the new size.`;
  if (recipeText(ofToday(before)) !== recipeText(now)) return undefined;
  return [
    `Map ${now.seed} was made anew, because the sides now start on other rows.`,
    ...(before.generatorVersion === now.generatorVersion
      ? []
      : ['This version of MekStation makes maps differently.']),
  ].join(' ');
}

/** The origin of a stored board, while it still has the hexes of it. */
export function useOwnOrigin({
  board,
  origin,
}: Pick<Partial<StoredMap>, 'board' | 'origin'>):
  | IBattlefieldOrigin
  | undefined {
  return useMemo(
    () => (board && origin ? originOf(board, origin) : undefined),
    [board, origin],
  );
}

/**
 * The generated map of a battle that is being set up. It is made here for the
 * rows and the convoy of the battle, and each finished one is stored with the
 * battle, board and origin together. The battle reads only what is stored, so a
 * launch waits for it.
 */
export function useGeneratedMap({
  id,
  config,
  own,
  hidden,
  mission,
  isEnabled = true,
  isShown: isChosen,
  isSaving = false,
  save,
}: {
  /** The battle; another one on the same page starts anew. */
  readonly id: string | undefined;
  /** With the choices that are not stored yet. */
  readonly config: StoredMap | undefined;
  /** `useOwnOrigin` of `config`. */
  readonly own: IBattlefieldOrigin | undefined;
  /** The sides may not see each other. */
  readonly hidden: boolean;
  readonly mission: EncounterMission | undefined;
  readonly isEnabled?: boolean;
  /** Generated maps are the kind chosen; no map is made for another. */
  readonly isShown: boolean;
  readonly isSaving?: boolean;
  readonly save: (next: StoredMap) => void;
}): IGeneratedMap {
  const isShown = isEnabled && isChosen;
  const [visit, setVisit] = useState<IVisit>({ id });
  const change = (next: Partial<IVisit>) =>
    setVisit((now) => ({ ...now, ...next }));
  const { asked } = visit;
  const board = config?.board;

  const { radius = 8, halfWidth } = (asked ?? own)?.recipe ?? {};
  const missionKind = mission?.kind;
  const attacker = mission?.attacker;
  const needs = useMemo(
    () =>
      encounterNeeds(
        { radius, halfWidth },
        {
          mission:
            missionKind && attacker
              ? { kind: missionKind, attacker }
              : undefined,
          hidden,
        },
      ),
    [radius, halfWidth, missionKind, attacker, hidden],
  );
  if (visit.id !== id) setVisit({ id });
  // A map that another kind took the place of is stored again when it is back.
  else if (!!visit.wasShown !== isShown)
    change({ wasShown: isShown, sent: undefined, note: undefined });
  // Held from here on: a save brings a new object of the same recipe.
  else if (isEnabled && own && !asked)
    change({
      asked: {
        recipe: ofToday(own.recipe),
        ...(config?.place && { place: config.place }),
      },
      keptFor:
        own.recipe.generatorVersion === GENERATOR_VERSION ? undefined : needs,
    });
  else if (isShown && !asked && config) change(firstMap(config.radius));

  const isKept = visit.keptFor === needs;
  const battlefield = useBattlefield(
    isShown && !isKept ? asked : undefined,
    needs,
  );
  const { result, drawing } = battlefield;
  const made = useMemo(
    () =>
      isShown && !isKept && !drawing && result?.ok
        ? storedMapOf(result.battlefield)
        : undefined,
    [isShown, isKept, drawing, result],
  );
  const place = asked?.place;
  const code = made && codeOf(made.origin, place);
  const isStored = !!code && !!own && codeOf(own, config?.place) === code;
  const isSent = !!code && visit.sent === code;

  const latest = useRef({ save, before: own });
  latest.current = { save, before: own };
  useEffect(() => {
    if (!made || isStored || isSent) return;
    const { board: next, origin: from } = made;
    setVisit((now) => ({
      ...now,
      sent: code,
      note: anewNote(latest.current.before, from),
    }));
    latest.current.save({
      radius: next.radius,
      board: next,
      origin: from,
      place: place ?? null,
    });
  }, [made, code, place, isStored, isSent]);

  const notSaved = isSent && !isStored && !isSaving;

  const reasonOf = (): string | undefined => {
    if (!isShown) return undefined;
    if (isKept) return isSaving ? WAITING_FOR_MAP : undefined;
    if (!drawing && result && !result.ok) return NO_MAP;
    if (notSaved) return MAP_NOT_SAVED;
    return drawing || !isStored || isSaving ? WAITING_FOR_MAP : undefined;
  };

  return {
    asked,
    ask: (choice) =>
      change({ asked: choice, keptFor: undefined, resized: undefined }),
    battlefield: {
      ...battlefield,
      // The stored map stands there until one is made in this visit.
      shown:
        (isKept ? undefined : battlefield.shown) ??
        (own && board ? { recipe: own.recipe, hexes: board.hexes } : undefined),
    },
    note:
      [
        (isSent ? visit.note : undefined) ?? visit.resized,
        made &&
          result?.ok &&
          result.battlefield.settlementDropped &&
          settlementDroppedText(result.battlefield.recipe.site),
      ]
        .filter(Boolean)
        .join(' ') || undefined,
    saveAgain: notSaved ? () => change({ sent: undefined }) : undefined,
    reason: reasonOf(),
  };
}
