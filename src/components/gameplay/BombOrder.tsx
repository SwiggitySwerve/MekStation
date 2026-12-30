/**
 * Drop an aircraft's bombs: how, on which hexes and how many. The target
 * number and every refusal come from the engine's `planBombing`, the same
 * plan the order declares.
 */
import React, { useMemo, useState } from 'react';

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';
import type {
  BombingKind,
  IBombLoad,
  IGameSession,
  IHexCoordinate,
} from '@/types/gameplay';

import {
  bombTargets,
  type IBombTarget,
} from '@/lib/battle-session/planning/bombRuns';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { plural } from '@/utils/formatting/plural';
import {
  BOMB_TYPES,
  bombCount,
  bombingBlockedReason,
  bombLoad,
  bombsOf,
  carriedBombs,
  type IBombDrop,
} from '@/utils/gameplay/aerospace/bombs';
import { bombNeeds, planBombing } from '@/utils/gameplay/bombAttack';
import { coordToKey, hexDistance } from '@/utils/gameplay/hexMath';
import { hasGunneryAptitude } from '@/utils/gameplay/naturalAptitude';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';
import { viewerKnownSessionUnits } from '@/utils/gameplay/viewerVisibility';

import { BoardOrder } from './BoardOrder';
import { BOMB_EFFECTS, BOMB_LABELS } from './bombTexts';
import { BattleCount, BattleSelect } from './compactBattle/BattleFields';
import { BattleOrderDialog } from './compactBattle/BattleOrderDialog';
import { BattleAction } from './compactBattle/BattleWindow';

/** One bomb for the hex, of the first type that is still aboard. */
function oneBomb(hex: IHexCoordinate, left: IBombLoad): IBombDrop {
  const first = BOMB_TYPES.find((type) => bombsOf(left, type) > 0);
  return { hex, ...bombLoad((type) => (type === first ? 1 : 0)) };
}

