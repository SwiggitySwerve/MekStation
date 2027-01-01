/**
 * The generated map of the sandbox setup: the map picker with the marking row
 * over its choices, and the switch for the next map after a rating.
 */
import React, { useState } from 'react';

import type {
  IAskedMap,
  IDrawnMap,
} from '@/components/gameplay/mapPicker/useBattlefield';
import type { IPlanets } from '@/components/gameplay/mapPicker/usePlanets';
import type { IBattleForces } from '@/lib/sandbox/mapBattles';
import type { IMapChoice } from '@/types/battlefield/MapChoice';
import type { IOpeningFigures } from '@/utils/gameplay/battlefield/opening';

import { MapPicker } from '@/components/gameplay/mapPicker/MapPicker';
import { Switch } from '@/components/ui';
import { type IMapMark, removeMapMark } from '@/lib/sandbox/mapMarks';
import { newMapNumber } from '@/types/gameplay/BattleLimits';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';
import { numberedMap } from '@/utils/gameplay/battlefield/siteChoice';

import { MapBattles } from './MapBattles';
import { MapReport } from './MapReport';

/** Whether a rating shows the next map, kept in this browser. */
const NEXT_KEY = 'mekstation.sandbox.nextAfterRating';

/** The switch for the next map after a rating, off until it is turned on. */
function useNextAfterRating(): readonly [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(NEXT_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const change = (next: boolean) => {
    setOn(next);
    try {
      localStorage.setItem(NEXT_KEY, String(next));
    } catch {
      // Kept for this visit only.
    }
  };
  return [on, change];
}

export function GeneratedMapPanel({
  value,
  battlefield,
  planets,
  opening,
  onChange,
  forces,
  fightReason,
}: {
  readonly value: IMapChoice;
  readonly battlefield: IDrawnMap;
  readonly planets: IPlanets;
  /** The figures of the battle's opening on this map, once checked. */
  readonly opening?: IOpeningFigures;
  readonly onChange: (choice: IAskedMap) => void;
  /** Who the computer battles are fought with. */
  readonly forces: IBattleForces;
  /** Why no battle can be opened on the map. */
  readonly fightReason?: string;
}): React.ReactElement {
  const { result, drawing, previous, rewind } = battlefield;
  const { recipe, place } = value;
  const [next, setNext] = useNextAfterRating();
  const [open, setOpen] = useState(false);
  /** The rating that brought up the next map, so it can be taken back. */
  const [rated, setRated] = useState<{
    choice: IMapChoice;
    mark: IMapMark['mark'];
  }>();
  /**
   * Another number is another place of a planet: its facts come first, and
   * there is none while the star map is not to be had.
   */
  const waiting = !!place && !planets.facts;
  const newMap = () => {
    if (waiting) return;
    onChange(numberedMap(value, newMapNumber(), planets.facts));
  };
  const goBackTo = (to: IMapChoice) => {
    rewind(to);
    onChange(to);
  };

  return (
    <MapPicker
      value={value}
      onChange={(chosen, typed) => onChange({ ...chosen, typed })}
      battlefield={battlefield}
      planets={planets}
      offersWorks
      shapes
      open={open}
      onOpen={setOpen}
      beside={
        <>
          {result && (
            <MapReport
              result={result}
              opening={opening}
              drawing={drawing ? recipe.seed : undefined}
              waiting={waiting}
              onNewMap={newMap}
              onPrevious={previous && (() => goBackTo(previous))}
              onRated={(mark) => {
                if (!next || waiting) return;
                setRated({ choice: value, mark });
                newMap();
              }}
              saved={
                rated && { seed: rated.choice.recipe.seed, mark: rated.mark }
              }
              onUndo={() => {
                if (!rated) return;
                removeMapMark(recipeText(rated.choice.recipe));
                setRated(undefined);
                goBackTo(rated.choice);
              }}
            />
          )}
          {result?.ok && (
            <MapBattles recipe={recipe} forces={forces} reason={fightReason} />
          )}
        </>
      }
    >
      <Switch label="Next Map After Rating" checked={next} onChange={setNext} />
    </MapPicker>
  );
}
