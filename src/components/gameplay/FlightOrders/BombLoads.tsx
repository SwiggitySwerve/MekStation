import { useState } from 'react';

import type { IUnitGameState } from '@/types/gameplay';
import type { IAircraftOrders } from '@/utils/gameplay/aerospace/flightState';

import { AppIcon } from '@/components/ui/AppIcon';
import { calculateAdjustedBV } from '@/utils/construction/battleValuePilot';
import {
  allBombs,
  BAY_BOMBS_PER_TURN,
  bayBombsToLoad,
  isBomb,
  LOAD_TYPES,
  bombBattleValue,
  bombCount,
  bombPoints,
  bombsInStores,
  bombsOf,
  bombsToLoad,
  pointsOf,
} from '@/utils/gameplay/aerospace/bombs';

import { LOAD_LABELS } from '../bombTexts';
import { BattleCount } from '../compactBattle/BattleFields';
import { Field } from './Field';

type Load = Pick<IAircraftOrders, 'bombs' | 'bayBombs'>;

const EMPTY = { he: 0, cluster: 0 };

/** Load the aircraft before its first flight: its hardpoints and its bay. */
export function BombLoads({
  unit,
  orders,
  disabled,
  onChange,
}: {
  readonly unit: IUnitGameState;
  readonly orders: Load;
  readonly disabled: boolean;
  readonly onChange: (load: Load) => void;
}): React.ReactElement | null {
  const [expanded, setExpanded] = useState(false);
  const bombs = orders.bombs ?? EMPTY;
  const bayBombs = orders.bayBombs ?? EMPTY;
  const stores = bombsInStores(unit);
  const outside = bombsToLoad(unit);
  const inBay = bayBombsToLoad(unit);
  const all = allBombs(orders) ?? EMPTY;
  // Stores name a later type only when they hold some.
  const types = LOAD_TYPES.filter((type) => !stores || type in stores);
  const steppers = (
    offered: typeof types,
    places: number,
    load: typeof bombs,
    prefix: string,
    change: (next: typeof bombs) => void,
  ) =>
    offered.map((type) => (
      <Field
        key={prefix + type}
        caption={
          prefix +
          LOAD_LABELS[type] +
          (pointsOf(type) > 1 ? ` (${pointsOf(type)} Points)` : '')
        }
      >
        <BattleCount
          hideLabel
          label={prefix + LOAD_LABELS[type]}
          value={bombsOf(load, type)}
          min={0}
          max={Math.min(
            bombsOf(load, type) +
              Math.floor((places - bombPoints(load)) / pointsOf(type)),
            stores
              ? bombsOf(stores, type) - bombsOf(all, type) + bombsOf(load, type)
              : places,
          )}
          disabled={disabled}
          onChange={(count) => change({ ...load, [type]: count })}
        />
      </Field>
    ));
  if (outside + inBay === 0) return null;
  return (
    <div data-flight-load="">
      <button
        type="button"
        className="flex min-h-11 w-full items-center gap-2 px-2 text-left"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <AppIcon
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size="inline"
        />
        Ordnance · {bombPoints(all)} / {outside + inBay} points
      </button>
      {expanded && (
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
          {outside > 0 &&
            steppers(types, outside, bombs, '', (next) =>
              onChange({ bombs: next }),
            )}
          {inBay > 0 &&
            steppers(types.filter(isBomb), inBay, bayBombs, 'Bay: ', (next) =>
              onChange({ bayBombs: next }),
            )}
          <p className="text-tactical-text-secondary text-xs">
            {outside > 0 &&
              `${bombPoints(bombs)} of ${outside} bomb points used, loaded before this first flight only. Each 5 of them, or part of 5, cost 1 safe thrust.`}
            {inBay > 0 &&
              ` ${bombPoints(bayBombs)} of ${inBay} points used in the bomb bay${outside > 0 ? '' : ', loaded before this first flight only'}: they cost no thrust, ${BAY_BOMBS_PER_TURN} can drop in a turn, and fire from the ground may set off the rest that turn.`}
            {bombCount(all) > 0 &&
              ` They add ${calculateAdjustedBV(bombBattleValue(all), unit.gunnery ?? 4, unit.piloting ?? 5)} to its Battle Value.`}
            {stores &&
              ` The company's stores hold ${types.map((type) => `${bombsOf(stores, type)} ${LOAD_LABELS[type]}`).join(', ')}.`}
          </p>
        </div>
      )}
    </div>
  );
}
