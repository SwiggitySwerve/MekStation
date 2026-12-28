import React from 'react';

import type { IHexCoordinate, IINarcPodState } from '@/types/gameplay';
import type { IPhysicalAttackOption } from '@/utils/gameplay/physicalAttacks/types';

import { Button, Notice, Select } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  iNarcPodDisplayName,
  iNarcPodTargetKey,
} from '@/utils/gameplay/specialWeaponMechanics';

import {
  EFFECT_WITHOUT_DAMAGE,
  PhysicalAttackEffect,
} from './PhysicalAttackEffect';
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

/** Holds a `Notice` to the height of one dense HUD line. */
const COMPACT_NOTICE = '!px-2 !py-1 !text-xs';

interface CommittedSummaryProps {
  summary: string | null;
}

export function CommittedPhysicalAttackSummary({
  summary,
}: CommittedSummaryProps): React.ReactElement | null {
  return (
    <Notice
      tone="success"
      className={COMPACT_NOTICE}
      data-testid="physical-attack-committed-summary"
    >
      {summary}
    </Notice>
  );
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
      <Notice
        tone="warning"
        className={COMPACT_NOTICE}
        data-testid="physical-attack-not-declared"
      >
        {notice}
      </Notice>
      <Notice className={COMPACT_NOTICE} data-testid="physical-attack-refusal">
        {refusal}
      </Notice>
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
      <p
        className="text-text-theme-muted text-sm"
        data-testid="physical-attack-empty"
      >
        No valid melee targets in reach
      </p>
    );
  }

  return (
    <ul
      className="flex flex-col gap-1"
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
              className={`flex min-h-[36px] w-full items-center justify-between gap-1 rounded border px-2 py-1 text-left ${
                isSelected
                  ? 'border-accent bg-accent/20 text-accent'
                  : 'text-text-theme-primary border-border-theme-subtle bg-surface-base hover:bg-surface-base'
              }`}
              data-testid={`physical-attack-target-${target.id}`}
            >
              <span className="min-w-0 wrap-anywhere">{target.name}</span>
              {isSelected && eligibleCount > 0 && (
                <span aria-hidden="true" className="shrink-0 text-xs">
                  {eligibleCount} {eligibleCount === 1 ? 'attack' : 'attacks'} ↓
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
    <Select
      label="Brush-Off pod"
      variant="compact"
      value={selectedINarcPodKey}
      onChange={(event) => onSelectINarcPod(event.currentTarget.value)}
      data-testid="physical-attack-inarc-pod-select"
      options={targetINarcPods.map((pod) => ({
        value: iNarcPodTargetKey(pod),
        label: iNarcPodDisplayName(pod),
      }))}
    />
  );
}

interface OptionListProps {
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
  const rowText = (
    <>
      <span
        className={`font-medium ${
          isEligible
            ? 'text-text-theme-primary'
            : 'text-text-theme-muted line-through'
        }`}
      >
        {attackLabel}
      </span>
      {showRoll &&
        (option.arms ? (
          <span className="text-text-theme-secondary flex flex-wrap gap-x-2">
            {option.arms.map((arm) => (
              <span key={arm.limb} className="inline-block">
                <b>{armSide(arm).charAt(0)}</b>{' '}
                <RollText text={optionDamageSummary(arm)} />
              </span>
            ))}
          </span>
        ) : (
          <span className="text-text-theme-muted">
            <RollText text={optionDamageSummary(option)} />
            <PhysicalAttackEffect
              attackType={option.attackType}
              separator={' — '}
            />
          </span>
        ))}
      {!isEligible && reasonTooltip && (
        <span className="text-text-theme-secondary text-xs">
          {reasonTooltip}
        </span>
      )}
    </>
  );

  return (
    <li
      tabIndex={isEligible ? 0 : -1}
      role="group"
      aria-label={optionAriaLabel(option, showRoll, reasonTooltip)}
      onMouseEnter={() => isEligible && onRowHover(option)}
      onMouseLeave={onRowLeave}
      onFocus={() => isEligible && onRowHover(option)}
      onBlur={onRowLeave}
      className={previewOpen ? 'flex flex-col gap-1' : undefined}
      onKeyDown={(event) => {
        if (!isEligible) return;
        if (
          (event.key === 'Enter' || event.key === ' ') &&
          event.target === event.currentTarget
        ) {
          event.preventDefault();
          onDeclare(option);
        }
      }}
    >
      <div
        className="border-border-theme-subtle bg-surface-base flex items-center justify-between gap-2 rounded border px-2 py-1"
        title={reasonTooltip || undefined}
        data-testid={`physical-attack-option-${option.attackType}-${option.limb ?? 'body'}`}
        data-eligible={isEligible ? 'true' : 'false'}
      >
        {onPreview && isEligible ? (
          <button
            type="button"
            id={physicalAttackPreviewToggleId(option)}
            onClick={() => onPreview(option)}
            aria-expanded={previewOpen}
            aria-controls={previewOpen ? previewId : undefined}
            aria-label={`${previewOpen ? 'Hide' : 'Show'} ${attackLabel} preview`}
            className="focus-visible:outline-accent flex min-h-11 min-w-0 flex-1 cursor-pointer flex-col justify-center rounded !px-0 text-left text-xs focus-visible:outline-2"
            data-testid={physicalAttackPreviewToggleId(option)}
          >
            {rowText}
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 flex-col text-xs">{rowText}</div>
        )}
        <Button
          type="button"
          variant="secondary"
          onClick={() => onDeclare(option)}
          disabled={!isEligible}
          aria-label={`Declare ${attackLabel}`}
          className="min-w-11"
          data-testid={`physical-attack-declare-${option.attackType}-${option.limb ?? 'body'}`}
        >
          Declare
        </Button>
      </div>
      {previewOpen && preview}
    </li>
  );
}

export function PhysicalAttackOptionList({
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
      className="flex flex-col gap-1"
      data-testid="physical-attack-option-list"
      aria-label="Eligible physical attacks"
      aria-live="polite"
    >
      {options.map((option, index) => (
        <PhysicalAttackOptionRow
          key={`${physicalAttackOptionKey(option)}-${index}`}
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
}: SkipButtonProps): React.ReactElement {
  return (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        onClick={onSkip}
        className="flex-1"
        data-testid="physical-attack-skip-button"
        aria-label="Skip"
        title="Skip the melee attack"
      >
        <AppIcon name="no-melee" className="size-5" />
      </Button>
    </div>
  );
}
