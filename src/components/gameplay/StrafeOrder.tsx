/**
 * Fly a strafing run: choose the hexes and the weapons. What it hits, every
 * target number and every refusal come from the engine's `planStrafe`, the
 * same declaration the order makes.
 */
import React, { useMemo, useState } from 'react';

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';
import type { IHexCoordinate } from '@/types/gameplay';

import {
  planStrafe,
  worthwhileRuns,
  type StrafeView,
} from '@/lib/battle-session/planning/strafeRuns';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { plural } from '@/utils/formatting/plural';
import { titleCase } from '@/utils/gameplay/ammoFeedOrder';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { hasGunneryAptitude } from '@/utils/gameplay/naturalAptitude';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';

import { BoardOrder } from './BoardOrder';
import {
  BattleCount,
  BattleSelect,
  BattleCheck,
} from './compactBattle/BattleFields';
import { BattleOrderDialog } from './compactBattle/BattleOrderDialog';
import { BattleAction } from './compactBattle/BattleWindow';

function StrafeDialog({
  battle,
  runs,
  onClose,
}: {
  readonly battle: StrafeView;
  readonly runs: readonly (readonly IHexCoordinate[])[];
  readonly onClose: () => void;
}): React.ReactElement {
  const { session, attackerId } = battle;
  const weaponsOf = useGameplaySelector((state) => state.hexAttackWeapons);
  const commit = useGameplaySelector((state) => state.commitStrafe);
  const forecast = React.useId();
  const [hexes, setHexes] = useState(runs[0] ?? []);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());

  const weapons = weaponsOf(attackerId);
  const plan = (weaponIds: readonly string[]) =>
    planStrafe({
      ...battle,
      hexes,
      weaponIds,
      weaponsByUnit: new Map([[attackerId, weapons]]),
    });
  const rows = weapons
    .map((weapon) => ({ weapon, alone: plan([weapon.id]) }))
    .sort((a, b) => Number(b.alone.ok) - Number(a.alone.ok));
  const chosen = rows.filter(
    ({ weapon, alone }) => alone.ok && !left.has(weapon.id),
  );
  const weaponIds = chosen.map(({ weapon }) => weapon.id);
  const planned = plan(weaponIds);
  const heat = chosen.reduce((sum, { weapon }) => sum + weapon.heat, 0);

  const { units } = session.currentState;
  const own = units[attackerId];
  const aptitude = hasGunneryAptitude(own?.abilities);
  const nameOf = (id: string) =>
    session.units.find((unit) => unit.id === id)?.name ?? 'Unknown Unit';
  const [first] = hexes;
  const starts = new Set(
    runs.flatMap(([hex]) => (hex ? [coordToKey(hex)] : [])),
  );
  const sameStart = runs.filter(
    ([hex]) => hex && first && coordToKey(hex) === coordToKey(first),
  );
  const lengths = sameStart.map((run) => run.length);
  const targets = planned.ok
    ? [
        ...planned.shots.map(({ targetId, toHitNumber }) => ({
          key: targetId,
          name: nameOf(targetId),
          friend: units[targetId]?.side === own?.side,
          toHitNumber,
        })),
        ...planned.terrain.map(({ hex, targetKind, weaponAttacks }) => ({
          key: `${targetKind} ${coordToKey(hex)}`,
          name: `${titleCase(targetKind, '-')} · Hex ${coordToKey(hex)}`,
          friend: false,
          toHitNumber: weaponAttacks[0]?.toHitNumber ?? 2,
        })),
      ]
    : [];
  const chances = targets.map(({ toHitNumber }) =>
    getTwoD6HitProbability(toHitNumber, aptitude),
  );
  const low = Math.min(...chances);
  const high = Math.max(...chances);
  const targetList = (
    <ul
      aria-label="Targets in the Run"
      className={targets.length === 1 ? 'text-xs leading-[14px]' : undefined}
    >
      {targets.map(({ key, name, friend, toHitNumber }, index) => (
        <li key={key} className="flex flex-wrap justify-between gap-x-1">
          <span>{name}</span>
          <span className="flex gap-1 whitespace-nowrap">
            {friend && <span className="text-red-400">(Friend) </span>}
            {toHitNumber > 12
              ? 'Cannot be hit'
              : `To hit ${Math.max(2, toHitNumber)}+ (${chances[index]}%)`}
          </span>
        </li>
      ))}
    </ul>
  );

  return (
    <BattleOrderDialog
      icon="cannon"
      onClose={onClose}
      title="Strafe"
      subtitle={nameOf(attackerId)}
      aircraftSide={own?.side}
      data-testid="strafe-dialog"
      footer={
        <>
          <div id={forecast} role={planned.ok ? 'status' : 'alert'}>
            {plural(chosen.length, 'weapon')} · Heat {heat}
            {!planned.ok ? (
              <p>{planned.reason}</p>
            ) : targets.length === 1 ? (
              targetList
            ) : (
              <p>
                {plural(targets.length, 'target')} ·{' '}
                {low === high ? low : `${low}–${high}`}%
                {targets.some(({ friend }) => friend) && (
                  <span className="text-red-400"> · Friendly fire</span>
                )}
              </p>
            )}
          </div>
          <BattleAction
            tone="primary"
            icon="cannon"
            label="Strafe"
            aria-describedby={forecast}
            data-testid="strafe-fire"
            disabled={!planned.ok}
            onClick={() => {
              commit({ attackerId, hexes, weaponIds });
              onClose();
            }}
          />
        </>
      }
    >
      <div>
        <BattleSelect
          label="First Hex"
          hideLabel
          value={first ? coordToKey(first) : ''}
          options={Array.from(starts, (value) => ({
            value,
            label: `First Hex ${value}`,
          }))}
          onChange={({ target }) => {
            const next = runs.find(
              ([hex]) => hex && coordToKey(hex) === target.value,
            );
            if (next) setHexes(next);
          }}
        />
        <BattleCount
          label="Hexes"
          value={hexes.length}
          min={Math.min(...lengths)}
          max={Math.max(...lengths)}
          onChange={(length) => {
            const next = sameStart.find((run) => run.length === length);
            if (next) setHexes(next);
          }}
        />
        {targets.length > 1 && targetList}
        {rows.map(({ weapon, alone }) => (
          <BattleCheck
            key={weapon.id}
            label={weapon.name}
            disabled={!alone.ok}
            checked={weaponIds.includes(weapon.id)}
            onChange={(checked) => {
              const next = new Set(left);
              if (checked) next.delete(weapon.id);
              else next.add(weapon.id);
              setLeft(next);
            }}
            description={alone.ok ? `Heat ${weapon.heat}` : alone.reason}
          />
        ))}
        <p className="text-tactical-text-strong text-xs">
          Each weapon fires at every unit in these hexes, friends too, at their
          woods and buildings, and at nothing else this turn.
        </p>
      </div>
    </BattleOrderDialog>
  );
}

/** The order's button and its line in the orders menu; none without a run. */
export function StrafeOrder({
  context: { session, grid, attackerId },
  disabled,
}: {
  readonly context: IAttackComposerContext;
  readonly disabled: boolean;
}): React.ReactElement | null {
  const battle = useMemo(
    () => session && grid && attackerId && { session, grid, attackerId },
    [session, grid, attackerId],
  );
  const runs = useMemo(() => (battle ? worthwhileRuns(battle) : []), [battle]);
  if (!battle || runs.length === 0) return null;
  return (
    <BoardOrder
      id="strafe"
      label="Strafe"
      disabled={disabled}
      dialog={(onClose) => (
        <StrafeDialog battle={battle} runs={runs} onClose={onClose} />
      )}
    />
  );
}
