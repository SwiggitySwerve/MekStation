/** Chronological step list and effect picker for the guided battle inspector.
 */
import React, { useLayoutEffect, useMemo, useRef } from 'react';

import { LogSign } from '@/components/ui/Log';
import { abbreviateBattleWeapon } from '@/utils/equipment/equipmentNameAbbreviations';

import type { IDemoPlayback, IDemoScenario, IDemoStep } from './types';

import { movementTypeLabel } from '../movementTypeLabels';
import styles from './DemoActionLine.module.css';
import { DemoAttackPair } from './DemoAttackPair';
import { DemoCallsign } from './DemoCallsign';
import {
  DEMO_EFFECT_GROUP_ORDER,
  demoAttack,
  type IDemoAttack,
  demoUnitName,
  DemoStepKind,
  type IDemoTurnGroup,
  demoEffectCues,
  groupStepsByTurn,
  followInspectorRow,
  stepKind,
} from './demoInspectorModel';
import { demoStage } from './DemoPhaseRail';
import { StepIcon } from './DemoStepIcon';
import { hexCount, initiativeLabels } from './scenario.script';

export const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tactical-primary focus-visible:ring-inset';

export function DemoEffectPicker({
  scenario,
  playback,
}: {
  readonly scenario: IDemoScenario;
  readonly playback: IDemoPlayback;
}): React.ReactElement {
  const cues = useMemo(() => demoEffectCues(scenario.steps), [scenario.steps]);
  const pickerId = React.useId();
  return (
    <div className="min-w-0 flex-[1_1_100px]">
      <label htmlFor={pickerId} className="sr-only">
        Jump to Effect
      </label>
      <select
        id={pickerId}
        // Always reset to the placeholder so choosing the same cue replays it.
        value=""
        disabled={cues.length === 0}
        onChange={(event) => {
          const cue = cues.find((c) => c.stepId === event.target.value);
          if (cue) playback.playStep(cue.index);
        }}
        className={`border-tactical-border bg-tactical-surface text-tactical-text hover:bg-tactical-surface-hover h-8 w-full min-w-0 cursor-pointer rounded-md border bg-size-[22px] bg-position-[right_4px_center] py-0! pr-[28px]! pl-[6px]! text-[length:min(.875rem,5cqi)]! leading-tight disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:h-[44px] ${FOCUS_RING}`}
      >
        <option value="" disabled>
          Jump to…
        </option>
        {DEMO_EFFECT_GROUP_ORDER.map((group) => {
          const inGroup = cues.filter((cue) => cue.group === group);
          if (inGroup.length === 0) return null;
          return (
            <optgroup key={group} label={group}>
              {inGroup.map((cue) => (
                <option key={cue.stepId} value={cue.stepId}>
                  {cue.label}
                </option>
              ))}
            </optgroup>
          );
        })}
      </select>
    </div>
  );
}

export function DemoTimelinePanel({
  scenario,
  playback,
  visible,
}: {
  readonly scenario: IDemoScenario;
  readonly playback: IDemoPlayback;
  readonly visible: boolean;
}): React.ReactElement {
  const groups = useMemo(
    () => groupStepsByTurn(scenario.steps),
    [scenario.steps],
  );
  const listRef = useRef<HTMLDivElement>(null);
  const activeIndex = playback.index;

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!visible || !list) return;
    const row = list.querySelector<HTMLElement>(
      `[data-step-index="${activeIndex}"]`,
    );
    if (row) return followInspectorRow(list, row);
    return undefined;
  }, [activeIndex, visible]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        ref={listRef}
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain"
      >
        {groups.length === 0 ? (
          <p className="text-tactical-text-muted px-3 py-6 text-center text-sm">
            No steps in this battle.
          </p>
        ) : (
          groups.map((group) => (
            <TurnGroup
              key={`${group.turn}-${group.entries[0].index}`}
              group={group}
              activeIndex={activeIndex}
              onPlay={playback.playStep}
            />
          ))
        )}
      </div>
    </div>
  );
}

