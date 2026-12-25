import React, { useCallback, useEffect, useMemo, useState } from 'react';

import type { IGameEvent, IUnitToken } from '@/types/gameplay';

import {
  useWitnessedEvents,
  visibleUnitIds,
} from '@/components/gameplay/fogVisibility';
import { useTabletopProjection } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { resolveAttackEventEffect } from '@/utils/effects/weaponEffectMap';

import {
  isAttackVisibleToViewer,
  projectileBreakdown,
  queuedEffectDurationMs,
  renderAttackEvent,
  resolveGeometry,
  toSupportedAttackEvent,
  type SupportedAttackEvent,
} from './AttackEffectsLayer.helpers';
import { AttackEffectDefs, AttackEffectStyles } from './primitives';
import { useEventEffects, type ScheduleEffect } from './useEventEffects';

export interface AttackEffectsLayerProps {
  readonly events: readonly IGameEvent[];
  readonly tokens: readonly IUnitToken[];
  readonly mapId: string;
}

export function AttackEffectsLayer({
  events,
  tokens,
  mapId,
}: AttackEffectsLayerProps): React.ReactElement {
  const reducedMotion = usePrefersReducedMotion();
  // Tabletop endpoints sit on the lifted centre; legacy modes keep hexToPixel.
  const hexCenter = useTabletopProjection()?.center;
  const enqueueAnimation = useAnimationQueue((state) => state.enqueue);
  const completeAnimation = useAnimationQueue((state) => state.complete);
  const tokenById = useMemo(() => {
    const byId = new Map<string, IUnitToken>();
    for (const token of tokens) byId.set(token.unitId, token);
    return byId;
  }, [tokens]);

  // Fog: draw an attack only if the viewer could see both ends when it
  // arrived, so an unseen unit's live hex is never drawn.
  const viewerUnitIds = useMemo(() => visibleUnitIds(tokens), [tokens]);
  const isWitnessed = useCallback(
    (event: IGameEvent) => {
      const entry = toSupportedAttackEvent(event);
      return (
        entry === null || isAttackVisibleToViewer(entry.payload, viewerUnitIds)
      );
    },
    [viewerUnitIds],
  );
  const witnessedEvents = useWitnessedEvents(events, isWitnessed) ?? events;
  // ...and only while both ends are still visible: geometry reads each end's
  // current token hex on every render, so an attack whose end drops into fog
  // mid-animation stops drawing instead of following that unit's live hex.
  const effectEvents = useMemo(() => {
    const visible = new Map<IGameEvent, SupportedAttackEvent>();
    for (const event of witnessedEvents) {
      const entry = toSupportedAttackEvent(event);
      if (entry && isAttackVisibleToViewer(entry.payload, viewerUnitIds)) {
        visible.set(event, entry);
      }
    }
    return visible;
  }, [witnessedEvents, viewerUnitIds]);

  // An attack is drawn only while it plays.
  const [playing, setPlaying] = useState<ReadonlySet<string>>(new Set());
  const startAttack = useCallback(
    (event: IGameEvent, schedule: ScheduleEffect) => {
      const entry = effectEvents.get(event);
      if (!entry) return;
      const effect = resolveAttackEventEffect(event);
      if (!effect) return;

      const geometry = resolveGeometry(entry.payload, tokenById, hexCenter);
      if (!geometry) return;

      const breakdown = projectileBreakdown(
        entry.payload,
        effect.projectileCount,
      );
      const durationMs = queuedEffectDurationMs(
        effect,
        breakdown,
        reducedMotion,
      );
      const animationId = `attack-effect:${mapId}:${entry.event.id}`;

      enqueueAnimation({
        id: animationId,
        mapId,
        kind: 'effect',
        eventSequence: entry.event.sequence,
      });

      setPlaying((ids) => new Set(ids).add(event.id));

      const complete = () => {
        completeAnimation(animationId);
        setPlaying((ids) => {
          const rest = new Set(ids);
          rest.delete(event.id);
          return rest;
        });
      };
      schedule(complete, durationMs);
      return complete;
    },
    [
      completeAnimation,
      effectEvents,
      enqueueAnimation,
      hexCenter,
      mapId,
      reducedMotion,
      tokenById,
    ],
  );
  // A shot whose end drops out of sight is over: drawn again when the end comes
  // back, it would start from the beginning.
  useEffect(() => {
    const inSight = new Set(
      Array.from(effectEvents.values(), ({ event }) => event.id),
    );
    // Asked first: setting even the same state would draw the page once more.
    if (Array.from(playing).every((id) => inSight.has(id))) return;
    setPlaying(
      (ids) => new Set(Array.from(ids).filter((id) => inSight.has(id))),
    );
  }, [effectEvents, playing]);
  useEventEffects(mapId, events, startAttack);

  return (
    <g
      pointerEvents="none"
      style={{ pointerEvents: 'none' }}
      data-testid="attack-effects-layer"
      data-map-id={mapId}
    >
      <AttackEffectStyles />
      <AttackEffectDefs />
      {Array.from(
        effectEvents.values(),
        (entry) =>
          playing.has(entry.event.id) &&
          renderAttackEvent(
            entry,
            tokenById,
            reducedMotion,
            resolveAttackEventEffect(entry.event),
            hexCenter,
          ),
      )}
    </g>
  );
}

export default AttackEffectsLayer;
