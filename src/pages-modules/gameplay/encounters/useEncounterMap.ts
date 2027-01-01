import { useEffect, useMemo, useRef, useState } from 'react';

import type { IAskedMap } from '@/components/gameplay/mapPicker/useBattlefield';
import type {
  BattlefieldRadius,
  IBattlefield,
  IBattlefieldOrigin,
  IBattlefieldRecipe,
  IGeneratorNeeds,
} from '@/types/battlefield/Battlefield';
import type { IImportedBoard, IMapConfiguration } from '@/types/encounter';
import type { EncounterMission } from '@/types/scenario/BattleMission';

/**
 * The map of an encounter as its page offers it: a preset, a generated map or a
 * loaded board. A generated map is made here for the rows and the convoy of the
 * battle, and each finished one is stored with the encounter, board and origin
 * together. The battle reads only what is stored, so a launch waits for it.
 */
import {
  type IDrawnMap,
  useBattlefield,
} from '@/components/gameplay/mapPicker/useBattlefield';
import { FIRST_RECIPE } from '@/lib/sandbox/sandboxSetup';
import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generate';
import { originOf, storedMapOf } from '@/utils/gameplay/battlefield/origin';
import { encounterNeeds } from '@/utils/gameplay/battlefield/prepare';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';
import { changeSite } from '@/utils/gameplay/battlefield/siteChoice';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

export const MAP_KINDS = [
  { id: 'preset', label: 'Preset Maps' },
  { id: 'generated', label: 'Generated Maps' },
  { id: 'board', label: 'Load Board' },
] as const;
export type MapKind = (typeof MAP_KINDS)[number]['id'];

/** Why a battle cannot be launched on the map chosen. */
export const WAITING_FOR_MAP = 'Waiting for the map';
export const NO_MAP = 'This map cannot be fought on.';
export const NO_BOARD = 'Load a board, or choose another map.';
export const MAP_NOT_SAVED = 'The map was not saved.';

/** What the page holds of the map while it is open, beyond what is stored. */
interface IVisit {
  readonly encounterId?: string;
  /** Absent: the kind of the stored map. */
  readonly kind?: MapKind;
  /** The generated map chosen, also while another kind is shown. */
  readonly asked?: IAskedMap;
  /**
   * The stored map is from another version of the generator, which cannot make
   * it again: it stays as it is while the battle has these needs.
   */
  readonly keptFor?: IGeneratorNeeds;
  /** The size the presets had before another kind was chosen. */
  readonly presetRadius?: number;
  /** A loaded board that another kind of map took the place of. */
  readonly aside?: IImportedBoard;
  /** The `codeOf` the map last sent to be stored. */
  readonly sent?: string;
  /** Said of that map. */
  readonly note?: string;
}

export interface IEncounterMap {
  readonly kind: MapKind;
  readonly choose: (kind: MapKind) => void;
  readonly asked?: IAskedMap;
  readonly ask: (choice: IAskedMap) => void;
  readonly battlefield: Omit<IDrawnMap, 'shown'> & {
    readonly shown?: Pick<IBattlefield, 'recipe' | 'hexes'>;
  };
  /** Why the map was made anew, for the player. */
  readonly note?: string;
  /** Stores the map again, after a save that failed. */
  readonly saveAgain?: () => void;
  /** The loaded board fought on. */
  readonly board?: IImportedBoard;
  /** Loads a board, or takes it away for the preset. */
  readonly setBoard: (board: IImportedBoard | null) => void;
  /** The name of a loaded board that comes back with its tab. */
  readonly aside?: string;
  /** The battle is on a generated map. */
  readonly isGenerated: boolean;
  /** Why a launch has to wait, or cannot be. */
  readonly reason?: string;
}

const ofToday = (recipe: IBattlefieldRecipe): IBattlefieldRecipe => ({
  ...recipe,
  generatorVersion: GENERATOR_VERSION,
});

/** The first map offered, in the size the encounter has. */
function firstMap(radius: number): IAskedMap {
  const size = SUPPORTED_MAP_RADII.find((one) => one === radius);
  const { recipe } = size
    ? changeSite({ recipe: FIRST_RECIPE }, undefined, {
        size: { radius: size },
      })
    : { recipe: FIRST_RECIPE };
  return { recipe };
}

