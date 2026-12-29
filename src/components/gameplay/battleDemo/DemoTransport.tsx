/** Compact media strip under the demo board.
 */
import React, { useEffect, useRef } from 'react';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';

import type { IDemoPlayback, IDemoStep } from './types';

import { BattlePlayback } from '../compactBattle/BattlePlayback';
import { battleWindowClass } from '../compactBattle/BattleWindow';
import { demoActionHeading } from './demoInspectorModel';
import { DEMO_SPEEDS } from './demoPlaybackModel';
import { useDemoProgress } from './useDemoPlayback';

export interface IDemoTransportProps {
  readonly steps: readonly IDemoStep[];
  readonly compact?: {
    readonly onOptions: React.MouseEventHandler<HTMLButtonElement>;
    readonly onUnits: React.MouseEventHandler<HTMLButtonElement>;
  };
  readonly playback: IDemoPlayback;
}

const SLIDER_MAX = 1000;

const BUTTON_CLASS =
  'inline-flex size-[44px] [@media(min-width:64rem)_and_(min-height:37.5rem)_and_(pointer:fine)]:size-9 shrink-0 p-0! items-center justify-center rounded-control text-text-theme-secondary transition-colors hover:bg-tactical-text/10 hover:text-text-theme-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tactical-text-strong aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-transparent';

function isUnclaimedKeyTarget(target: EventTarget | null): boolean {
  return (
    target === null ||
    target === document.body ||
    target === document.documentElement
  );
}

