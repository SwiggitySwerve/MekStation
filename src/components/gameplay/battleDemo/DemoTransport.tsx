/** Compact media strip under the demo board.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import React, { useEffect, useRef } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { SvgIcon } from '@/components/ui/SvgIcon';

import type { IDemoPlayback, IDemoStep } from './types';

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
  'inline-flex size-[44px] [@media(min-width:64rem)_and_(min-height:37.5rem)_and_(pointer:fine)]:size-9 shrink-0 p-0! items-center justify-center rounded-md text-text-theme-secondary transition-colors hover:bg-surface-deep hover:text-text-theme-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-transparent';

const PRIMARY_CLASS =
  'inline-flex size-[44px] [@media(min-width:64rem)_and_(min-height:37.5rem)_and_(pointer:fine)]:size-9 shrink-0 p-0! items-center justify-center rounded-full bg-accent text-on-accent transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised';

const glyphs = {
  play: <path d="M7 4.5v15l12.5-7.5L7 4.5Z" fill="currentColor" />,
  pause: <path d="M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z" fill="currentColor" />,
  previous: <path d="M6 5v14M19 5l-9 7 9 7V5Z" />,
  next: <path d="M18 5v14M5 5l9 7-9 7V5Z" />,
  restart: <path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5" />,
  replay: <path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5M10 9v6l5-3-5-3Z" />,
  loop: (
    <path d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3" />
  ),
  holdAtEnd: <path d="M3 12h10M9 7l5 5-5 5M18 5v14M21 5v14" />,
} as const;

function Glyph({ name }: { readonly name: keyof typeof glyphs }) {
  return <SvgIcon size="toolbar">{glyphs[name]}</SvgIcon>;
}

/** Keys reach the demo only when nothing else on the page is focused. */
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
      if (event.key === ' ' || event.key === 'Spacebar') {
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
      aria-label="Step progress"
      aria-valuetext={`Step ${playback.index + 1} of ${total}, ${percent}%`}
      disabled={total === 0}
      onChange={(event) =>
        playback.seek(Number(event.currentTarget.value) / SLIDER_MAX)
      }
      className="accent-accent focus-visible:ring-accent h-[44px] min-w-[64px] flex-1 cursor-pointer focus-visible:ring-2 focus-visible:outline-none lg:pointer-fine:h-9"
    />
  );
}

/** The same commands are inline on a wide display and named in the phone sheet. */
function extraControls(playback: IDemoPlayback, labelled: boolean) {
  const button = (
    icon: keyof typeof glyphs,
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
        labelled
          ? 'text-tactical-text hover:bg-tactical-surface-hover aria-pressed:bg-tactical-primary/15 aria-pressed:text-tactical-primary flex min-h-[44px] w-full items-center gap-2 px-2! py-1! text-left leading-tight!'
          : BUTTON_CLASS +
            ' aria-pressed:bg-accent-muted aria-pressed:text-text-theme-primary'
      }
    >
      <Glyph name={icon} />
      {labelled && (
        <>
          {label}
          {pressed !== undefined && (
            <span
              aria-hidden="true"
              className="ml-auto grid size-[20px] shrink-0 place-items-center rounded border border-current"
            >
              {pressed && <AppIcon name="check" size="inline" />}
            </span>
          )}
        </>
      )}
    </button>
  );
  return {
    restart: button('restart', 'Restart demo', playback.restart),
    replay: button('replay', 'Replay step', () =>
      playback.playStep(playback.index),
    ),
    loop: button(
      'loop',
      'Loop step',
      () => playback.setLoop(!playback.loop),
      playback.loop,
    ),
    hold: button(
      'holdAtEnd',
      'Pause at step end',
      () => playback.setPauseAtStepEnd(!playback.pauseAtStepEnd),
      playback.pauseAtStepEnd,
    ),
    speed: (
      <select
        aria-label="Playback speed"
        title="Playback speed"
        value={String(playback.speed)}
        onChange={(event) =>
          playback.setSpeed(Number(event.currentTarget.value))
        }
        className="border-border-theme bg-surface-base text-text-theme-primary focus-visible:ring-accent h-[44px] w-[calc(3.75em+32px)] rounded-md border bg-size-[22px] bg-position-[right_4px_center] py-0! pr-[28px]! pl-[4px]! text-sm leading-tight tabular-nums focus-visible:ring-2 focus-visible:outline-none lg:pointer-fine:h-9"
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
  const controls = extraControls(playback, true);
  return (
    <div className="divide-tactical-border divide-y px-2">
      <div className="flex items-center gap-2 px-2">
        <span className="text-tactical-text-secondary text-sm">This step</span>
        <StepProgressSlider playback={playback} total={steps.length} />
      </div>
      <label className="flex flex-wrap items-center justify-between gap-2 px-2 py-1 text-sm">
        Speed {controls.speed}
      </label>
      {controls.replay}
      {controls.loop}
      {controls.hold}
      {controls.restart}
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
      ? 'Play again'
      : 'Play';
  const stepButton = (direction: -1 | 1) => {
    const index = playback.index + direction;
    const disabled = index < 0 || index >= total;
    const back = direction < 0;
    const edgeLabel = back ? 'First step' : 'Last step';
    return (
      <button
        type="button"
        aria-label={back ? 'Previous step' : 'Next step'}
        title={disabled ? edgeLabel : demoActionHeading(steps[index], false)}
        aria-keyshortcuts={back ? 'ArrowLeft' : 'ArrowRight'}
        aria-disabled={disabled || undefined}
        className={BUTTON_CLASS}
        onClick={() => {
          if (!disabled) playback.playStep(index);
        }}
      >
        <Glyph name={back ? 'previous' : 'next'} />
      </button>
    );
  };
  const primary = (
    <div
      data-demo-step-controls=""
      className="flex shrink-0 items-center gap-[2px]"
    >
      {stepButton(-1)}
      <button
        type="button"
        aria-label={playLabel}
        title={playLabel + ' (Space)'}
        aria-keyshortcuts="Space"
        className={PRIMARY_CLASS}
        onClick={playback.toggle}
      >
        <Glyph name={playback.playing ? 'pause' : 'play'} />
      </button>
      {stepButton(1)}
    </div>
  );
  if (compact)
    return (
      <div
        role="group"
        aria-label="Demo playback"
        className="bg-tactical-surface border-tactical-border grid grid-cols-[minmax(44px,1fr)_auto_minmax(44px,1fr)] items-center border-t px-[4px] py-[4px]"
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
          aria-label="Playback options"
          title="Playback options"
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

  const controls = extraControls(playback, false);
  return (
    <div
      role="group"
      aria-label="Demo playback"
      className="border-border-theme-subtle bg-surface-raised text-text-theme-primary flex w-full min-w-0 flex-wrap items-center gap-1 border-t px-2 py-0.5"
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