/** A map and its planet: the same text, nothing to store anew. */
const codeOf = (
  { hexesHash, recipe }: IBattlefieldOrigin,
  place: IMapConfiguration['place'],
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
  if (before.radius !== now.radius)
    return `Map ${now.seed} was made anew for the new size.`;
  if (recipeText(ofToday(before)) !== recipeText(now)) return undefined;
  return [
    `Map ${now.seed} was made anew, because the sides now start on other rows.`,
    ...(before.generatorVersion === now.generatorVersion
      ? []
      : ['This version of MekStation makes maps differently.']),
  ].join(' ');
}

export function useEncounterMap({
  encounterId,
  config,
  hidden,
  mission,
  isEnabled,
  isSaving,
  save,
}: {
  readonly encounterId: string | undefined;
  /** With the choices that are not stored yet. */
  readonly config: IMapConfiguration | undefined;
  /** The sides may not see each other. */
  readonly hidden: boolean;
  readonly mission: EncounterMission | undefined;
  readonly isEnabled: boolean;
  readonly isSaving: boolean;
  readonly save: (next: Partial<IMapConfiguration>) => void;
}): IEncounterMap {
  const [visit, setVisit] = useState<IVisit>({ encounterId });
  // Another encounter on the same page starts anew.
  if (visit.encounterId !== encounterId) setVisit({ encounterId });
  const { asked, aside } = visit;
  const change = (next: Partial<IVisit>) =>
    setVisit((now) => ({ ...now, ...next }));

  const board = config?.board;
  const origin = config?.origin;
  const own = useMemo(
    () => (board && origin ? originOf(board, origin) : undefined),
    [board, origin],
  );
  const stored: MapKind = own
    ? 'generated'
    : board || config?.boardError
      ? 'board'
      : 'preset';
  // A preset that was not stored leaves the map before it in place.
  const kind =
    visit.kind === 'preset' && !isSaving ? stored : (visit.kind ?? stored);

  const radius: BattlefieldRadius = (asked ?? own)?.recipe.radius ?? 8;
  const missionKind = mission?.kind;
  const attacker = mission?.attacker;
  const needs = useMemo(
    () =>
      encounterNeeds(radius, {
        mission:
          missionKind && attacker ? { kind: missionKind, attacker } : undefined,
        hidden,
      }),
    [radius, missionKind, attacker, hidden],
  );
  // Held from here on: a save brings a new object of the same recipe.
  if (isEnabled && own && !asked && visit.encounterId === encounterId)
    change({
      asked: {
        recipe: ofToday(own.recipe),
        ...(config?.place && { place: config.place }),
      },
      keptFor:
        own.recipe.generatorVersion === GENERATOR_VERSION ? undefined : needs,
    });

  const isKept = visit.keptFor === needs;
  const isShown = isEnabled && kind === 'generated';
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
    if (!isEnabled || kind === 'preset') return undefined;
    if (kind === 'board')
      return stored === 'board' || isSaving ? undefined : NO_BOARD;
    if (isKept) return isSaving ? WAITING_FOR_MAP : undefined;
    if (!drawing && result && !result.ok) return NO_MAP;
    if (notSaved) return MAP_NOT_SAVED;
    return drawing || !isStored || isSaving ? WAITING_FOR_MAP : undefined;
  };

  const loaded = stored === 'board' ? board : undefined;
  return {
    kind,
    choose: (next) => {
      if (next === kind || !config) return;
      const keeps = {
        kind: next,
        sent: undefined,
        note: undefined,
        aside: loaded ?? aside,
        ...(kind === 'preset' && { presetRadius: config.radius }),
      };
      if (next === 'generated')
        change({ ...keeps, asked: asked ?? firstMap(config.radius) });
      else if (next === 'board') {
        change({ ...keeps, aside: undefined });
        if (aside) save({ board: aside, radius: aside.radius });
      } else {
        change(keeps);
        if (board || config.boardError)
          save({ board: null, radius: visit.presetRadius ?? config.radius });
      }
    },
    asked,
    ask: (choice) => change({ asked: choice, keptFor: undefined }),
    battlefield: {
      ...battlefield,
      // The stored map stands there until one is made in this visit.
      shown:
        (isKept ? undefined : battlefield.shown) ??
        (own && board ? { recipe: own.recipe, hexes: board.hexes } : undefined),
    },
    note: isSent ? visit.note : undefined,
    saveAgain: notSaved ? () => change({ sent: undefined }) : undefined,
    board: loaded ?? undefined,
    setBoard: (next) => {
      change(next ? { kind: 'board', aside: undefined } : { kind: 'preset' });
      save(next ? { board: next, radius: next.radius } : { board: null });
    },
    aside: kind === 'board' ? undefined : aside?.name,
    isGenerated: isEnabled ? kind === 'generated' : !!own,
    reason: reasonOf(),
  };
}
