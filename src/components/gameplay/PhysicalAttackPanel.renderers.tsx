import React from 'react';

import type { IINarcPodState } from '@/types/gameplay';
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
import {
  attackTypeLabel,
  dealsNoDamage,
  missWarning,
  needsNoRoll,
  physicalHitChance,
  REASON_COPY,
  spikeDamageText,
} from './PhysicalAttackPanel.helpers';
import { RollText } from './RollText';

export { PhysicalAttackTargetList, type MeleeTarget } from './MeleeTargets';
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
        <BattleRow role="alert" data-testid="physical-attack-refusal">
          {refusal}
        </BattleRow>
      )}
    </>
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
      editOnReselect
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
  /** A tap opens the forecast. Only its confirm button sends the order. */
  onPreview: (option: IPhysicalAttackOption) => void;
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

interface OptionRowProps {
  readonly pilotAbilities?: readonly string[];
  option: IPhysicalAttackOption;
  onRowHover: (option: IPhysicalAttackOption) => void;
  onRowLeave: () => void;
  onPreview: (option: IPhysicalAttackOption) => void;
  previewOpen: boolean;
  preview?: React.ReactNode;
  previewId?: string;
}

function PhysicalAttackOptionRow({
  pilotAbilities,
  option,
  onRowHover,
  onRowLeave,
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
  const warning = !previewOpen && missWarning(option.selfRisk.onMiss);
  const roll = (attack: IPhysicalAttackOption) => {
    const needsRoll = !needsNoRoll(attack.attackType, attack.toHit.finalToHit);
    const damage = needsRoll && !dealsNoDamage(attack.attackType);
    const { targetDamage } = attack.damage;
    const spikes = spikeDamageText(attack.damage);
    return (
      <span>
        <span data-melee-roll="">
          <span className="whitespace-nowrap">
            <RollText text={optionTargetNumberLabel(attack)} />
          </span>
          {isEligible && needsRoll && (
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
          <span>
            {damage && targetDamage > 0 && (
              <RollText text={` — ${targetDamage} dmg`} />
            )}
            <PhysicalAttackEffect
              attackType={attack.attackType}
              separator=" — "
            />
          </span>
        </span>
        {damage && targetDamage > 0 && spikes !== undefined && (
          <span className="block"> ({spikes} on spikes)</span>
        )}
        {damage && attack.selfRisk.damageToAttacker > 0 && (
          <span className="block">
            {' '}
            · self {attack.selfRisk.damageToAttacker}
          </span>
        )}
      </span>
    );
  };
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
          <span className="text-xs" data-roll-figures="">
            {roll(option)}
            {warning && <span className="block">{warning}</span>}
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
          onClick={() => onPreview(option)}
          aria-expanded={isEligible ? previewOpen : undefined}
          aria-controls={previewOpen ? previewId : undefined}
          aria-label={
            isEligible
              ? `${previewOpen ? 'Hide' : 'Show'} ${attackLabel} preview`
              : attackLabel + ' unavailable'
          }
          className="flex min-h-11 w-full items-center justify-between gap-2 px-2 text-left text-sm"
          data-testid={physicalAttackPreviewToggleId(option)}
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
  onPreview,
  previewedOption,
  preview,
  previewId,
}: OptionListProps): React.ReactElement | null {
  const [showBlocked, setShowBlocked] = React.useState(false);
  const surface = useBattleSurface();
  if (!hasTarget || options.length === 0) return null;
  if (surface?.melee && preview && previewedOption)
    return (
      <>
        {previewedOption.selfRisk.pilotingSkillRoll?.required && (
          <BattleRow>
            {previewedOption.selfRisk.pilotingSkillRoll.trigger}
          </BattleRow>
        )}
        {preview}
      </>
    );
  // Rank by the best roll actually shown, including the two arms of a
  // combined punch. Equal odds retain the rules engine's order.
  const chance = (option: IPhysicalAttackOption) =>
    Math.max(
      ...(option.arms ?? [option]).map(({ attackType, toHit }) =>
        needsNoRoll(attackType, toHit.finalToHit)
          ? 100
          : physicalHitChance(attackType, toHit.finalToHit, pilotAbilities),
      ),
    );
  const eligible = options
    .filter((option) => !option.restrictionsFailed.length)
    .sort((a, b) => chance(b) - chance(a));
  const blocked = options.filter((option) => option.restrictionsFailed.length);
  // The only explanation for an empty list should be visible immediately.
  const fold = blocked.length > 0 && options.length > 1;
  // One reason for them all is said once, without unfolding them.
  const reasons = new Set(options.map(optionReasonTooltip));
  const sharedReason =
    fold && !showBlocked && reasons.size === 1 ? [...reasons][0] : undefined;
  const row = (option: IPhysicalAttackOption, index: number) => (
    <PhysicalAttackOptionRow
      key={physicalAttackOptionKey(option) + '-' + index}
      pilotAbilities={pilotAbilities}
      option={option}
      onRowHover={onRowHover}
      onRowLeave={onRowLeave}
      onPreview={onPreview}
      previewOpen={previewedOption === option}
      preview={preview}
      previewId={previewId}
    />
  );

  return (
    <ul
      className="flex flex-col"
      data-testid="physical-attack-option-list"
      aria-label="Eligible physical attacks"
      aria-live="polite"
    >
      {eligible.map(row)}
      {fold && (
        <li>
          {sharedReason && <BattleRow>{sharedReason}</BattleRow>}
          <button
            type="button"
            className="flex min-h-11 w-full items-center justify-between px-2 text-xs"
            aria-expanded={showBlocked}
            onClick={() => setShowBlocked(!showBlocked)}
          >
            {blocked.length} not possible
            <AppIcon
              name={showBlocked ? 'chevron-up' : 'chevron-down'}
              size="inline"
            />
          </button>
        </li>
      )}
      {(!fold || showBlocked) && blocked.map(row)}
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
