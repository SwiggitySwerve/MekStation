/**
 * The hosted player's movement and weapons, derived once per opening roster.
 *
 * A result is shown only under the opening key it was derived for, so a
 * derivation that settles after a reconnect to another match, a seat change
 * or a spectator switch is never shown. Mirror rebuilds that keep the same
 * opening keep the same map, so the planner does not churn. Until a
 * derivation lands the hook returns `undefined` and the planner shows its
 * unavailable fallback.
 *
 * @spec openspec/changes/show-movement-consequences/specs/tactical-movement-intent/spec.md
 */
import { useEffect, useMemo, useRef, useState } from 'react';

import type { NetworkedMovementCapabilities } from '@/components/multiplayer/NetworkedGameSurface.movementPlan';
import type {
  GameSide,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';

import {
  DEFAULT_HOSTED_MOVEMENT_PORTS,
  deriveHostedBattleRoster,
  type IHostedBattleRoster,
  hostedMovementOpeningKey,
  type AssignedCatalogKnowledge,
  type IHostedMovementPorts,
} from './hostedMovementCapabilities';

export interface IUseHostedMovementCapabilitiesInput {
  readonly session: IGameSession | null;
  /** The viewer's verified side; null for a spectator or an unseated viewer. */
  readonly viewer: GameSide | null;
  /** Null while the assigned-copy list is still being read. */
  readonly assigned: AssignedCatalogKnowledge | null;
  readonly ports?: IHostedMovementPorts;
}

interface IOpening {
  readonly key: string;
  readonly session: IGameSession;
  readonly viewer: GameSide | null;
  readonly assigned: AssignedCatalogKnowledge;
}

interface IDerived {
  readonly key: string;
  readonly roster: IHostedBattleRoster;
}

export function useHostedBattleRoster({
  session,
  viewer,
  assigned,
  ports = DEFAULT_HOSTED_MOVEMENT_PORTS,
}: IUseHostedMovementCapabilitiesInput): IHostedBattleRoster | undefined {
  const opening = useMemo((): IOpening | null => {
    if (!session || !assigned) return null;
    const key = hostedMovementOpeningKey(session, viewer, assigned);
    return key === null ? null : { key, session, viewer, assigned };
  }, [session, viewer, assigned]);
  const key = opening?.key ?? null;

  // The derivation runs per key, not per mirror object; it reads the
  // newest opening for that key from here.
  const latestOpening = useRef<IOpening | null>(opening);
  useEffect(() => {
    latestOpening.current = opening;
  }, [opening]);

  const [derived, setDerived] = useState<IDerived | null>(null);

  useEffect(() => {
    const current = latestOpening.current;
    if (key === null || current?.key !== key) return;
    let cancelled = false;
    void deriveHostedBattleRoster(
      current.session,
      current.viewer,
      current.assigned,
      ports,
    )
      .catch(
        (): IHostedBattleRoster => ({
          capabilities: new Map(),
          playerAdapted: [],
        }),
      )
      .then((roster) => {
        if (!cancelled) setDerived({ key, roster });
      });
    return () => {
      cancelled = true;
    };
  }, [key, ports]);

  return derived !== null && derived.key === key ? derived.roster : undefined;
}

export function useHostedMovementCapabilities(
  input: IUseHostedMovementCapabilitiesInput,
): NetworkedMovementCapabilities | undefined {
  return useHostedBattleRoster(input)?.capabilities;
}
