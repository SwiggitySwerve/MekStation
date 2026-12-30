import { useId, useLayoutEffect, useRef } from 'react';

import type { IBombLoad, IUnitGameState } from '@/types/gameplay';
import type { IAircraftOrders } from '@/utils/gameplay/aerospace/flightState';

import { calculateAdjustedBV } from '@/utils/construction/battleValuePilot';
import { plural } from '@/utils/formatting/plural';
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
  withBombs,
} from '@/utils/gameplay/aerospace/bombs';
import { flyingAircraft } from '@/utils/gameplay/aerospace/flightState';
import { BOMBS_PER_THRUST } from '@/utils/gameplay/aerospace/state';

import { LOAD_LABELS } from '../bombTexts';
import { BattleCount } from '../compactBattle/BattleFields';
import { BattleAction, BattleRow } from '../compactBattle/BattleWindow';
import { Field } from './Field';
import { FlightOptions } from './FlightOptions';

type Load = Pick<IAircraftOrders, 'bombs' | 'bayBombs'>;

const EMPTY = { he: 0, cluster: 0 };

interface IOrdnance {
  readonly outside: number;
  readonly inBay: number;
  readonly all: IBombLoad;
  readonly label: string;
}

export function ordnanceFor(
  unit: IUnitGameState,
  orders: Load,
): IOrdnance | null {
  const outside = bombsToLoad(unit);
  const inBay = bayBombsToLoad(unit);
  if (outside + inBay === 0) return null;
  const all = allBombs(orders) ?? EMPTY;
  return {
    outside,
    inBay,
    all,
    label: `Ordnance ${bombPoints(all)} / ${outside + inBay}`,
  };
}

export function OrdnanceButton({
  label,
  restore,
  onOpen,
}: {
  readonly label: string;
  readonly restore: React.RefObject<boolean>;
  readonly onOpen: () => void;
}): React.ReactElement {
  const trigger = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!restore.current) return;
    restore.current = false;
    trigger.current?.focus();
  }, [restore]);
  return (
    <BattleRow data-flight-load="">
      <span>{label}</span>
      <BattleAction ref={trigger} label={label} icon="bomb" onClick={onOpen} />
    </BattleRow>
  );
}

// Only the narrow caption is shortened. The controls retain their full names.
function shortLoadName(type: keyof typeof LOAD_LABELS) {
  if (type === 'airToAirArrow') return 'AA Arrow';
  if (type === 'lightAirToAir') return 'Light AA';
  if (type === 'rocketPod') return 'Rocket Pods';
  return LOAD_LABELS[type].replace(/ Bombs$/, '');
}

/** Load the aircraft before its first flight: its hardpoints and its bay. */
export function BombLoads({
  unit,
  orders,
  load: { outside, inBay, all, label },
  disabled,
  onChange,
  onFinish,
}: {
  readonly unit: IUnitGameState;
  readonly orders: Load;
  readonly load: IOrdnance;
  readonly disabled: boolean;
  readonly onChange: (load: Load) => void;
  readonly onFinish: () => void;
}): React.ReactElement {
  const done = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    done.current?.focus();
  }, []);
  const costId = useId();
  const bombs = orders.bombs ?? EMPTY;
  const bayBombs = orders.bayBombs ?? EMPTY;
  const stores = bombsInStores(unit);
  const aircraft = flyingAircraft(withBombs(unit, orders));
  // Stores name a later type only when they hold some.
  const types = LOAD_TYPES.filter((type) => !stores || type in stores);
  const steppers = (
    offered: typeof types,
    places: number,
    load: typeof bombs,
    prefix: string,
    change: (next: typeof bombs) => void,
  ) =>
    offered.map((type) => {
      const name = prefix + LOAD_LABELS[type];
      const cost = pointsOf(type);
      const id = costId + (prefix ? 'bay-' : '') + type;
      return (
        <Field key={name} caption={prefix + shortLoadName(type)} title={name}>
          <span data-flight-cost="">
            <span aria-hidden="true">{cost} pt</span>
            <span id={id} className="sr-only">
              {plural(cost, 'point')}
            </span>
          </span>
          <BattleCount
            hideLabel
            label={name}
            describedBy={id}
            value={bombsOf(load, type)}
            min={0}
            max={Math.min(
              bombsOf(load, type) +
                Math.floor((places - bombPoints(load)) / cost),
              stores
                ? bombsOf(stores, type) -
                    bombsOf(all, type) +
                    bombsOf(load, type)
                : places,
            )}
            disabled={disabled}
            onChange={(count) => change({ ...load, [type]: count })}
          />
        </Field>
      );
    });
  return (
    <>
      <BattleRow data-flight-loading="">
        <div aria-live="polite" aria-atomic="true">
          <h3>{label}</h3>
          <div>
            {aircraft && `Safe thrust ${aircraft.safeThrust}`}
            {bombCount(all) > 0 &&
              ` · +${calculateAdjustedBV(bombBattleValue(all), unit.gunnery ?? 4, unit.piloting ?? 5)} BV`}
          </div>
        </div>
        <BattleAction
          ref={done}
          label="Finish Loading"
          icon="check"
          tone="primary"
          onClick={onFinish}
        />
      </BattleRow>
      <FlightOptions>
        <div data-flight-load="">
          {outside > 0 &&
            steppers(types, outside, bombs, '', (next) =>
              onChange({ bombs: next }),
            )}
          {inBay > 0 &&
            steppers(types.filter(isBomb), inBay, bayBombs, 'Bay: ', (next) =>
              onChange({ bayBombs: next }),
            )}
          <p className="text-tactical-text-strong text-xs">
            First flight only.{' '}
            {outside > 0 &&
              `Wings ${bombPoints(bombs)} / ${outside}. Each ${BOMBS_PER_THRUST} points or part costs 1 safe thrust.`}
            {inBay > 0 &&
              ` Bay ${bombPoints(bayBombs)} / ${inBay}. No thrust cost. Drop up to ${BAY_BOMBS_PER_TURN} per round. Ground fire can set off the rest.`}
            {stores &&
              ` The company's stores hold ${types.map((type) => `${bombsOf(stores, type)} ${LOAD_LABELS[type]}`).join(', ')}.`}
          </p>
        </div>
      </FlightOptions>
    </>
  );
}
