import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import type { IDemoWeaponSpec } from '@/components/gameplay/battleDemo/scenario.cast';
import type { DemoTeamSize } from '@/components/gameplay/battleDemo/types';

import { DemoActionSheet } from '@/components/gameplay/battleDemo/DemoActionSheet';
import { DemoBoard } from '@/components/gameplay/battleDemo/DemoBoard';
import { DemoEffects } from '@/components/gameplay/battleDemo/DemoEffects';
import { DemoFigures } from '@/components/gameplay/battleDemo/DemoFigures';
import {
  DemoInspector,
  DemoInspectorTab,
} from '@/components/gameplay/battleDemo/DemoInspector';
import { DemoNarration } from '@/components/gameplay/battleDemo/DemoNarration';
import { DemoPhaseRail } from '@/components/gameplay/battleDemo/DemoPhaseRail';
import {
  DemoSheet,
  DemoTool,
} from '@/components/gameplay/battleDemo/DemoSheet';
import {
  DemoTransport,
  DemoPlaybackOptions,
} from '@/components/gameplay/battleDemo/DemoTransport';
import { createDemoScenario } from '@/components/gameplay/battleDemo/scenario';
import { useDemoPlayback } from '@/components/gameplay/battleDemo/useDemoPlayback';
import { AppIcon } from '@/components/ui/AppIcon';
import { useMediaQuery } from '@/utils/responsive';

import styles from './GuidedBattleViewer.module.css';

interface IViewerProps {
  readonly teamSize: DemoTeamSize;
  readonly catalog: readonly IDemoWeaponSpec[];
  readonly status: HTMLDivElement | null;
}

export default function GuidedBattleViewer({
  teamSize,
  catalog,
  status,
}: IViewerProps): React.ReactElement {
  const scenario = useMemo(
    () => createDemoScenario(teamSize, catalog),
    [teamSize, catalog],
  );
  const [selectedId, onSelect] = useState<string | null>(null);
  const playback = useDemoPlayback(scenario.steps);
  const step = scenario.steps[playback.index];
  const { clock, reducedMotion } = playback;
  const actionRef = useRef<HTMLElement>(null);
  const wide = useMediaQuery('(min-width: 64rem) and (min-height: 37.5rem)');
  const [tool, setTool] = useState<DemoTool | null>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  // Selecting a log entry redirects focus to the newly selected action.
  const restoreFocus = useCallback(() => {
    // The sheet releases its controls as React removes the dialog.
    // Focus the opener after that commit makes the controls visible again.
    const opener = returnTo.current;
    queueMicrotask(() => opener?.focus({ preventScroll: true }));
  }, []);

  useEffect(() => {
    if (wide) setTool(null);
  }, [wide]);

  const show = (next: DemoTool, opener: HTMLElement | null) => {
    if (playback.playing) playback.toggle();
    returnTo.current = opener;
    setTool(next);
  };
  const open =
    (next: DemoTool) => (event: React.MouseEvent<HTMLButtonElement>) =>
      show(next, event.currentTarget);
  const selectFromMap = (id: string | null) => {
    onSelect(id);
    if (!wide && id) show(DemoTool.Roster, actionRef.current);
  };
  const close = () => setTool(null);
  const openReview = (index: number) => {
    if (tool) {
      returnTo.current = actionRef.current;
      close();
    } else actionRef.current?.focus({ preventScroll: true });
    playback.playStep(index);
  };
  const sheetPlayback = {
    ...playback,
    playStep: openReview,
    restart: () => {
      close();
      playback.restart();
    },
  };
  const steps = scenario.steps;
  const overlay = (
    <div
      className={styles.viewer}
      data-wide={wide}
      data-sheet={tool && tool !== DemoTool.Details ? tool : undefined}
      data-details={tool === DemoTool.Details || undefined}
    >
      <div
        className={styles.headerSpace}
        data-map-fit-inset
        aria-hidden="true"
      />
      {wide && (
        <div className={styles.phases} data-map-fit-inset>
          <DemoPhaseRail steps={steps} playback={playback} />
        </div>
      )}
      <div className={styles.clear} data-testid="demo-clear-map" />
      <div className={styles.caption} data-map-fit-inset>
        {!wide &&
          status &&
          createPortal(
            <>
              <div
                className={styles.progress + ' bg-tactical-border h-0.5'}
                role="progressbar"
                aria-label="Battle Progress"
                aria-valuemin={1}
                aria-valuemax={steps.length}
                aria-valuenow={playback.index + 1}
              >
                <div
                  className="bg-tactical-primary h-full"
                  style={{
                    width: ((playback.index + 1) / steps.length) * 100 + '%',
                  }}
                />
              </div>
              <DemoPhaseRail
                steps={steps}
                playback={playback}
                onOpen={open(DemoTool.Stage)}
              />
              <button
                type="button"
                title="Battle Log"
                aria-haspopup="dialog"
                aria-label={`Battle Log, step ${playback.index + 1}/${steps.length}`}
                onClick={open(DemoTool.Log)}
                className="text-tactical-text-secondary hover:text-tactical-primary inline-flex h-[44px] min-w-[44px] shrink-0 items-center gap-[4px] p-0! text-sm leading-tight! tabular-nums"
              >
                <AppIcon name="notebook" size="control" /> {playback.index + 1}/
                {steps.length}
              </button>
            </>,
            status,
          )}
        <DemoNarration
          step={step}
          clock={clock}
          actionRef={actionRef}
          compact={!wide}
          onDetails={open(DemoTool.Details)}
        />
        {tool === DemoTool.Details && (
          <DemoActionSheet
            step={step}
            clock={clock}
            restoreFocus={restoreFocus}
            onClose={close}
          />
        )}
      </div>
      <div className={styles.playback} data-map-fit-inset>
        <DemoTransport
          steps={steps}
          playback={playback}
          compact={
            wide
              ? undefined
              : {
                  onOptions: open(DemoTool.Options),
                  onUnits: open(DemoTool.Roster),
                }
          }
        />
      </div>
      {wide && (
        <div className={styles.inspector} data-map-fit-inset>
          <DemoInspector
            {...{ scenario, playback, selectedId, onSelect }}
            onReview={openReview}
          />
        </div>
      )}
    </div>
  );
  // Keep the dialog in the map's overlay tree even when the browser places
  // it in the top layer. The labels can then move clear of its actual bounds.
  const boardTools = (
    <>
      {overlay}
      {!wide && tool && tool !== DemoTool.Details && (
        <DemoSheet tool={tool} restoreFocus={restoreFocus} onClose={close}>
          {tool === DemoTool.Stage && (
            <DemoPhaseRail steps={steps} playback={sheetPlayback} expanded />
          )}
          {tool === DemoTool.Options && (
            <DemoPlaybackOptions steps={steps} playback={sheetPlayback} />
          )}
          {(tool === DemoTool.Log || tool === DemoTool.Roster) && (
            <DemoInspector
              {...{ scenario, selectedId, onSelect }}
              playback={sheetPlayback}
              initialTab={
                tool === DemoTool.Roster
                  ? DemoInspectorTab.Units
                  : DemoInspectorTab.Timeline
              }
            />
          )}
        </DemoSheet>
      )}
    </>
  );
  return (
    <DemoFigures {...{ teamSize, step, clock }}>
      <DemoBoard
        {...{ scenario, step, clock, reducedMotion, selectedId }}
        onSelect={selectFromMap}
        overlay={boardTools}
      >
        <DemoEffects {...{ step, clock, reducedMotion }} />
      </DemoBoard>
    </DemoFigures>
  );
}
