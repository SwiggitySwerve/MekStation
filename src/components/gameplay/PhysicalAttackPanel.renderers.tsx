import React from 'react';

import type { IHexCoordinate, IINarcPodState } from '@/types/gameplay';
import type { IPhysicalAttackOption } from '@/utils/gameplay/physicalAttacks/types';

import { AppIcon } from '@/components/ui/AppIcon';
import {
  iNarcPodDisplayName,
  iNarcPodTargetKey,
} from '@/utils/gameplay/specialWeaponMechanics';

import { ChoiceField } from './compactBattle/BattleFields';
import { useBattleSurface } from './compactBattle/BattleSurface';
import {
  BattleAction,
  BattleMessage,
  BattleRow,
} from './compactBattle/BattleWindow';
import {
  EFFECT_WITHOUT_DAMAGE,
  PhysicalAttackEffect,
} from './PhysicalAttackEffect';
import { physicalHitChance } from './PhysicalAttackPanel.helpers';
import {
  attackTypeLabel,
  dealsNoDamage,
  needsNoRoll,
  REASON_COPY,
  spikeDamageText,
} from './PhysicalAttackPanel.helpers';
import { RollText } from './RollText';

export interface MeleeTarget {
  id: string;
  carrierUnitId: string;
  name: string;
  position: IHexCoordinate;
  selectedINarcPod?: IINarcPodState;
}

interface CommittedSummaryProps {
  summary: string | null;
}

export function CommittedPhysicalAttackSummary({
  summary,
}: CommittedSummaryProps): React.ReactElement | null {
  return summary ? (
    <BattleMessage data-testid="physical-attack-committed-summary">
      {summary}
    </BattleMessage>
  ) : null;
}

interface CommitNoticesProps {
  /** A commit that only locked the attacker: nothing was declared. */
  notice: string | null;
  /** A refused or rejected commit; the draft stays editable. */
  refusal: string | null;
}

export function PhysicalAttackCommitNotices({
  notice,
  refusal,
}: CommitNoticesProps): React.ReactElement {
  return (
    <>
      {notice && (
        <BattleMessage
          priority="waiting"
          data-testid="physical-attack-not-declared"
        >
          {notice}
        </BattleMessage>
      )}
      {refusal && (
        <BattleMessage priority="refusal" data-testid="physical-attack-refusal">
          {refusal}
        </BattleMessage>
      )}
    </>
  );
}

interface TargetListProps {
  readonly eligibleCount: number;
  meleeTargets: readonly MeleeTarget[];
  selectedTargetId?: string;
  onSelectTarget: (target: MeleeTarget) => void;
}

