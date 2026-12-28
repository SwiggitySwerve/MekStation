/**
 * The forecast for one staged physical attack, shown inline in the Orders
 * area. It replaces the old confirmation popup: the roll, modifiers, damage
 * and self-risk sit beside the attack rows, and nothing is sent until the
 * player presses Declare.
 *
 * To-hit and damage come from the engine helpers. Hit chance comes from the
 * shared 2d6 table in `toHit/forecast`, the same one the weapon forecast uses.
 */
import React from 'react';

import type {
  IPhysicalAttackInput,
  IPhysicalToHitResult,
  PhysicalOrderLimb,
  PhysicalHitTable,
} from '@/utils/gameplay/physicalAttacks/types';

import { Button, Checkbox, IconButton, Notice } from '@/components/ui';
import { hasPhysicalAptitude } from '@/utils/gameplay/naturalAptitude';
import { blowsOfOrder } from '@/utils/gameplay/physicalAttacks/bothArms';
import { calculatePhysicalDamage } from '@/utils/gameplay/physicalAttacks/damage';
import { withDamageOnSpikes } from '@/utils/gameplay/physicalAttacks/spikes';
import { calculatePhysicalToHit } from '@/utils/gameplay/physicalAttacks/toHit';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';

import { useBattleSurface } from './compactBattle/BattleSurface';
import { signed } from './MovementIntentComposer/movementConsequences';
import {
  attackTypeLabel,
  dealsNoDamage,
  needsNoRoll,
  spikeDamageText,
} from './PhysicalAttackPanel.helpers';
import { RollText } from './RollText';

/** The element id row controls point at with `aria-controls`. */
export const PHYSICAL_ATTACK_PREVIEW_ID = 'physical-attack-preview';

export interface PhysicalAttackPreviewProps {
  /** The staged attack with the attacker's weight, skill and damage state. */
  attackInput: IPhysicalAttackInput;
  /** Shown in the heading; "Target" when absent. */
  targetName?: string;
  /** What the order strikes with; both arms show a roll for each. */
  limb?: PhysicalOrderLimb | null;
  /** The player pressed Declare. */
  onDeclare: () => void;
  /** The player closed the preview (button or Escape). */
  onClose: () => void;
  /** Show the two-handed Zweihander choice. */
  showZweihanderToggle?: boolean;
  zweihanderTwoHanded?: boolean;
  onZweihanderTwoHandedChange?: (enabled: boolean) => void;
}

const HIT_TABLE_LABELS: Record<PhysicalHitTable, string> = {
  normal: 'Normal table (2d6)',
  kick: 'Kick table (1d6 — leg locations)',
  punch: 'Punch table (1d6 — upper-body locations)',
};

