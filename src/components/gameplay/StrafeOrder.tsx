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
import { BattleAction, BattleRow } from './compactBattle/BattleWindow';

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
  const odds = (toHitNumber: number) =>
    toHitNumber > 12
      ? 'Cannot be hit'
      : `To hit ${Math.max(2, toHitNumber)}+ (${getTwoD6HitProbability(toHitNumber, aptitude)}%)`;
  const nameOf = (id: string) =>
    session.units.find((unit) => unit.id === id)?.name ?? 'Unknown Unit';
  const [first] = hexes;
  const starts = new Map(
    runs.flatMap(([hex]) => (hex ? [[coordToKey(hex), hex] as const] : [])),
  );
  const sameStart = runs.filter(
    ([hex]) => hex && first && coordToKey(hex) === coordToKey(first),
  );
  const lengths = sameStart.map((run) => run.length);

  return (
    <BattleOrderDialog
      icon="cannon"
      onClose={onClose}
      title="Strafe"
      subtitle={nameOf(attackerId)}
      data-testid="strafe-dialog"
      footer={
        <>
          <BattleAction
            tone="primary"
            icon="cannon"
            label="Strafe"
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
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-end gap-4">
          <BattleSelect
            label="First Hex"
            value={first ? coordToKey(first) : ''}
            options={Array.from(starts, ([value, { q, r }]) => ({
              value,
              label: `${q}, ${r}`,
            }))}
            onChange={({ target }) => {
              const next = runs.find(
                ([hex]) => hex && coordToKey(hex) === target.value,
              );
              if (next) setHexes(next);
            }}
          />
          <div className="flex flex-col gap-1">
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
          </div>
        </div>
        {planned.ok ? (
          <ul aria-label="Targets in the Run" className="flex flex-col gap-1">
            {planned.shots.map(({ targetId, toHitNumber }) => (
              <li
                key={targetId}
                className="flex flex-wrap justify-between gap-x-3 text-sm"
              >
                <span className="text-text-theme-primary font-normal">
                  {nameOf(targetId)}
                  {units[targetId]?.side === own?.side && (
                    <span className="text-red-400"> (Friend)</span>
                  )}
                </span>
                <span className="text-tactical-text-strong">
                  {odds(toHitNumber)}
                </span>
              </li>
            ))}
            {planned.terrain.map(({ hex, targetKind, weaponAttacks }) => (
              <li
                key={`${targetKind} ${coordToKey(hex)}`}
                className="flex flex-wrap justify-between gap-x-3 text-sm"
              >
                <span className="text-text-theme-primary font-normal">
                  {targetKind === 'building' ? 'Building' : 'Woods'} {hex.q},{' '}
                  {hex.r}
                </span>
                <span className="text-tactical-text-strong">
                  {odds(weaponAttacks[0]?.toHitNumber ?? 2)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <BattleRow role="alert">{planned.reason}.</BattleRow>
        )}
        <p className="text-tactical-text-strong text-xs">
          Heat {heat}. Each weapon fires at every unit in these hexes, friends
          too, at their woods and buildings, and at nothing else this turn.
        </p>
        <div className="flex flex-col gap-2">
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
        </div>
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
