/** Scripted figures never consult a player roster or saved appearance choices.
 */
import React, { useEffect, useMemo, useState } from 'react';

import { logger } from '@/utils/logger';

import type { IBattleMiniature } from '../battleMiniatures/types';
import type { DemoTeamSize, IDemoClock, IDemoStep } from './types';

import { BattleMiniatureContext } from '../battleMiniatures/BattleMiniatureContext';
import { boardScale } from '../battleMiniatures/boardScale';
import { miniaturePose } from '../battleMiniatures/pose';
import { useBattleViewer } from '../battleSidesContext';
import { sideLook } from '../sideLook';
import { sculptPalette } from '../tabletop/mechPalette';
import { tabletopMiniature } from '../tabletop/tabletopMiniature';
import { demoCast } from './scenario.cast';
import { demoFrames } from './types';
import { useDemoResult } from './useDemoPlayback';

type Parts = IBattleMiniature['parts'];

/** One subscription per cast member, independent of the playback clock. */
function useDemoPrints(teamSize: DemoTeamSize) {
  const [prints, setPrints] = useState<ReadonlyMap<string, Parts>>(
    () => new Map(),
  );
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      const [{ stockModel }, { loadModel }] = await Promise.all([
        import('../miniatureAssets/catalog'),
        import('../miniatureAssets/load'),
      ]);
      if (signal.aborted) return;
      await Promise.all(
        demoCast(teamSize).map(async ({ id, boardReference, tonnage }) => {
          const asset = stockModel(
            boardReference,
            undefined,
            undefined,
            boardReference,
          );
          if (!asset) return;
          const parts = await loadModel(asset, 'board', signal);
          if (signal.aborted || !parts?.length) return;
          const scaled = boardScale(parts, tonnage);
          setPrints((current) => new Map(current).set(id, scaled));
        }),
      );
    };
    void load().catch(() => {
      if (!signal.aborted)
        logger.warn(
          'Some guided battle figures are unavailable. Showing tactical markers.',
        );
    });
    return () => controller.abort();
  }, [teamSize]);
  return prints;
}

interface IDemoFiguresProps {
  readonly teamSize: DemoTeamSize;
  readonly step: IDemoStep;
  readonly clock: IDemoClock;
  readonly children: React.ReactNode;
}

export function DemoFigures({
  teamSize,
  step,
  clock,
  children,
}: IDemoFiguresProps): React.ReactElement {
  const viewer = useBattleViewer();
  const prints = useDemoPrints(teamSize);
  const resolved = useDemoResult(clock, step);
  const frames = demoFrames(step);
  const units = resolved ? frames.after : frames.before;
  const models = useMemo(() => {
    const visible = new Map<string, IBattleMiniature>();
    for (const { token } of units) {
      const parts = prints.get(token.unitId);
      if (!parts) continue;
      visible.set(token.unitId, {
        parts,
        pose: miniaturePose(token, tabletopMiniature(token).posture),
        palette: sculptPalette(
          sideLook(token.side, viewer).paint,
          token.isDestroyed,
        ),
      });
    }
    return visible;
  }, [prints, units, viewer]);
  return (
    <BattleMiniatureContext.Provider value={models}>
      {children}
    </BattleMiniatureContext.Provider>
  );
}
