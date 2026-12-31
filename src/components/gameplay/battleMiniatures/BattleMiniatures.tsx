/** A board outside a live authorized session uses clean non-miniature tactical tokens.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';

import type { IUnitToken } from '@/types/gameplay';

import { logger } from '@/utils/logger';

import type { IBattleMiniature } from './types';

import { useBattleViewer } from '../battleSidesContext';
import { TEAM_PAINT } from '../miniatureAssets/paint';
import {
  useEffectiveMiniatureChoices,
  useMiniaturePaint,
  useWeaponShapes,
} from '../miniatureAssets/preferences';
import { sideLook } from '../sideLook';
import { paintedPalette } from '../tabletop/mechPalette';
import { tabletopMiniature } from '../tabletop/tabletopMiniature';
import { BattleMiniatureContext } from './BattleMiniatureContext';
import { omittedParts } from './omittedParts';
import { miniaturePose } from './pose';
import {
  displayModels,
  type IBattleRoster,
  type IDisplayModel,
} from './requests';

export { useBattleMiniatures } from './BattleMiniatureContext';

type Parts = IBattleMiniature['parts'];
type Loaded = ReadonlyMap<string, Parts>;

/** Max time to hold ready models while sibling fetches are still in flight,
 * so concurrent loads commit together instead of stalling each other's fetches
 * with per-model renders, while slow or failing models never block ready ones. */
const BATCH_MAX_WAIT_MS = 180;

/** The effect only retains current designs, irrespective of how many times
 * a camera moves or how many combatants have the same equipment. */
function useFittedParts(disclosed: readonly IDisplayModel[]): Loaded {
  const [loaded, setLoaded] = useState<Loaded>(() => new Map());
  const pending = useRef(new Map<string, AbortController>());
  const activeLoads = useRef(new Set<AbortController>());
  const queued = useRef(new Map<string, Parts | undefined>());
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const jobs = pending.current;
    const active = activeLoads.current;
    const batch = queued.current;
    return () => {
      if (flushTimer.current !== null) {
        clearTimeout(flushTimer.current);
        flushTimer.current = null;
      }
      batch.clear();
      active.clear();
      jobs.forEach((controller) => controller.abort());
      jobs.clear();
    };
  }, []);
  useEffect(() => {
    const jobs = pending.current;
    const active = activeLoads.current;
    const batch = queued.current;
    const requested = new Map(
      disclosed.map(({ key, request }) => [key, request]),
    );
    for (const key of batch.keys()) {
      if (!requested.has(key)) batch.delete(key);
    }
    for (const [key, job] of jobs) {
      if (requested.has(key)) continue;
      job.abort();
      jobs.delete(key);
      active.delete(job);
    }
    if (Array.from(loaded.keys()).some((key) => !requested.has(key))) {
      setLoaded(
        (current) =>
          new Map([...current].filter(([key]) => requested.has(key))),
      );
    }
    const flushBatch = () => {
      if (flushTimer.current !== null) {
        clearTimeout(flushTimer.current);
        flushTimer.current = null;
      }
      if (batch.size === 0) return;
      const ready = new Map(batch);
      batch.clear();
      setLoaded((current) => {
        // A retry can withdraw a queued fallback before the board ever saw it.
        // Only publish changes to the parts actually on the board.
        let next: Map<string, Parts> | undefined;
        for (const [key, parts] of ready) {
          if (current.get(key) === parts) continue;
          next ??= new Map(current);
          if (parts) next.set(key, parts);
          else next.delete(key);
        }
        return next ?? current;
      });
    };
    const maybeFlush = () => {
      if (batch.size === 0) return;
      if (active.size === 0) {
        flushBatch();
      } else if (flushTimer.current === null) {
        flushTimer.current = setTimeout(flushBatch, BATCH_MAX_WAIT_MS);
      }
    };
    for (const [key, request] of requested) {
      if (loaded.has(key) || jobs.has(key)) continue;
      const controller = new AbortController();
      jobs.set(key, controller);
      const { signal } = controller;
      let hadParts = false;
      let loading = false;
      let arrived = false;
      const retry = () => {
        if (loading) arrived = true;
        else void load();
      };
      const load = async () => {
        loading = true;
        arrived = false;
        active.add(controller);
        let parts: Parts | undefined;
        let unavailable = false;
        try {
          const { loadBattleParts } = await import('./loadBattleParts');
          if (signal.aborted) return;
          parts = await loadBattleParts(request, signal, () => {
            unavailable = true;
          });
        } catch {
          if (!signal.aborted)
            logger.warn(
              'Battle miniature unavailable. Using the tactical token.',
            );
        } finally {
          active.delete(controller);
        }
        if (signal.aborted) {
          maybeFlush();
          return;
        }
        const next = parts?.length ? parts : undefined;
        if (next || hadParts) batch.set(key, next);
        hadParts = next !== undefined;
        loading = false;
        if (parts && !unavailable) {
          window.removeEventListener('online', retry);
          window.removeEventListener('mekstation:miniatures-ready', retry);
        } else if (arrived) void load();
        maybeFlush();
      };
      // An arrival can race a failing request. Coalesce it into one retry,
      // and stop listening as soon as all the visible parts are available.
      window.addEventListener('online', retry, { signal });
      window.addEventListener('mekstation:miniatures-ready', retry, { signal });
      void load();
    }
    maybeFlush();
  }, [disclosed, loaded]);
  return loaded;
}