/** One roll: its number, its chance and what makes the number up. */
function TargetNumberSection({
  blow,
  toHit,
  title = 'Target Number',
}: {
  readonly blow: IPhysicalAttackInput;
  readonly toHit: IPhysicalToHitResult;
  readonly title?: string;
}): React.ReactElement {
  const probability = getTwoD6HitProbability(
    toHit.finalToHit,
    hasPhysicalAptitude(blow.attackType, blow.pilotAbilities),
  );
  return (
    <div
      className="border-border-theme-subtle border-t pt-2"
      data-testid="physical-forecast-tn-section"
    >
      <div className="flex items-center justify-between">
        <span className="text-text-theme-primary font-medium">{title}</span>
        <div className="flex items-center gap-3">
          <span
            className="text-text-theme-secondary text-sm"
            data-testid="physical-forecast-tn"
          >
            <RollText text={`TN ${toHit.finalToHit}+`} />
          </span>
          <span className="sr-only">Hit chance</span>
          <span
            className="text-tactical-allied font-semibold"
            data-testid="physical-forecast-prob"
          >
            {probability}%
          </span>
        </div>
      </div>
      <ul
        className="text-text-theme-muted mt-1 ml-2 text-xs"
        data-testid="physical-forecast-modifiers"
      >
        <li className="flex justify-between">
          <span>Base</span>
          <span className="font-mono">{signed(toHit.baseToHit)}</span>
        </li>
        {toHit.modifiers.map((modifier, index) => (
          <li
            key={`mod-${index}`}
            className="flex justify-between"
            data-testid={`physical-forecast-modifier-${index}`}
          >
            <span>{modifier.name}</span>
            <span className="font-mono">{signed(modifier.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The new preview follows its row, often below a short phone drawer.
 * Reveal the heading once, without moving to the Declare button. */
function showPreview(node: HTMLElement | null): void {
  if (!node) return;
  node.focus({ preventScroll: true });
  node.scrollIntoView?.({ block: 'start' });
}

export function PhysicalAttackPreview({
  attackInput,
  limb,
  targetName,
  onDeclare,
  onClose,
  showZweihanderToggle = false,
  zweihanderTwoHanded = false,
  onZweihanderTwoHandedChange,
}: PhysicalAttackPreviewProps): React.ReactElement {
  const phone = useBattleSurface()?.phone;
  const blows = blowsOfOrder(attackInput, limb).map((blow) => ({
    blow,
    toHit: calculatePhysicalToHit(blow),
    damage: withDamageOnSpikes(blow, calculatePhysicalDamage(blow)),
  }));
  const [first] = blows;
  if (!first) return <></>;
  // One arm that may not strike refuses the punch with both.
  const { toHit } = blows.find((blow) => !blow.toHit.allowed) ?? first;
  const { damage } = first;
  const bothArms = blows.length > 1;
  const label = attackTypeLabel(
    attackInput.attackType,
    limb ?? attackInput.limb,
  );

  return (
    <section
      id={PHYSICAL_ATTACK_PREVIEW_ID}
      ref={phone ? showPreview : undefined}
      tabIndex={phone ? -1 : undefined}
      className="bg-surface-raised border-border-theme-subtle flex flex-col gap-2 rounded border p-2"
      aria-label="Physical attack preview"
      data-testid="physical-attack-preview"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <header>
        <h4 className="text-text-theme-primary text-sm font-semibold">
          {label} Preview
        </h4>
        <p className="text-text-theme-muted text-xs">
          Target: {targetName ?? 'Target'}
        </p>
      </header>

      {showZweihanderToggle && (
        <Checkbox
          label="Two-handed Zweihander"
          checked={zweihanderTwoHanded}
          onChange={(checked) => onZweihanderTwoHandedChange?.(checked)}
          data-testid="physical-forecast-zweihander-toggle"
        />
      )}

      {!toHit.allowed && (
        <Notice data-testid="physical-forecast-restriction">
          {toHit.restrictionReason ?? 'Attack not allowed'}
        </Notice>
      )}

      {toHit.allowed && (
        <>
          {!needsNoRoll(attackInput.attackType, toHit.finalToHit) &&
            blows.map((each) => (
              <TargetNumberSection
                key={each.blow.limb ?? 'body'}
                blow={each.blow}
                toHit={each.toHit}
                title={
                  bothArms
                    ? `${each.blow.limb === 'leftArm' ? 'Left' : 'Right'} Arm Target Number`
                    : undefined
                }
              />
            ))}

          {!dealsNoDamage(attackInput.attackType) && (
            <div
              className="border-border-theme-subtle border-t pt-2"
              data-testid="physical-forecast-damage-section"
            >
              <div className="flex items-center justify-between">
                <span className="text-text-theme-primary font-medium">
                  Expected Damage
                </span>
                <span
                  className="text-tactical-primary font-semibold"
                  data-testid="physical-forecast-damage"
                >
                  {blows.map((each) => each.damage.targetDamage).join(' + ')}
                </span>
              </div>
              <p
                className="text-text-theme-muted mt-1 text-xs"
                data-testid="physical-forecast-hit-table"
              >
                Damage location: {HIT_TABLE_LABELS[damage.hitTable]}
              </p>
              {damage.damageOnSpikes !== undefined && (
                <p
                  className="text-text-theme-muted text-xs"
                  data-testid="physical-forecast-spikes"
                >
                  On a location with spikes: {spikeDamageText(damage)} damage
                </p>
              )}
              {damage.attackerDamage > 0 && (
                <p
                  className="mt-1 text-xs text-red-400"
                  data-testid="physical-forecast-self-damage"
                >
                  Self-risk: {damage.attackerDamage} damage to attacker
                  {damage.attackerPSR ? ' (auto PSR)' : ''}
                </p>
              )}
            </div>
          )}
        </>
      )}

      <div
        className="flex flex-wrap items-center justify-end gap-2"
        data-forecast-actions
      >
        <IconButton
          icon="close"
          label="Close Preview"
          onClick={onClose}
          data-testid="physical-forecast-back-button"
        />
        <Button
          type="button"
          variant="primary"
          onClick={onDeclare}
          disabled={!toHit.allowed}
          data-testid="physical-forecast-confirm-button"
        >
          Declare {label}
        </Button>
      </div>
    </section>
  );
}
