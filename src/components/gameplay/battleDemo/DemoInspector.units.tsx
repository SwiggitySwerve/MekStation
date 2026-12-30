/** Live roster for both teams in the guided battle inspector.
 */
import React, { useLayoutEffect, useRef } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';

import { useBattleViewer } from '../battleSidesContext';
import { sideLook } from '../sideLook';
import styles from './DemoActionLine.module.css';
import { FOCUS_RING, InspectorList } from './DemoInspector.timeline';
import {
  type IDemoUnitChange,
  demoUnitChange,
  demoUnitName,
  impactLabel,
  isDemoUnitDestroyed,
  followInspectorRow,
  splitDemoTeams,
} from './demoInspectorModel';
import {
  DemoImpact,
  demoFrames,
  type IDemoScenario,
  type IDemoPlayback,
  type IDemoStep,
  type IDemoUnit,
} from './types';
import { useDemoResult } from './useDemoPlayback';

export function DemoUnitsPanel({
  scenario,
  playback,
  selectedId,
  onSelect,
  onReview,
  visible,
}: {
  readonly scenario: IDemoScenario;
  readonly playback: IDemoPlayback;
  readonly selectedId: string | null;
  readonly onSelect: (id: string | null) => void;
  readonly onReview: (index: number) => void;
  readonly visible: boolean;
}): React.ReactElement {
  const step = scenario.steps[playback.index];
  const resultShown = useDemoResult(playback.clock, step);
  const viewer = useBattleViewer();
  const listRef = useRef<HTMLDivElement>(null);

  // A manual selection takes precedence over following the current action.
  // Moving the scroll position never changes the selection or steals focus.
  const followed =
    selectedId ??
    step?.shot?.payload.targetId ??
    step?.melee?.targetId ??
    step?.actorId;
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!visible || !list || !followed) return;
    const row = Array.from(
      list.querySelectorAll<HTMLElement>('[data-unit-id]'),
    ).find((el) => el.dataset.unitId === followed);
    if (row) return followInspectorRow(list, row);
    return undefined;
  }, [followed, visible]);

  if (!step) {
    return (
      <p className="text-tactical-text-muted px-3 py-6 text-center text-sm">
        No units in this battle.
      </p>
    );
  }

  const frames = demoFrames(step);
  const units = resultShown ? frames.after : frames.before;
  const teams = splitDemoTeams(units);
  const renderTeam = (
    label: string,
    members: readonly IDemoUnit[],
    dot: string,
  ) => (
    <TeamSection
      label={label}
      dotClass={dot}
      members={members}
      step={step}
      resultShown={resultShown}
      selectedId={selectedId}
      onSelect={onSelect}
    />
  );

  return (
    <InspectorList listRef={listRef} units>
      {step.review && (
        <p className="sr-only">
          Shot Review · {step.review.number} of {step.review.count}
        </p>
      )}
      {renderTeam(
        'Allied',
        teams.allied,
        sideLook(GameSide.Player, viewer).markClass,
      )}
      {renderTeam(
        'Opposing',
        teams.opposing,
        sideLook(GameSide.Opponent, viewer).markClass,
      )}
      {resultShown && step.volley && (
        <VolleyBreakdown
          scenario={scenario}
          volley={step.volley}
          lock={step}
          onReview={onReview}
        />
      )}
      <p className="text-tactical-text-secondary px-[8px] py-[4px] text-xs">
        Fictional units. Models illustrate roles.
      </p>
    </InspectorList>
  );
}

function VolleyBreakdown({
  scenario,
  volley,
  lock,
  onReview,
}: {
  readonly scenario: IDemoScenario;
  readonly volley: NonNullable<IDemoStep['volley']>;
  readonly lock: IDemoStep;
  readonly onReview: (index: number) => void;
}) {
  const reviews = new Map(
    scenario.steps.flatMap((step, index) =>
      step.review && step.shot ? [[step.shot, index] as const] : [],
    ),
  );
  return (
    <section
      aria-label="Volley Results"
      data-testid="demo-volley-breakdown"
      className={styles.reviews}
    >
      <h3 className="text-tactical-text-muted px-3 py-1 text-xs font-semibold tracking-wide uppercase">
        Review Shots
      </h3>
      {volley.map((shot) => {
        const { attackerId, targetId, hit, roll, toHitNumber } = shot.payload;
        // The lock and its review point at the same scripted shot.
        const review = reviews.get(shot) ?? -1;

        return (
          <button
            key={shot.payload.weaponId + '/' + attackerId}
            type="button"
            disabled={review < 0}
            onClick={() => onReview(review)}
            className={`hover:text-tactical-text-strong border-tactical-border block min-h-11 w-full border-t px-3 py-1 text-left text-xs ${FOCUS_RING}`}
          >
            <span className="text-tactical-text-strong block font-semibold">
              {demoUnitName(lock, attackerId)} → {demoUnitName(lock, targetId)}
            </span>
            <span className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span>{shot.weaponName}</span>
              <span
                className={
                  hit ? 'text-tactical-primary' : 'text-tactical-text-muted'
                }
              >
                {shot.impact === DemoImpact.Engine && (
                  <span className="sr-only">Hit · </span>
                )}
                {impactLabel(shot.impact)}
              </span>
            </span>
            <span className="text-tactical-text-muted block tabular-nums">
              Needed {toHitNumber}+ · Rolled {roll}
            </span>
          </button>
        );
      })}
    </section>
  );
}