function useTransportKeys(playback: IDemoPlayback, total: number): void {
  const latest = useRef({ playback, total });
  useEffect(() => {
    latest.current = { playback, total };
  }, [playback, total]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
      }
      const onStepControl =
        event.target instanceof HTMLButtonElement &&
        event.target.closest('[data-demo-step-controls]');
      if (
        !isUnclaimedKeyTarget(event.target) &&
        !(onStepControl && event.key.startsWith('Arrow'))
      )
        return;
      const { playback: current, total: count } = latest.current;
      if (event.key === ' ') {
        event.preventDefault();
        current.toggle();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        if (current.index < count - 1) current.playStep(current.index + 1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        if (current.index > 0) current.playStep(current.index - 1);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
}

/** Visible per-step position; a finished step says so instead of "100%". */
function StepProgressLabel({
  playback,
  total,
}: {
  readonly playback: IDemoPlayback;
  readonly total: number;
}) {
  const progress = useDemoProgress(playback.clock);
  const complete = total > 0 && progress >= 1;
  return (
    <span
      data-testid="demo-step-progress"
      className="text-text-theme-secondary flex shrink-0 flex-col text-xs leading-tight whitespace-nowrap tabular-nums sm:text-sm"
    >
      <span className="text-text-theme-primary">
        Step {Math.min(playback.index + 1, total)} of {total}
      </span>
      <span>
        {complete ? 'Step complete' : `${Math.round(progress * 100)}% of step`}
      </span>
    </span>
  );
}

function StepProgressSlider({
  playback,
  total,
}: {
  readonly playback: IDemoPlayback;
  readonly total: number;
}) {
  const progress = useDemoProgress(playback.clock);
  const percent = Math.round(progress * 100);
  return (
    <input
      type="range"
      min={0}
      max={SLIDER_MAX}
      step={1}
      value={Math.round(progress * SLIDER_MAX)}
      aria-label="Step Progress"
      aria-valuetext={`Step ${playback.index + 1} of ${total}, ${percent}%`}
      disabled={total === 0}
      onChange={(event) =>
        playback.seek(Number(event.currentTarget.value) / SLIDER_MAX)
      }
      className="accent-accent focus-visible:ring-tactical-text-strong h-[44px] min-w-[64px] flex-1 cursor-pointer focus-visible:ring-2 focus-visible:outline-none [@media(min-width:64rem)_and_(min-height:37.5rem)_and_(pointer:fine)]:h-9"
    />
  );
}

/** The same named icons appear inline or in the compact playback strip. */
function extraControls(playback: IDemoPlayback) {
  const button = (
    icon: AppIconName,
    label: string,
    activate: () => void,
    pressed?: boolean,
  ) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={activate}
      className={
        BUTTON_CLASS +
        ' aria-pressed:text-tactical-text-strong aria-pressed:ring-tactical-text-strong aria-pressed:ring-[1.5px] aria-pressed:ring-inset'
      }
    >
      <AppIcon name={icon} size="toolbar" />
    </button>
  );
  return {
    restart: button('restart', 'Restart Demo', playback.restart),
    replay: button('replay', 'Replay Step', () =>
      playback.playStep(playback.index),
    ),
    loop: button(
      'loop',
      'Loop Step',
      () => playback.setLoop(!playback.loop),
      playback.loop,
    ),
    hold: button(
      'hold-at-end',
      'Pause at Step End',
      () => playback.setPauseAtStepEnd(!playback.pauseAtStepEnd),
      playback.pauseAtStepEnd,
    ),
    speed: (
      <select
        aria-label="Playback Speed"
        title="Playback Speed"
        value={String(playback.speed)}
        onChange={(event) =>
          playback.setSpeed(Number(event.currentTarget.value))
        }
        className="border-edge-box text-text-theme-primary focus-visible:ring-tactical-text-strong rounded-control h-[44px] w-[calc(3.75em+32px)] border bg-transparent bg-size-[22px] bg-position-[right_4px_center] py-0! pr-[32px]! pl-[4px]! text-sm leading-tight tabular-nums focus-visible:ring-2 focus-visible:outline-none [@media(min-width:64rem)_and_(min-height:37.5rem)_and_(pointer:fine)]:h-9"
      >
        {DEMO_SPEEDS.map((speed) => (
          <option key={speed} value={String(speed)}>
            {speed}×
          </option>
        ))}
      </select>
    ),
  };
}

export function DemoPlaybackOptions({
  steps,
  playback,
}: IDemoTransportProps): React.ReactElement {
  const controls = extraControls(playback);
  return (
    <div className="px-[8px]">
      <div className="flex w-[calc(100%-44px)] items-center gap-[8px]">
        <span className="text-tactical-text-secondary text-xs">This Step</span>
        <StepProgressSlider playback={playback} total={steps.length} />
      </div>
      <div className="border-tactical-border flex flex-wrap items-center justify-between border-t">
        {controls.replay}
        {controls.loop}
        {controls.hold}
        {controls.restart}
        {controls.speed}
      </div>
    </div>
  );
}

export function DemoTransport({
  steps,
  playback,
  compact,
}: IDemoTransportProps): React.ReactElement {
  const total = steps.length;
  useTransportKeys(playback, total);
  const playLabel = playback.playing
    ? 'Pause'
    : playback.ended
      ? 'Play Again'
      : 'Play';
  const step = (direction: -1 | 1) => {
    const index = playback.index + direction;
    const disabled = index < 0 || index >= total;
    const back = direction < 0;
    return {
      label: back ? 'Previous Step' : 'Next Step',
      title: disabled
        ? back
          ? 'First Step'
          : 'Last Step'
        : demoActionHeading(steps[index], false),
      shortcut: back ? 'ArrowLeft' : 'ArrowRight',
      keepFocus: true,
      disabled,
      run: () => playback.playStep(index),
    };
  };
  const primary = (
    <div data-demo-step-controls="">
      <BattlePlayback
        playing={playback.playing}
        previous={step(-1)}
        next={step(1)}
        toggle={{
          label: playLabel,
          title: playLabel + ' (Space)',
          shortcut: 'Space',
          run: playback.toggle,
        }}
      />
    </div>
  );
  if (compact)
    return (
      <div
        role="group"
        aria-label="Demo Playback"
        className={battleWindowClass + ' flex items-center justify-between'}
      >
        <button
          type="button"
          aria-label="Units"
          title="Units"
          aria-haspopup="dialog"
          onClick={compact.onUnits}
          className={BUTTON_CLASS + ' justify-self-start'}
        >
          <AppIcon name="mech" size="toolbar" />
        </button>
        {primary}
        <button
          type="button"
          aria-label="Playback Options"
          title="Playback Options"
          aria-haspopup="dialog"
          onClick={compact.onOptions}
          className={BUTTON_CLASS + ' relative justify-self-end'}
        >
          <AppIcon name="settings" size="toolbar" />
          {(playback.loop ||
            playback.pauseAtStepEnd ||
            playback.speed !== 1) && (
            <span className="bg-tactical-primary absolute top-1 right-1 size-2 rounded-full" />
          )}
        </button>
      </div>
    );

  const controls = extraControls(playback);
  return (
    <div
      role="group"
      aria-label="Demo Playback"
      className={
        battleWindowClass +
        ' flex w-full min-w-0 flex-wrap items-center gap-1 px-2 py-1'
      }
    >
      {controls.restart}
      {primary}
      {controls.replay}
      {controls.loop}
      <div className="flex min-w-0 flex-[1_1_16rem] items-center gap-2">
        <StepProgressLabel playback={playback} total={total} />
        <StepProgressSlider playback={playback} total={total} />
        {controls.hold}
        {controls.speed}
      </div>
    </div>
  );
}
