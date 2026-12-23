/** Pure read models for the guided battle inspector.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import type { MovementAnimationMode } from '@/types/gameplay';

import { GamePhase, GameSide } from '@/types/gameplay';

import { movementTypeLabel } from '../movementTypeLabels';
import {
  demoFrames,
  DemoImpact,
  type IDemoMelee,
  type IDemoShot,
  type IDemoStep,
  type IDemoUnit,
} from './types';

export interface IDemoTimelineEntry {
  readonly step: IDemoStep;
  readonly index: number;
}

export interface IDemoTurnGroup {
  readonly turn: number;
  readonly entries: readonly IDemoTimelineEntry[];
}

/** Consecutive steps that share a turn, in script order. */
export function groupStepsByTurn(
  steps: readonly IDemoStep[],
): readonly IDemoTurnGroup[] {
  const groups: { turn: number; entries: IDemoTimelineEntry[] }[] = [];
  steps.forEach((step, index) => {
    const last = groups[groups.length - 1];
    if (last && last.turn === step.turn) last.entries.push({ step, index });
    else groups.push({ turn: step.turn, entries: [{ step, index }] });
  });
  return groups;
}

export enum DemoEffectGroup {
  Shots = 'Shots',
  Damage = 'Damage',
  Movement = 'Movement',
  Melee = 'Melee',
}

export interface IDemoEffectCue {
  /** The step id that plays this cue. */
  readonly stepId: string;
  readonly index: number;
  readonly group: DemoEffectGroup;
  readonly label: string;
}

const IMPACT_LABELS: Record<DemoImpact, string> = {
  [DemoImpact.Miss]: 'Miss',
  [DemoImpact.Armor]: 'Hit',
  [DemoImpact.Internal]: 'Internal hit',
  [DemoImpact.Engine]: 'Center torso destroyed',
};

export function impactLabel(impact: DemoImpact): string {
  return IMPACT_LABELS[impact];
}

export function moveLabel(mode: MovementAnimationMode): string {
  return movementTypeLabel(mode);
}

function cueFor(step: IDemoStep, index: number): IDemoEffectCue | null {
  if (step.shot) {
    const { weaponName, impact } = step.shot;
    const damaging =
      impact === DemoImpact.Internal || impact === DemoImpact.Engine;
    return {
      stepId: step.id,
      index,
      group: damaging ? DemoEffectGroup.Damage : DemoEffectGroup.Shots,
      label: `${weaponName} · ${impactLabel(impact)}`,
    };
  }
  if (step.melee?.attack) {
    const losses = demoMeleeLosses(step)
      .map((loss) => `${loss.name} −${loss.amount}`)
      .join(', ');
    return {
      stepId: step.id,
      index,
      group: DemoEffectGroup.Melee,
      label: losses ? `${step.title} · ${losses}` : step.title,
    };
  }
  if (step.move) {
    return {
      stepId: step.id,
      index,
      group: DemoEffectGroup.Movement,
      label: moveLabel(step.move.mode),
    };
  }
  return null;
}

/** One cue per distinct effect, pointing at its first step in the script. */
export function demoEffectCues(
  steps: readonly IDemoStep[],
): readonly IDemoEffectCue[] {
  const seen = new Set<string>();
  const cues: IDemoEffectCue[] = [];
  steps.forEach((step, index) => {
    const cue = cueFor(step, index);
    if (!cue) return;
    const key = `${cue.group}\u0000${cue.label}`;
    if (seen.has(key)) return;
    seen.add(key);
    cues.push(cue);
  });
  return cues;
}

export const DEMO_EFFECT_GROUP_ORDER = [
  DemoEffectGroup.Shots,
  DemoEffectGroup.Damage,
  DemoEffectGroup.Movement,
  DemoEffectGroup.Melee,
] as const;

export enum DemoStepKind {
  Initiative = 'initiative',
  Lock = 'lock',
  Declare = 'declare',
  Hit = 'hit',
  Miss = 'miss',
  Internal = 'internal',
  Engine = 'engine',
  Melee = 'melee',
  Pass = 'pass',
  Heat = 'heat',
  Result = 'result',
}

export function stepKind(
  step: IDemoStep,
): DemoStepKind | MovementAnimationMode {
  if (step.move) return step.move.mode;
  if (step.lock) return DemoStepKind.Lock;
  if (step.declaration) return DemoStepKind.Declare;
  if (step.shot) {
    switch (step.shot.impact) {
      case DemoImpact.Miss:
        return DemoStepKind.Miss;
      case DemoImpact.Armor:
        return DemoStepKind.Hit;
      case DemoImpact.Internal:
        return DemoStepKind.Internal;
      case DemoImpact.Engine:
        return DemoStepKind.Engine;
    }
  }
  if (step.melee?.attack) return DemoStepKind.Melee;
  if (step.phase === GamePhase.Initiative) return DemoStepKind.Initiative;
  if (step.phase === GamePhase.Heat) return DemoStepKind.Heat;
  if (step.phase === GamePhase.End) return DemoStepKind.Result;
  return DemoStepKind.Pass;
}

export interface IDemoMeleeLoss {
  readonly unitId: string;
  readonly name: string;
  readonly amount: number;
  /** Damage the attacker takes from its own charge or Death From Above. */
  readonly self: boolean;
}

export function demoUnitToken(
  step: IDemoStep,
  id: string,
): IDemoUnit['token'] | undefined {
  return step.before.find((unit) => unit.token.unitId === id)?.token;
}

export function demoUnitName(step: IDemoStep, id: string): string {
  return demoUnitToken(step, id)?.name ?? id;
}

