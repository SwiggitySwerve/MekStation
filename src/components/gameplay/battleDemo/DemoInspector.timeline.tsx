/** Chronological step list and effect picker for the guided battle inspector.
 */
import React, { useLayoutEffect, useMemo, useRef } from 'react';

import { LogSign } from '@/components/ui/Log';
import { abbreviateBattleWeapon } from '@/utils/equipment/equipmentNameAbbreviations';

import type { IDemoPlayback, IDemoScenario, IDemoStep } from './types';

import scroll from '../compactBattle/BattleScroll.module.css';
import { BattleScrollRim } from '../compactBattle/BattleScrollRim';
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
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tactical-text-strong focus-visible:ring-inset';

/** The rim and the scroll viewport share a whole number of rows. */
export function InspectorList({
  listRef,
  children,
  units = false,
}: React.PropsWithChildren<{
  readonly listRef: React.RefObject<HTMLDivElement | null>;
  readonly units?: boolean;
}>): React.ReactElement {
  return (
    <div className={styles.timeline}>
      <div className={styles.track}>
        <BattleScrollRim className={scroll.rim} />
        <div
          ref={listRef}
          data-battle-scroll=""
          className={units ? styles.units : styles.steps}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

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
    <div className="min-w-0 flex-1">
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
        className={`text-tactical-text hover:text-tactical-text-strong h-[44px] w-full min-w-0 cursor-pointer border-0 bg-transparent bg-size-[20px] bg-position-[right_4px_center] py-0! pr-[24px]! pl-[4px]! text-sm leading-tight disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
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
    <InspectorList listRef={listRef}>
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
    </InspectorList>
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
        className="border-tactical-border text-tactical-text-muted flex h-[var(--demo-line)] snap-start items-center border-b px-2 text-sm font-semibold tracking-wider uppercase"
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
                className={`block! w-full rounded-none! p-0! text-left transition-colors ${FOCUS_RING} ${
                  active
                    ? 'border-l-tactical-text-strong border-l-4 font-semibold'
                    : 'hover:text-tactical-text-strong border-l-4 border-l-transparent'
                }`}
              >
                {lines.map((weapon, n) => (
                  <span
                    key={`${step.id}-${n}`}
                    data-log-line=""
                    className={`${styles.row} border-tactical-border/60 min-h-[var(--demo-line)] snap-start border-b px-[8px]`}
                  >
                    <span
                      aria-hidden="true"
                      className={`text-right tabular-nums ${
                        active
                          ? 'text-tactical-text-strong'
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

/** The outer span keeps its place in the columns. */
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
          className="text-tactical-text-secondary font-normal whitespace-nowrap no-underline"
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
    else
      right = <LogSign icon="no-melee" word="Pass" title="Pass Early Melee" />;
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
        <span className="text-tactical-text-secondary font-normal">
          {detail}
        </span>
      )}
    </>
  );
}