function TurnGroup({
  group,
  activeIndex,
  onPlay,
}: {
  readonly group: IDemoTurnGroup;
  readonly activeIndex: number;
  readonly onPlay: (index: number) => void;
}): React.ReactElement {
  const headingId = React.useId();
  return (
    <div role="group" aria-labelledby={headingId}>
      <h3
        id={headingId}
        className="bg-tactical-surface-raised border-tactical-border text-tactical-text-muted sticky top-0 z-10 flex h-[clamp(22px,1.375rem,30px)] items-center border-b px-2.5 text-[min(0.6875rem,18px)] font-semibold tracking-wider uppercase"
      >
        Turn {group.turn}
      </h3>
      <ol>
        {group.entries.map(({ step, index }) => {
          const active = index === activeIndex;
          const kind = stepKind(step);
          const stage = demoStage(step);
          const attack = demoAttack(step);
          const target = attack && demoUnitName(step, attack.target);
          const source = attack && demoUnitName(step, attack.source);
          // One selectable step per salvo, one aligned line per weapon.
          const lines = step.declaration?.weapons ?? [step.shot?.weaponName];
          const label = [
            step.title,
            source && !step.title.includes(source) && 'From ' + source,
            target && !step.title.includes(target) && 'Target ' + target,
            (step.declaration || step.shot) &&
              attack &&
              !step.title.includes(attack.action) &&
              attack.action,
            kind === DemoStepKind.Melee && 'Melee Attack',
            stage,
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <li key={step.id}>
              <button
                type="button"
                data-step-index={index}
                title={label}
                aria-label={label}
                aria-current={active ? 'step' : undefined}
                onClick={() => onPlay(index)}
                className={`block! w-full scroll-mt-[clamp(22px,1.375rem,30px)] rounded-none! p-0! text-left transition-colors ${FOCUS_RING} ${
                  active
                    ? 'bg-tactical-primary/15 font-semibold shadow-[inset_3px_0_0_var(--color-tactical-primary)]'
                    : 'hover:bg-tactical-surface-hover'
                }`}
              >
                {lines.map((weapon, n) => (
                  <span
                    key={`${step.id}-${n}`}
                    data-log-line=""
                    className={`${styles.row} border-tactical-border/60 min-h-[28px] border-b px-[8px] pointer-coarse:min-h-[44px]`}
                  >
                    <span
                      aria-hidden="true"
                      className={`text-right text-[min(0.6875rem,14px)] tabular-nums ${
                        active
                          ? 'text-tactical-primary'
                          : 'text-tactical-text-muted'
                      }`}
                    >
                      {n === 0 ? index + 1 : null}
                    </span>
                    <TimelineAction
                      step={step}
                      attack={attack}
                      weapon={weapon}
                    />
                  </span>
                ))}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** A word the row's middle icon already shows: read out, not drawn. The
 * outer span keeps its place in the columns. */
function readOnly(word: string): React.ReactElement {
  return (
    <span className="relative">
      <span className="sr-only">{word}</span>
    </span>
  );
}

/** Keep the two sides and the action in the same tracks for every event.
 * The row's accessible name and tooltip retain the complete narration. */
function TimelineAction({
  step,
  attack,
  weapon,
}: {
  readonly step: IDemoStep;
  readonly attack?: IDemoAttack;
  readonly weapon?: string;
}): React.ReactElement {
  if (attack) {
    return (
      <>
        <DemoAttackPair step={step} attack={attack} timeline />
        <abbr
          className="text-tactical-text-secondary font-medium whitespace-nowrap no-underline"
          data-log-weapon={weapon ? '' : undefined}
          title={weapon ?? attack.action}
        >
          {weapon ? (
            abbreviateBattleWeapon(weapon)
          ) : step.melee?.attack ? (
            <LogSign
              icon={
                step.melee.attack === 'dfa'
                  ? 'death-from-above'
                  : step.melee.attack
              }
              word={step.melee.attack === 'dfa' ? 'DFA' : attack.action}
            />
          ) : (
            attack.action
          )}
        </abbr>
      </>
    );
  }
  const { initiative, move, melee, lock, actorId } = step;
  let left: React.ReactNode = 'T' + step.turn;
  let right: React.ReactNode = step.title;
  let detail: string | undefined;
  if (move && actorId) {
    left = <DemoCallsign step={step} id={actorId} />;
    right = readOnly(movementTypeLabel(move.mode));
    detail = hexCount(move.path.length - 1);
  } else if (initiative) {
    const { side, choice, score } = initiativeLabels(initiative);
    left = side;
    right = (
      <LogSign
        icon={choice === 'Lead' ? 'first' : 'skip-forward'}
        word={choice}
        title={choice}
      />
    );
    detail = score;
  } else if (lock) {
    left = readOnly('Lock');
    right = lock === 'movement' ? 'Movement' : 'Shooting';
  } else if (melee) {
    left = actorId ? (
      <DemoCallsign step={step} id={actorId} />
    ) : (
      demoStage(step)
    );
    if (!actorId) right = readOnly('None');
    else if (melee.window !== 'early') right = readOnly('Pass');
    else right = <LogSign icon="pause" word="Hold" title="Hold" />;
  } else if (step.heat) {
    right = readOnly(demoStage(step));
  }
  return (
    <>
      <span className={styles.pair}>
        <span>{left}</span>
        <StepIcon kind={stepKind(step)} />
        <span className={detail ? undefined : 'col-span-2'}>{right}</span>
      </span>
      {detail && (
        <span className="text-tactical-text-secondary font-medium">
          {detail}
        </span>
      )}
    </>
  );
}
