/**
 * The record of a platoon or squad during battle: how many troopers are left,
 * what cuts a platoon's losses, and for a squad each trooper's armor.
 */
import type { IUnitGameState } from '@/types/gameplay';

import { InfantryArmorKit } from '@/types/unit/PersonnelInterfaces';
import { infantryKind } from '@/utils/gameplay/infantry/identity';
import { trooperLocation } from '@/utils/gameplay/infantry/smallUnitLocations';

import { ArmorReadingRow, ArmorTable } from './RecordSheetPanels.locations';
import { RemainingPoints } from './RemainingPoints';

/** Whether the unit is a platoon or a squad in this battle, or neither. */
export function smallUnitKind(
  state: Pick<IUnitGameState, 'combatState'> | undefined,
): 'platoon' | 'squad' | undefined {
  return infantryKind({ combatStateKind: state?.combatState?.kind });
}

/** Troopers alive and troopers the unit began with, or undefined. */
export function smallUnitStrength(
  state: Pick<IUnitGameState, 'combatState'> | undefined,
): { readonly surviving: number; readonly starting: number } | undefined {
  const combat = state?.combatState;
  if (combat?.kind === 'platoon')
    return {
      surviving: combat.state.survivingTroopers,
      starting: combat.state.startingTroopers,
    };
  if (combat?.kind === 'squad')
    return {
      surviving: combat.state.troopers.filter(({ alive }) => alive).length,
      starting: combat.state.squadSize,
    };
  return undefined;
}

/**
 * A platoon's armor kit and the number its casualties are divided by; nothing
 * for a platoon with neither, or for any other unit.
 */
function PlatoonArmor({
  state,
}: {
  readonly state: IUnitGameState;
}): React.ReactElement | null {
  if (state.combatState?.kind !== 'platoon') return null;
  const { armorKit, damageDivisor } = state.combatState.state;
  const facts = [
    ...(armorKit !== InfantryArmorKit.NONE ? [`Armor Kit: ${armorKit}`] : []),
    ...(damageDivisor !== 1 ? [`Damage Divisor: ${damageDivisor}`] : []),
  ];
  if (facts.length === 0) return null;
  return (
    <p className="mt-2 text-xs" data-testid="small-unit-armor">
      {facts.join(' · ')}
    </p>
  );
}

/** Surviving of starting troopers; nothing for any other unit. */
export function SmallUnitStatus({
  state,
  maxArmor,
  armorPerTrooper,
  compact = false,
}: {
  readonly state: IUnitGameState;
  readonly maxArmor?: Readonly<Record<string, number>>;
  readonly armorPerTrooper?: number;
  readonly compact?: boolean;
}): React.ReactElement | null {
  const strength = smallUnitStrength(state);
  if (!strength) return null;
  const count = (
    <span className="text-card font-semibold" data-testid="small-unit-count">
      <RemainingPoints current={strength.surviving} max={strength.starting} />
    </span>
  );
  if (state.combatState?.kind !== 'squad') {
    return (
      <div data-testid="small-unit-status">
        <div className="flex items-baseline justify-between text-xs">
          <span className="font-semibold">Troopers</span>
          {count}
        </div>
        <PlatoonArmor state={state} />
      </div>
    );
  }

  return (
    <div data-testid="small-unit-status">
      <ArmorTable label="Armor by trooper" heading={<>Troopers {count}</>}>
        {state.combatState.state.troopers.map((trooper, index) => {
          const current = trooper.alive ? trooper.armorRemaining : 0;
          const max =
            armorPerTrooper ?? maxArmor?.[trooperLocation(index)] ?? current;
          return (
            <ArmorReadingRow
              key={index}
              label={`Trooper ${index + 1}`}
              testId={`trooper-row-${index + 1}`}
              current={current}
              max={max}
              lost={!trooper.alive}
              compact={compact}
            />
          );
        })}
      </ArmorTable>
    </div>
  );
}