export const MELEE_NAMES: Record<NonNullable<IDemoMelee['attack']>, string> = {
  punch: 'Punch',
  kick: 'Kick',
  charge: 'Charge',
  dfa: 'Death From Above',
};

export interface IDemoAttack {
  readonly source: string;
  readonly target: string;
  readonly action: string;
}

/** The identities and action are public before contact. Results stay separate. */
export function demoAttack(step: IDemoStep): IDemoAttack | undefined {
  const { actorId, melee, declaration, shot } = step;
  if (shot)
    return {
      source: shot.payload.attackerId,
      target: shot.payload.targetId,
      action: shot.weaponName,
    };
  if (!actorId) return;
  if (melee?.attack && melee.targetId)
    return {
      source: actorId,
      target: melee.targetId,
      action: MELEE_NAMES[melee.attack],
    };
  if (declaration)
    return {
      source: actorId,
      target: declaration.targetId,
      action: declaration.weapons.join(' · '),
    };
  return undefined;
}

export function demoVolleyResult(volley: readonly IDemoShot[]): string {
  return (
    volley.filter((shot) => shot.payload.hit).length +
    '/' +
    volley.length +
    ' hit'
  );
}

/** Armor each side of an actual melee attack loses: target first, then attacker. */
export function demoMeleeLosses(step: IDemoStep): readonly IDemoMeleeLoss[] {
  const melee = step.melee;
  if (!melee?.attack) return [];
  const losses: IDemoMeleeLoss[] = [];
  if (melee.targetId && melee.damage)
    losses.push({
      unitId: melee.targetId,
      name: demoUnitName(step, melee.targetId),
      amount: melee.damage,
      self: false,
    });
  if (step.actorId && melee.selfDamage)
    losses.push({
      unitId: step.actorId,
      name: demoUnitName(step, step.actorId),
      amount: melee.selfDamage,
      self: true,
    });
  return losses;
}

/** Position of a historical shot inside its settled volley, and which frame shows. */
export function demoReviewLabel(
  step: IDemoStep,
  resolved: boolean,
): string | null {
  if (!step.review) return null;
  const { number, count } = step.review;
  return `Shot review ${number} of ${count} · ${resolved ? 'after' : 'before'} impact`;
}

/** All three presentations must agree, including before a shot lands. */
export function demoActionHeading(step: IDemoStep, resolved: boolean): string {
  if (step.shot && !resolved) {
    const { payload, weaponName } = step.shot;
    return (
      demoUnitName(step, payload.attackerId) +
      ' fires ' +
      weaponName +
      ' at ' +
      demoUnitName(step, payload.targetId)
    );
  }
  if (step.lock && resolved)
    return step.lock === 'shooting'
      ? 'Volley resolved together'
      : 'Movement locked';
  return step.title;
}

export function isDemoUnitDestroyed(unit: IDemoUnit): boolean {
  return unit.token.isDestroyed || unit.structure <= 0;
}

export interface IDemoTeams {
  readonly allied: readonly IDemoUnit[];
  readonly opposing: readonly IDemoUnit[];
}

export function splitDemoTeams(units: readonly IDemoUnit[]): IDemoTeams {
  return {
    allied: units.filter((unit) => unit.token.side === GameSide.Player),
    opposing: units.filter((unit) => unit.token.side === GameSide.Opponent),
  };
}

export interface IDemoUnitChange {
  readonly armor: number;
  readonly structure: number;
  readonly heat: number;
}

/** What the current step did to one unit, once its result is showing. */
export function demoUnitChange(
  step: IDemoStep,
  unitId: string,
): IDemoUnitChange | null {
  const frames = demoFrames(step);
  const before = frames.before.find((unit) => unit.token.unitId === unitId);
  const after = frames.after.find((unit) => unit.token.unitId === unitId);
  if (!before || !after) return null;
  const change = {
    armor: after.armor - before.armor,
    structure: after.structure - before.structure,
    heat: after.heat - before.heat,
  };
  return change.armor || change.structure || change.heat ? change : null;
}

/** A sheet opens on the current action with context in both directions.
 * The persistent inspector scrolls only as far as necessary during playback. */
export function followInspectorRow(
  container: HTMLElement,
  row: HTMLElement,
): (() => void) | undefined {
  const center = !!container.closest('dialog');
  const reveal = () => keepRowInView(container, row, undefined, center);
  reveal();
  if (typeof ResizeObserver === 'undefined') return;
  const observer = new ResizeObserver(reveal);
  observer.observe(container);
  observer.observe(row);
  return () => observer.disconnect();
}

/** Scroll just the list. A short list needs the active row at the top to
 * leave a glimpse of the next step or the affected unit's health. */
export function keepRowInView(
  container: HTMLElement,
  row: HTMLElement,
  topInset = row
    .closest('[role="group"]')
    ?.firstElementChild?.getBoundingClientRect().height ?? 0,
  center = false,
): void {
  if (container.clientHeight === 0) return;
  const box = container.getBoundingClientRect();
  const rect = row.getBoundingClientRect();
  const top = box.top + topInset;
  const height = rect.bottom - rect.top;
  const available = box.bottom - top;
  if (center && height > 0 && available >= 2 * height) {
    // Align to whole actions on the single-line timeline. The browser clamps
    // to the start or end when there are fewer surrounding entries.
    const preceding = Math.floor((available - height) / (2 * height));
    container.scrollTop += rect.top - top - preceding * height;
  } else if (available < 2 * height || rect.top < top)
    container.scrollTop += rect.top - top;
  else if (rect.bottom > box.bottom)
    container.scrollTop += Math.min(rect.bottom - box.bottom, rect.top - top);
}