function BombDialog({
  session,
  attackerId,
  carried,
  targets,
  onClose,
}: {
  readonly session: IGameSession;
  readonly attackerId: string;
  readonly carried: IBombLoad;
  readonly targets: readonly IBombTarget[];
  readonly onClose: () => void;
}): React.ReactElement {
  const commit = useGameplaySelector((state) => state.commitBombing);
  const forecast = React.useId();
  const own = session.currentState.units[attackerId];
  const [first] = targets;
  const start = first ? [oneBomb(first.hex, carried)] : [];
  const [bombing, setBombing] = useState<BombingKind>(
    own && bombingBlockedReason(own, 'dive-bomb', start)
      ? 'altitude-bomb'
      : 'dive-bomb',
  );
  const [drops, setDrops] = useState<readonly IBombDrop[]>(start);

  const order = { attackerId, bombing, drops };
  const plan = planBombing(session, order);
  const aboard = BOMB_TYPES.filter((type) => bombsOf(carried, type) > 0);
  const left = bombLoad((type) =>
    drops.reduce(
      (sum, drop) => sum - bombsOf(drop, type),
      bombsOf(carried, type),
    ),
  );
  const chosen = aboard.filter((type) =>
    drops.some((drop) => bombsOf(drop, type) > 0),
  );
  const total = bombCount(carried);
  const selected = total - bombCount(left);
  const nextHex = targets.find(
    ({ hex }) =>
      drops.some((drop) => hexDistance(drop.hex, hex) === 1) &&
      !drops.some((drop) => coordToKey(drop.hex) === coordToKey(hex)),
  )?.hex;
  const nameOf = (id: string) =>
    session.units.find((unit) => unit.id === id)?.name ?? 'Unknown Unit';
  const chance = (needed: number) =>
    `${Math.max(2, needed)}+ (${getTwoD6HitProbability(needed, hasGunneryAptitude(own?.abilities))}%)`;
  const change = (at: number, patch: Partial<IBombDrop>) =>
    setDrops(
      drops.map((drop, index) => (index === at ? { ...drop, ...patch } : drop)),
    );

  return (
    <BattleOrderDialog
      icon="bomb"
      onClose={onClose}
      title="Drop Bombs"
      subtitle={nameOf(attackerId)}
      aircraftSide={own?.side}
      data-testid="bomb-dialog"
      footer={
        <>
          <div id={forecast} role={plan.ok ? 'status' : 'alert'}>
            {selected} of {plural(total, 'bomb')} ·{' '}
            {plural(drops.length, 'hex', 'hexes')}
            <p>
              {!plan.ok
                ? plan.reason
                : plan.toHitNumber > 12
                  ? 'Cannot hit the hex'
                  : `Each bomb to hit ${chance(plan.toHitNumber)}`}
            </p>
          </div>
          <BattleAction
            tone="primary"
            icon="bomb"
            label="Drop Bombs"
            aria-describedby={forecast}
            data-testid="bomb-drop"
            disabled={!plan.ok}
            onClick={() => {
              commit(order);
              onClose();
            }}
          />
        </>
      }
    >
      <div>
        <BattleSelect
          label="Approach"
          value={bombing}
          options={[
            { value: 'dive-bomb', label: 'Dive' },
            { value: 'altitude-bomb', label: 'Level Flight' },
          ]}
          onChange={({ target }) => {
            const dives = target.value === 'dive-bomb';
            setBombing(dives ? 'dive-bomb' : 'altitude-bomb');
            if (dives) setDrops(drops.slice(0, 1));
          }}
        />
        <ul aria-label="Bombed Hexes">
          {drops.map((drop, at) => {
            const friends = (
              targets.find(
                ({ hex }) => coordToKey(hex) === coordToKey(drop.hex),
              )?.units ?? []
            ).filter(({ side }) => side === own?.side);
            return (
              <li key={at}>
                <div className="flex items-center">
                  <BattleSelect
                    label="Hex"
                    hideLabel
                    value={coordToKey(drop.hex)}
                    options={targets.map(({ hex, units: below }) => ({
                      value: coordToKey(hex),
                      label: [
                        ...below.map(({ id }) => nameOf(id)),
                        `Hex ${coordToKey(hex)}`,
                      ].join(' · '),
                    }))}
                    onChange={({ target }) => {
                      const hex = targets.find(
                        (each) => coordToKey(each.hex) === target.value,
                      )?.hex;
                      if (hex) change(at, { hex });
                    }}
                  />
                  {drops.length > 1 && (
                    <BattleAction
                      icon="close"
                      label={`Remove Hex ${at + 1}`}
                      onClick={() =>
                        setDrops(drops.filter((_, index) => index !== at))
                      }
                    />
                  )}
                </div>
                {friends.length > 0 && (
                  <p className="text-text-theme-primary text-sm">
                    {friends.map(({ id }) => nameOf(id)).join(', ')}
                    <span className="text-red-400"> (Friend)</span>
                  </p>
                )}
                {aboard.map((type) => (
                  <BattleCount
                    key={type}
                    label={BOMB_LABELS[type]}
                    value={bombsOf(drop, type)}
                    min={0}
                    max={bombsOf(drop, type) + bombsOf(left, type)}
                    onChange={(count) => change(at, { [type]: count })}
                  />
                ))}
              </li>
            );
          })}
        </ul>
        {bombing === 'altitude-bomb' && nextHex && (
          <BattleAction
            icon="add"
            label="Add Hex"
            disabled={bombCount(left) <= 0}
            onClick={() => setDrops([...drops, oneBomb(nextHex, left)])}
          />
        )}
        {plan.ok && (
          <p className="text-tactical-text-strong text-sm">
            {chosen.includes('laserGuided') &&
              `Laser-guided ${chance(bombNeeds('laserGuided', plan.toHitNumber, true))} when TAG marks an enemy there this round. `}
            {bombing === 'dive-bomb' && 'The dive costs 2 altitude. '}A bomb
            that misses drifts to another hex.
          </p>
        )}
        <p className="text-tactical-text-strong text-xs">
          {chosen.map((type) => `${BOMB_EFFECTS[type]} `)}Friends are harmed
          too. The aircraft fires at nothing else this round.
        </p>
      </div>
    </BattleOrderDialog>
  );
}

/** The order's button and its line in the orders menu; none without bombs. */
export function BombOrder({
  context: { session, grid, attackerId },
  disabled,
}: {
  readonly context: IAttackComposerContext;
  readonly disabled: boolean;
}): React.ReactElement | null {
  const own = attackerId ? session?.currentState.units[attackerId] : undefined;
  const carried = carriedBombs(own);
  const targets = useMemo(
    () =>
      session && grid && own && carried
        ? bombTargets(viewerKnownSessionUnits(session, grid, own.side), own)
        : [],
    [session, grid, own, carried],
  );
  if (!session || !attackerId || !carried || targets.length === 0) return null;
  return (
    <BoardOrder
      id="bomb"
      label="Drop Bombs"
      disabled={disabled}
      dialog={(onClose) => (
        <BombDialog
          session={session}
          attackerId={attackerId}
          carried={carried}
          targets={targets}
          onClose={onClose}
        />
      )}
    />
  );
}
