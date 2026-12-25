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
  Button,
  Dialog,
  IconButton,
  Notice,
  Select,
  Stepper,
} from '@/components/ui';
import {
  bombTargets,
  type IBombTarget,
} from '@/lib/battle-session/planning/bombRuns';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import {
  BOMBS,
  bombingBlockedReason,
  carriedBombs,
  type IBombDrop,
} from '@/utils/gameplay/aerospace/bombs';
import { planBombing } from '@/utils/gameplay/bombAttack';
import { coordToKey, hexDistance } from '@/utils/gameplay/hexMath';
import { hasGunneryAptitude } from '@/utils/gameplay/naturalAptitude';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';
import { viewerKnownSessionUnits } from '@/utils/gameplay/viewerVisibility';

import { BoardOrder } from './BoardOrder';

const LABELS = {
  he: 'HE Bombs',
  cluster: 'Cluster Bombs',
} as const satisfies Record<keyof IBombLoad, string>;

/** One bomb for the hex, of a kind that is still aboard. */
const oneBomb = (hex: IHexCoordinate, left: IBombLoad): IBombDrop => ({
  hex,
  he: left.he > 0 ? 1 : 0,
  cluster: left.he > 0 ? 0 : 1,
});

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
  const left: IBombLoad = {
    he: drops.reduce((sum, { he }) => sum - he, carried.he),
    cluster: drops.reduce((sum, { cluster }) => sum - cluster, carried.cluster),
  };
  const nextHex = targets.find(
    ({ hex }) =>
      drops.some((drop) => hexDistance(drop.hex, hex) === 1) &&
      !drops.some((drop) => coordToKey(drop.hex) === coordToKey(hex)),
  )?.hex;
  const nameOf = (id: string) =>
    session.units.find((unit) => unit.id === id)?.name ?? 'Unknown Unit';
  const change = (at: number, patch: Partial<IBombDrop>) =>
    setDrops(
      drops.map((drop, index) => (index === at ? { ...drop, ...patch } : drop)),
    );

  return (
    <Dialog
      isOpen
      // The controls it is drawn among let clicks through to the map.
      topLayer
      onClose={onClose}
      title="Drop Bombs"
      subtitle={nameOf(attackerId)}
      data-testid="bomb-dialog"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            data-testid="bomb-drop"
            disabled={!plan.ok}
            onClick={() => {
              commit(order);
              onClose();
            }}
          >
            Drop Bombs
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Select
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
        <ul aria-label="Bombed Hexes" className="flex flex-col gap-3">
          {drops.map((drop, at) => {
            const friends = (
              targets.find(
                ({ hex }) => coordToKey(hex) === coordToKey(drop.hex),
              )?.units ?? []
            ).filter(({ side }) => side === own?.side);
            return (
              <li key={at} className="flex flex-col gap-1">
                <div className="flex flex-wrap items-end gap-3">
                  <Select
                    label="Hex"
                    value={coordToKey(drop.hex)}
                    options={targets.map(({ hex, units: below }) => ({
                      value: coordToKey(hex),
                      label: `${hex.q}, ${hex.r}${below.length > 0 ? ` (${below.map(({ id }) => nameOf(id)).join(', ')})` : ''}`,
                    }))}
                    onChange={({ target }) => {
                      const hex = targets.find(
                        (each) => coordToKey(each.hex) === target.value,
                      )?.hex;
                      if (hex) change(at, { hex });
                    }}
                  />
                  {(['he', 'cluster'] as const).map(
                    (type) =>
                      carried[type] > 0 && (
                        <div key={type} className="flex flex-col gap-1">
                          <span
                            aria-hidden="true"
                            className="text-text-theme-secondary text-sm"
                          >
                            {LABELS[type]}
                          </span>
                          <Stepper
                            label={LABELS[type]}
                            className="w-36"
                            value={drop[type]}
                            min={0}
                            max={drop[type] + left[type]}
                            onChange={(count) => change(at, { [type]: count })}
                          />
                        </div>
                      ),
                  )}
                  {drops.length > 1 && (
                    <IconButton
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
              </li>
            );
          })}
        </ul>
        {bombing === 'altitude-bomb' && nextHex && (
          <Button
            variant="secondary"
            disabled={left.he + left.cluster <= 0}
            onClick={() => setDrops([...drops, oneBomb(nextHex, left)])}
          >
            Add Hex
          </Button>
        )}
        {plan.ok ? (
          <p className="text-text-theme-secondary text-sm">
            {plan.toHitNumber > 12
              ? 'Cannot hit the hex'
              : `Each bomb to hit ${Math.max(2, plan.toHitNumber)}+ (${getTwoD6HitProbability(plan.toHitNumber, hasGunneryAptitude(own?.abilities))}%)`}
            . {bombing === 'dive-bomb' && 'The dive costs 2 altitude. '}A bomb
            that misses drifts to another hex.
          </p>
        ) : (
          <Notice>{plan.reason}.</Notice>
        )}
        <p className="text-text-theme-secondary text-xs">
          An HE bomb deals {BOMBS.he.damage} damage to everyone in its hex, a
          cluster bomb {BOMBS.cluster.damage} there and in the six hexes around
          it, friends too. The aircraft fires at nothing else this turn.
        </p>
      </div>
    </Dialog>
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