export function PhysicalAttackTargetList({
  eligibleCount,
  meleeTargets,
  selectedTargetId,
  onSelectTarget,
}: TargetListProps): React.ReactElement {
  if (meleeTargets.length === 0) {
    return (
      <p className="px-2 py-1 text-sm" data-testid="physical-attack-empty">
        No valid melee targets in reach
      </p>
    );
  }

  return (
    <ul
      className="flex flex-col"
      data-testid="physical-attack-target-list"
      role="radiogroup"
      aria-label="Melee target"
    >
      {meleeTargets.map((target) => {
        const isSelected = selectedTargetId === target.id;
        return (
          <li key={target.id}>
            <button
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => onSelectTarget(target)}
              className="flex min-h-11 w-full items-center justify-between gap-1 px-2 text-left font-semibold"
              data-testid={`physical-attack-target-${target.id}`}
            >
              <AppIcon name={isSelected ? 'check' : 'aim'} size="inline" />
              <span className="min-w-0 flex-1 wrap-anywhere">
                {target.name}
              </span>
              {isSelected && eligibleCount > 0 && (
                <span aria-hidden="true" className="shrink-0 text-xs">
                  {eligibleCount} {eligibleCount === 1 ? 'attack' : 'attacks'}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

interface INarcPodSelectProps {
  selectedINarcPodKey: string;
  targetINarcPods: readonly IINarcPodState[];
  onSelectINarcPod: (podKey: string) => void;
}

export function PhysicalAttackINarcPodSelect({
  selectedINarcPodKey,
  targetINarcPods,
  onSelectINarcPod,
}: INarcPodSelectProps): React.ReactElement | null {
  if (targetINarcPods.length === 0) return null;

  return (
    <ChoiceField
      name="pod"
      label="Brush-Off pod"
      value={selectedINarcPodKey}
      onEdit={onSelectINarcPod}
      testId="physical-attack-inarc-pod-select"
      options={targetINarcPods.map((pod) => ({
        value: iNarcPodTargetKey(pod),
        label: iNarcPodDisplayName(pod),
      }))}
    />
  );
}

interface OptionListProps {
  readonly pilotAbilities?: readonly string[];
  options: readonly IPhysicalAttackOption[];
  hasTarget: boolean;
  onRowHover: (option: IPhysicalAttackOption) => void;
  onRowLeave: () => void;
  onDeclare: (option: IPhysicalAttackOption) => void;
  /**
   * Opens or closes the inline preview for a row. When given, each row's
   * label becomes the control for it. Hosts that send straight from Declare
   * (the server battle) leave it out.
   */
  onPreview?: (option: IPhysicalAttackOption) => void;
  /** The row whose preview is open. */
  previewedOption?: IPhysicalAttackOption | null;
  /** The preview shown under `previewedOption`'s row. */
  preview?: React.ReactNode;
  /** The preview element's id, for the row control's `aria-controls`. */
  previewId?: string;
}

/** `<attackType>-<limb|body>`, the suffix of a row's test ids and control id. */
function physicalAttackOptionKey(
  option: Pick<IPhysicalAttackOption, 'attackType' | 'limb'>,
): string {
  return `${option.attackType}-${option.limb ?? 'body'}`;
}

/** The DOM id of a row's preview control, used to return focus to it. */
export function physicalAttackPreviewToggleId(
  option: Pick<IPhysicalAttackOption, 'attackType' | 'limb'>,
): string {
  return `physical-attack-preview-toggle-${physicalAttackOptionKey(option)}`;
}

function optionReasonTooltip(option: IPhysicalAttackOption): string {
  return option.restrictionsFailed
    .map((reason) => REASON_COPY[reason])
    .join('; ');
}

/** No attainable roll exists for a blocked attack. Its reason explains why. */
function optionTargetNumberLabel(option: IPhysicalAttackOption): string {
  const tn = option.toHit.finalToHit;
  return Number.isFinite(tn) ? `TN ${tn}+` : 'Blocked';
}

function armSide(arm: IPhysicalAttackOption): string {
  return arm.limb === 'leftArm' ? 'Left' : 'Right';
}

/** The option's roll as a screen reader hears it, with what a hit does. */
function optionSpokenFigures(option: IPhysicalAttackOption): string {
  if (option.arms) {
    return option.arms
      .map((arm) => armSide(arm) + ' ' + optionSpokenFigures(arm))
      .join(' and ');
  }
  if (needsNoRoll(option.attackType, option.toHit.finalToHit)) return '';
  const roll = optionTargetNumberLabel(option);
  if (dealsNoDamage(option.attackType)) return roll;
  const { targetDamage } = option.damage;
  const effect =
    EFFECT_WITHOUT_DAMAGE[option.attackType]?.words ??
    (targetDamage > 0 ? `${targetDamage} damage` : 'no damage');
  return `${roll}, ${effect}`;
}

function optionAriaLabel(
  option: IPhysicalAttackOption,
  showRoll: boolean,
  reasonTooltip: string,
): string {
  const label = attackTypeLabel(option.attackType, option.limb);
  const figures = showRoll ? optionSpokenFigures(option) : '';
  return `${label}${figures ? ' — ' + figures : ''}${
    reasonTooltip ? ` (disabled: ${reasonTooltip})` : ''
  }`;
}

/** The roll, then what a hit does; an attack without damage has only its roll. */
function optionDamageSummary(option: IPhysicalAttackOption): string {
  if (needsNoRoll(option.attackType, option.toHit.finalToHit)) return '';
  if (dealsNoDamage(option.attackType)) return optionTargetNumberLabel(option);
  const selfDamage =
    option.selfRisk.damageToAttacker > 0
      ? ` · self ${option.selfRisk.damageToAttacker}`
      : '';
  const missFall =
    option.selfRisk.onMiss === 'AttackerFalls' ? ' · fall on miss' : '';
  const { targetDamage } = option.damage;
  const onSpikes = spikeDamageText(option.damage);
  const spikes = onSpikes === undefined ? '' : ` (${onSpikes} on spikes)`;
  const damage = targetDamage > 0 ? ` — ${targetDamage} dmg${spikes}` : '';
  return `${optionTargetNumberLabel(option)}${damage}${selfDamage}${missFall}`;
}

interface OptionRowProps {
  readonly pilotAbilities?: readonly string[];
  option: IPhysicalAttackOption;
  onRowHover: (option: IPhysicalAttackOption) => void;
  onRowLeave: () => void;
  onDeclare: (option: IPhysicalAttackOption) => void;
  onPreview?: (option: IPhysicalAttackOption) => void;
  previewOpen: boolean;
  preview?: React.ReactNode;
  previewId?: string;
}

function PhysicalAttackOptionRow({
  pilotAbilities,
  option,
  onRowHover,
  onRowLeave,
  onDeclare,
  onPreview,
  previewOpen,
  preview,
  previewId,
}: OptionRowProps): React.ReactElement {
  const isEligible = option.restrictionsFailed.length === 0;
  const reasonTooltip = optionReasonTooltip(option);
  const attackLabel = attackTypeLabel(option.attackType, option.limb);
  const showRoll =
    !needsNoRoll(option.attackType, option.toHit.finalToHit) &&
    (Number.isFinite(option.toHit.finalToHit) || !reasonTooltip);
  const roll = (attack: IPhysicalAttackOption) => (
    <>
      <RollText text={optionDamageSummary(attack)} />
      {isEligible &&
        !needsNoRoll(attack.attackType, attack.toHit.finalToHit) && (
          <b>
            {' '}
            {physicalHitChance(
              attack.attackType,
              attack.toHit.finalToHit,
              pilotAbilities,
            )}
            %
          </b>
        )}
    </>
  );
  const rowText = (
    <>
      <span
        className={`font-normal ${isEligible ? 'font-semibold' : 'opacity-75'}`}
      >
        {attackLabel}
      </span>
      {showRoll &&
        (option.arms ? (
          <span data-arm-roll="" className="flex flex-wrap gap-x-2 text-xs">
            {option.arms.map((arm) => (
              <span key={arm.limb} className="inline-block">
                <b>{armSide(arm).charAt(0)}</b> {roll(arm)}
              </span>
            ))}
          </span>
        ) : (
          <span className="text-xs">
            {roll(option)}
            <PhysicalAttackEffect
              attackType={option.attackType}
              separator={' — '}
            />
          </span>
        ))}
      {!isEligible && reasonTooltip && (
        <span className="text-xs">{reasonTooltip}</span>
      )}
    </>
  );

  return (
    <li
      role="group"
      aria-label={optionAriaLabel(option, showRoll, reasonTooltip)}
      onMouseEnter={() => isEligible && onRowHover(option)}
      onMouseLeave={onRowLeave}
      onFocus={() => isEligible && onRowHover(option)}
      onBlur={onRowLeave}
      data-selected={previewOpen || undefined}
    >
      <div
        title={reasonTooltip || undefined}
        data-testid={`physical-attack-option-${option.attackType}-${option.limb ?? 'body'}`}
        data-eligible={isEligible ? 'true' : 'false'}
      >
        <button
          type="button"
          disabled={!isEligible}
          id={physicalAttackPreviewToggleId(option)}
          onClick={() => (onPreview ?? onDeclare)(option)}
          aria-expanded={onPreview && isEligible ? previewOpen : undefined}
          aria-controls={previewOpen ? previewId : undefined}
          aria-label={
            onPreview && isEligible
              ? `${previewOpen ? 'Hide' : 'Show'} ${attackLabel} preview`
              : 'Declare ' + attackLabel
          }
          className="flex min-h-11 w-full items-center justify-between gap-2 px-2 text-left text-sm"
          data-testid={
            onPreview
              ? physicalAttackPreviewToggleId(option)
              : 'physical-attack-declare-' + physicalAttackOptionKey(option)
          }
        >
          {rowText}
        </button>
      </div>
      {previewOpen && option.selfRisk.pilotingSkillRoll?.required && (
        <BattleRow>{option.selfRisk.pilotingSkillRoll.trigger}</BattleRow>
      )}
      {previewOpen && preview}
    </li>
  );
}

export function PhysicalAttackOptionList({
  pilotAbilities,
  options,
  hasTarget,
  onRowHover,
  onRowLeave,
  onDeclare,
  onPreview,
  previewedOption,
  preview,
  previewId,
}: OptionListProps): React.ReactElement | null {
  if (!hasTarget || options.length === 0) return null;

  return (
    <ul
      className="flex flex-col"
      data-testid="physical-attack-option-list"
      aria-label="Eligible physical attacks"
      aria-live="polite"
    >
      {[...options]
        .sort(
          (a, b) =>
            Number(!!a.restrictionsFailed.length) -
            Number(!!b.restrictionsFailed.length),
        )
        .map((option, index) => (
          <PhysicalAttackOptionRow
            key={`${physicalAttackOptionKey(option)}-${index}`}
            pilotAbilities={pilotAbilities}
            option={option}
            onRowHover={onRowHover}
            onRowLeave={onRowLeave}
            onDeclare={onDeclare}
            onPreview={onPreview}
            previewOpen={previewedOption === option}
            preview={preview}
            previewId={previewId}
          />
        ))}
    </ul>
  );
}

interface SkipButtonProps {
  onSkip: () => void;
}

export function PhysicalAttackSkipButton({
  onSkip,
}: SkipButtonProps): React.ReactElement | null {
  // The battle corner already has Pass for this activation.
  const surface = useBattleSurface();
  return surface ? null : (
    <BattleAction
      icon="no-melee"
      label="Skip"
      onClick={onSkip}
      data-testid="physical-attack-skip-button"
    />
  );
}
