/** The demo's real hex battlefield: scripted terrain and miniatures on the
 * shared map, with camera, projection and selection left to HexMapDisplay.
 * Melee loss badges sit in the foreground, around the drawn name plates.
 * The board reads one boolean from the clock (has the step's result
 * landed?), so it re-renders once per result; DemoMovingUnit paints frames.
 */
import React, { useCallback, useMemo } from 'react';

import { BattleControlHint } from '@/components/gameplay/compactBattle/BattleControlHint';
import { HexMapDisplay } from '@/components/gameplay/HexMapDisplay/HexMapDisplay';
import { GameSide } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import type { IDemoClock, IDemoScenario, IDemoStep } from './types';

import { MovementTraces } from '../turnSequence/MovementTraces';
import {
  DEMO_BOARD_MAP_ID,
  demoBoardTokens,
  demoFinalFacing,
  demoMovingUnit,
  demoMovementTraces,
} from './demoBoardModel';
import { DemoLossBadges } from './DemoContact';
import { DemoMovingUnit } from './DemoMovement';
import { useDemoResult } from './useDemoPlayback';

export interface IDemoBoardProps {
  readonly scenario: IDemoScenario;
  readonly step: IDemoStep;
  readonly clock: IDemoClock;
  readonly reducedMotion: boolean;
  readonly selectedId: string | null;
  readonly onSelect: (id: string | null) => void;
  /** SVG above the units, with heading plates still readable over the impact. */
  readonly children?: React.ReactNode;
  readonly overlay?: React.ReactNode;
}

export function DemoBoard({
  scenario,
  step,
  clock,
  reducedMotion,
  selectedId,
  onSelect,
  overlay,
  children,
}: IDemoBoardProps): React.ReactElement {
  const resolved = useDemoResult(clock, step);
  const moving = resolved ? null : demoMovingUnit(step, reducedMotion);
  const movingId = moving?.token.unitId ?? null;
  const tokens = useMemo(
    () =>
      demoBoardTokens(step, {
        resolved,
        selectedId,
        omitId: movingId,
      }),
    [step, resolved, selectedId, movingId],
  );
  // The ground arrows are the only route drawing: a highlightPath would
  // repeat the pending route as hex fills and step badges under it.
  const routes = useMemo(
    () => demoMovementTraces(scenario, step, resolved),
    [scenario, step, resolved],
  );
  const clearSelection = useCallback(() => onSelect(null), [onSelect]);

  return (
    <div
      className="relative h-full min-h-0 w-full min-w-0 [@media(hover:none)]:[&_[role=tooltip]:not([data-battle-window])]:hidden"
      data-testid="demo-board"
      data-demo-step={step.id}
      data-demo-result={resolved ? 'after' : 'before'}
      data-demo-moving-unit={movingId ?? undefined}
    >
      <BattleControlHint />
      <HexMapDisplay
        mapId={DEMO_BOARD_MAP_ID}
        edgeControls="guided"
        projectionMode="tabletop"
        size={hexagonOf(scenario.radius)}
        hexTerrain={scenario.terrain}
        tokens={tokens}
        selectedHex={null}
        friendlySide={GameSide.Player}
        onTokenClick={onSelect}
        onHexClick={clearSelection}
        svgOverlayChildren={
          <MovementTraces traces={routes} reducedMotion={reducedMotion} />
        }
        effectSvgChildren={
          <>
            {moving && step.move && (
              <DemoMovingUnit
                unit={moving}
                move={step.move}
                finalFacing={demoFinalFacing(step, moving)}
                clock={clock}
                selected={moving.token.unitId === selectedId}
                onSelect={onSelect}
              />
            )}
            {children}
          </>
        }
        foregroundFootprints={!!step.melee?.attack}
        foregroundSvgChildren={
          step.melee?.attack && <DemoLossBadges step={step} clock={clock} />
        }
        overlayChildren={overlay}
        className="h-full w-full"
      />
    </div>
  );
}