interface IBattleMiniaturesProps {
  readonly roster: IBattleRoster;
  readonly tokens: readonly IUnitToken[];
  readonly watching?: boolean;
  readonly children: React.ReactNode;
}

export function BattleMiniatures({
  roster,
  tokens,
  watching = false,
  children,
}: IBattleMiniaturesProps): React.ReactElement {
  // Viewer-local: the device mount switch only fills `appearance` for
  // designs without an explicit choice, before the same disclosure gates.
  const choices = useEffectiveMiniatureChoices();
  const shapes = useWeaponShapes();
  const disclosed = useMemo(
    () => displayModels(tokens, roster, choices, shapes),
    [tokens, roster, choices, shapes],
  );
  const loaded = useFittedParts(disclosed);
  const viewer = useBattleViewer();
  const paint = useMiniaturePaint();
  // @spec docs/miniature-weapon-mounts.md
  // Filter synchronously. No previous model or its bounds can be observed
  // during the commit that revokes access, before the effect cleans up.
  const models = useMemo(() => {
    const out = new Map<string, IBattleMiniature>();
    for (const { token, key, own, omitted } of disclosed) {
      const loadedParts = loaded.get(key);
      if (!loadedParts?.length) continue;
      const parts = omittedParts(loadedParts, omitted);
      if (!parts.length) continue;
      out.set(token.unitId, {
        parts,
        pose: miniaturePose(token, tabletopMiniature(token).posture),
        palette: paintedPalette(
          sideLook(token.side, viewer).paint,
          token.isDestroyed,
          own && !watching ? paint : TEAM_PAINT,
        ),
      });
    }
    return out;
  }, [disclosed, loaded, paint, viewer, watching]);
  return (
    <BattleMiniatureContext.Provider value={models}>
      {children}
    </BattleMiniatureContext.Provider>
  );
}

/** The board with its units drawn as miniatures. Without a roster (a board
 * outside a live authorized session) the board comes back unchanged. */
export function withBattleMiniatures(
  board: React.ReactElement,
  sessionId: string,
  tokens: readonly IUnitToken[],
  roster: IBattleRoster | null | undefined,
  watching = false,
): React.ReactElement {
  if (!roster) return board;
  return (
    <BattleMiniatures
      key={sessionId}
      tokens={tokens}
      roster={roster}
      watching={watching}
    >
      {board}
    </BattleMiniatures>
  );
}
