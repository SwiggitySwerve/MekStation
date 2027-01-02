/**
 * The maps of one sheet as they are made, one after the other, and what
 * becomes of the sheet: stopped, held in the order of the numbers, kept for
 * the way back from a map that was opened.
 */
import {
  type MutableRefObject,
  startTransition,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { IPlanets } from '@/components/gameplay/mapPicker/usePlanets';
import type { IMapChoice } from '@/types/battlefield/MapChoice';
import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';

import { heightWarningOf } from '@/components/gameplay/mapPicker/openingWords';
import { type IMadeMap } from '@/lib/sandbox/makeMap';
import { makeMaps } from '@/lib/sandbox/mapBatch';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';
import { numberedMap } from '@/utils/gameplay/battlefield/siteChoice';
import { hasBothSides } from '@/utils/gameplay/sandboxSetup';

import { excessOf } from './mapOrder';
import { mapPictureOf } from './mapPictureOf';
import { warningsOf } from './MapReport';

/** How many maps a sheet holds. */
export const SHEET = 24;
/** A typed map number starts its sheet when the typing pauses. */
const TYPING_MS = 300;
/** How long Next takes no press after it has come where Stop stood. */
const SETTLE_MS = 500;

/** A made map with what the sheet shows of it, worked out once. */
function tileOf(map: IMadeMap) {
  const { result, opening } = map;
  const recipe = result.ok ? result.battlefield.recipe : result.recipe;
  return {
    ...map,
    recipe,
    code: recipeText(recipe),
    picture: result.ok ? mapPictureOf(result.battlefield) : undefined,
    warnings: result.ok
      ? [
          ...warningsOf(result.battlefield),
          ...heightWarningOf(result.battlefield, opening),
        ]
      : [],
    excess: result.ok ? excessOf(result.battlefield, opening) : 0,
  };
}
export type Tile = ReturnType<typeof tileOf>;

interface ISheet {
  /** The choice and the units the maps were made with. */
  readonly run: string;
  readonly maps: readonly Tile[];
  readonly stopped: boolean;
  /** The order of the numbers stays, though the sheet is finished. */
  readonly held: boolean;
}

/** A finished sheet, and the map of it that was opened. */
export interface IKeptSheet extends ISheet {
  opened?: number;
}

const emptyOf = (run: string): ISheet => ({
  run,
  maps: [],
  stopped: false,
  held: false,
});

export function useSheet({
  value: { recipe, place, levels, works },
  first,
  facts,
  typed,
  forces,
  kept,
}: {
  /** The choice the maps are made of, each under its own number. */
  readonly value: IMapChoice;
  /** The first number of the sheet. */
  readonly first: number;
  /** The facts of the choice's planet; a planet without them makes no map. */
  readonly facts?: IPlanets['facts'];
  readonly typed?: boolean;
  readonly forces: Pick<ISandboxSetup, 'player' | 'opponent'>;
  /** Where the page keeps a finished sheet while it is not shown. */
  readonly kept?: MutableRefObject<IKeptSheet | undefined>;
}) {
  /** Each number is another place of a planet: its facts come first. */
  const waiting = !!place && !facts;
  // Only with both sides is there an opening to check.
  const units = hasBothSides(forces)
    ? JSON.stringify({ player: forces.player, opponent: forces.opponent })
    : '';
  const choice = JSON.stringify([
    recipeText(recipe),
    levels,
    works,
    facts && place,
  ]);
  const run = `${choice} ${first} ${units}`;
  const delay = typed ? TYPING_MS : 0;
  const [sheet, setSheet] = useState<ISheet>(() =>
    kept?.current?.run === run ? kept.current : emptyOf(run),
  );
  const checked = useMemo(
    (): typeof forces | undefined => (units ? JSON.parse(units) : undefined),
    [units],
  );
  const stopMaking = useRef<() => void>(undefined);
  /** The list of the sheet's maps. */
  const list = useRef<HTMLUListElement>(null);
  /** A map was marked while the sheet was made. */
  const marked = useRef(false);
  const ended = useRef(0);
  /** Whether maps must not change places now. */
  const holding = () =>
    marked.current || !!list.current?.contains(document.activeElement);

  useEffect(() => {
    if (kept?.current?.run === run) {
      setSheet(kept.current);
      return undefined;
    }
    setSheet(emptyOf(run));
    marked.current = false;
    if (waiting) return undefined;
    let end: (() => void) | undefined;
    let count = 0;
    const timer = setTimeout(() => {
      const recipes = Array.from(
        { length: SHEET },
        (_, at) =>
          numberedMap({ recipe, levels, works }, (first + at) >>> 0, facts)
            .recipe,
      );
      end = makeMaps(
        recipes,
        (map) => {
          const tile = tileOf(map);
          count += 1;
          const last = count === SHEET;
          if (last) ended.current = Date.now();
          const held = last && holding();
          // A transition, so that a press is answered while a picture is
          // drawn. A late answer of an earlier choice is not of this sheet.
          startTransition(() =>
            setSheet((now) =>
              now.run === run
                ? { ...now, maps: [...now.maps, tile], held }
                : now,
            ),
          );
        },
        checked,
      );
    }, delay);
    stopMaking.current = () => {
      clearTimeout(timer);
      end?.();
    };
    return () => stopMaking.current?.();
  }, [run, recipe, levels, works, facts, waiting, first, delay, checked, kept]);

  // Until the effect of a new choice has run, the sheet is of the old one.
  const now = sheet.run === run ? sheet : emptyOf(run);
  const done = now.stopped || now.maps.length === SHEET;
  useEffect(() => {
    if (kept && done && kept.current?.run !== sheet.run) kept.current = sheet;
  }, [kept, done, sheet]);

  return {
    choice,
    waiting,
    maps: now.maps,
    done,
    held: now.held,
    list,
    mark: () => {
      if (!done) marked.current = true;
    },
    stop: () => {
      stopMaking.current?.();
      ended.current = Date.now();
      const held = holding();
      setSheet((shown) => ({ ...shown, stopped: true, held }));
    },
    release: () => setSheet((shown) => ({ ...shown, held: false })),
    /** False for a press that was meant for Stop. */
    settled: () => Date.now() - ended.current >= SETTLE_MS,
  };
}