function TeamSection({
  label,
  dotClass,
  members,
  step,
  resultShown,
  selectedId,
  onSelect,
}: {
  readonly label: string;
  readonly dotClass: string;
  readonly members: readonly IDemoUnit[];
  readonly step: IDemoStep;
  readonly resultShown: boolean;
  readonly selectedId: string | null;
  readonly onSelect: (id: string | null) => void;
}): React.ReactElement {
  const headingId = React.useId();
  const down = members.filter(isDemoUnitDestroyed).length;
  return (
    <div role="group" aria-labelledby={headingId}>
      <div
        className={`${styles.team} border-tactical-border text-tactical-text-muted flex h-7 items-center gap-2 border-b px-3 text-xs font-semibold tracking-wider uppercase`}
      >
        <span aria-hidden="true" className={`size-2 ${dotClass}`} />
        <h3 id={headingId}>{label}</h3>
        <span className="ml-auto font-normal tracking-normal normal-case tabular-nums">
          {members.length} {members.length === 1 ? 'unit' : 'units'}
          {down > 0 ? ` · ${down} down` : ''}
        </span>
      </div>
      <ul>
        {members.map((unit) => (
          <li key={unit.token.unitId}>
            <UnitRow
              unit={unit}
              dotClass={dotClass}
              change={
                resultShown ? demoUnitChange(step, unit.token.unitId) : null
              }
              selected={selectedId === unit.token.unitId}
              onSelect={onSelect}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function UnitRow({
  unit,
  dotClass,
  change,
  selected,
  onSelect,
}: {
  readonly unit: IDemoUnit;
  readonly dotClass: string;
  readonly change: IDemoUnitChange | null;
  readonly selected: boolean;
  readonly onSelect: (id: string | null) => void;
}): React.ReactElement {
  const { token } = unit;
  const destroyed = isDemoUnitDestroyed(unit);
  return (
    <button
      type="button"
      data-unit-id={token.unitId}
      aria-pressed={selected}
      onClick={() => onSelect(selected ? null : token.unitId)}
      className={`${styles.unit} border-tactical-border flex w-full flex-col gap-0.5 border-b text-left transition-colors ${FOCUS_RING} ${
        selected
          ? 'border-l-tactical-text-strong border-l-4'
          : 'hover:text-tactical-text-strong'
      }`}
    >
      <span className={styles.status}>
        <span aria-hidden="true" className={`${styles.side} ${dotClass}`} />
        <span
          className={`${styles.name} text-sm font-normal [overflow-wrap:anywhere] ${
            destroyed
              ? 'text-tactical-text-muted line-through'
              : 'text-tactical-text-strong'
          }`}
        >
          {token.name}
        </span>
        <span className="text-tactical-text-muted shrink-0 text-xs">
          {token.designation}
        </span>
        <span className="ml-auto">
          {destroyed ? (
            <span className="text-tactical-danger text-xs font-semibold tracking-wide uppercase">
              <span>Destroyed</span>
              {token.armorPipState?.locations.centerTorso === 'destroyed' &&
                ' · Center Torso'}
            </span>
          ) : (
            <span className="text-tactical-text-secondary inline-flex items-center gap-1 text-xs tabular-nums">
              <AppIcon
                name="flame"
                size="inline"
                className="text-tactical-warning"
              />
              Heat {unit.heat} <Delta value={change?.heat ?? 0} />
            </span>
          )}
        </span>
      </span>
      <Gauge
        label="Armor"
        value={unit.armor}
        max={unit.maxArmor}
        delta={change?.armor ?? 0}
        barClass="bg-tactical-primary"
      />
      <Gauge
        label="Internal"
        value={unit.structure}
        max={unit.maxStructure}
        delta={change?.structure ?? 0}
        barClass="bg-tactical-warning"
      />
      {unit.loadout.length > 0 ? (
        <span
          className={`${styles.loadout} text-tactical-text-muted text-xs leading-snug [overflow-wrap:anywhere] ${destroyed ? 'line-through' : ''}`}
        >
          {unit.loadout.join(' · ')}
        </span>
      ) : null}
    </button>
  );
}

function Delta({
  value,
}: {
  readonly value: number;
}): React.ReactElement | null {
  if (value === 0) return null;
  const tone = value < 0 ? 'text-tactical-danger' : 'text-tactical-warning';
  return (
    <span className={`${tone} font-normal tabular-nums`}>
      {value > 0 ? `+${value}` : `\u2212${Math.abs(value)}`}
    </span>
  );
}

function Gauge({
  label,
  value,
  max,
  delta,
  barClass,
}: {
  readonly label: string;
  readonly value: number;
  readonly max: number;
  readonly delta: number;
  readonly barClass: string;
}): React.ReactElement {
  const percent = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <span
      className={`${styles.gauge} grid w-full grid-cols-[3.75rem_1fr_auto] items-center gap-2 text-xs`}
    >
      <span className="text-tactical-text-muted">{label}</span>
      <span
        aria-hidden="true"
        className="bg-tactical-border h-1 overflow-hidden rounded-full"
      >
        <span
          className={`block h-full rounded-full ${barClass}`}
          style={{ width: `${percent}%` }}
        />
      </span>
      <span className="text-tactical-text-secondary tabular-nums">
        {value}/{max} <Delta value={delta} />
      </span>
    </span>
  );
}
