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
import { createPortal } from 'react-dom';

import type {
  IPhysicalAttackInput,
  IPhysicalAttackSelfRisk,
  IPhysicalToHitResult,
  PhysicalOrderLimb,
  PhysicalHitTable,
} from '@/utils/gameplay/physicalAttacks/types';

import { blowsOfOrder } from '@/utils/gameplay/physicalAttacks/bothArms';
import { calculatePhysicalDamage } from '@/utils/gameplay/physicalAttacks/damage';
import { withDamageOnSpikes } from '@/utils/gameplay/physicalAttacks/spikes';
import { calculatePhysicalToHit } from '@/utils/gameplay/physicalAttacks/toHit';

import {
  BattleOutlet,
  ForecastHeading,
  useBattleSurface,
} from './compactBattle/BattleSurface';
import {
  BattleAction,
  BattleRow,
  BattleSection,
} from './compactBattle/BattleWindow';
import { signed } from './MovementIntentComposer/movementConsequences';
import {
  attackTypeLabel,
  physicalHitChance,
  dealsNoDamage,
  missWarning,
  needsNoRoll,
  spikeDamageText,
} from './PhysicalAttackPanel.helpers';
import { RollText } from './RollText';

/** The element id row controls point at with `aria-controls`. */
export const PHYSICAL_ATTACK_PREVIEW_ID = 'physical-attack-preview';

export interface PhysicalAttackPreviewProps {
  /** The staged attack with the attacker's weight, skill and damage state. */
  attackInput: IPhysicalAttackInput;
  onMiss?: IPhysicalAttackSelfRisk['onMiss'];
  /** Shown in the heading; "Target" when absent. */
  targetName?: string;
  /** What the order strikes with; both arms show a roll for each. */
  limb?: PhysicalOrderLimb | null;
  /** The player pressed Declare. */
  onDeclare: () => void;
  readonly unavailable?: boolean;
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

/* Line up shared modifiers without dropping a repeated or arm-specific one. */
function RollModifiers({
  blows,
}: {
  readonly blows: readonly {
    blow: IPhysicalAttackInput;
    toHit: IPhysicalToHitResult;
  }[];
}): React.ReactElement {
  const rows: { name: string; values: (number | undefined)[] }[] = [];
  blows.forEach(({ toHit }, column) => {
    for (const { name, value } of toHit.modifiers) {
      const existing = rows.find(
        (row) => row.name === name && row.values[column] === undefined,
      );
      if (existing) existing.values[column] = value;
      else {
        const values: number[] = [];
        values[column] = value;
        rows.push({ name, values });
      }
    }
  });
  return (
    <table
      className="w-full text-right text-xs tabular-nums"
      aria-label="Roll modifiers"
      data-testid="physical-forecast-modifiers"
    >
      {blows.length > 1 && (
        <thead>
          <tr>
            <th className="text-left" scope="col">
              Modifier
            </th>
            {blows.map(({ blow }) => (
              <th
                className="pl-2 whitespace-nowrap"
                scope="col"
                key={blow.limb}
              >
                {blow.limb === 'leftArm' ? 'Left' : 'Right'} Arm
              </th>
            ))}
          </tr>
        </thead>
      )}
      <tbody>
        <tr>
          <th scope="row" className="text-left font-normal">
            Base
          </th>
          {blows.map(({ blow, toHit }) => (
            <td key={blow.limb ?? 'body'}>{signed(toHit.baseToHit)}</td>
          ))}
        </tr>
        {rows.map(({ name, values }, index) => (
          <tr key={index} data-testid={`physical-forecast-modifier-${index}`}>
            <th scope="row" className="text-left font-normal">
              {name}
            </th>
            {blows.map(({ blow }, i) => (
              <td key={blow.limb ?? 'body'}>
                {values[i] === undefined ? '—' : signed(values[i])}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TargetNumberSection({
  blow,
  toHit,
  title = 'Target Number',
}: {
  readonly blow: IPhysicalAttackInput;
  readonly toHit: IPhysicalToHitResult;
  readonly title?: string;
}): React.ReactElement {
  const probability = physicalHitChance(
    blow.attackType,
    toHit.finalToHit,
    blow.pilotAbilities,
  );
  return (
    <div
      className="flex flex-col justify-center"
      data-testid="physical-forecast-tn-section"
    >
      <div className="flex items-center justify-between">
        <span className="font-normal">{title}</span>
        <div className="flex items-center gap-3">
          <span className="text-sm" data-testid="physical-forecast-tn">
            <RollText text={`TN ${toHit.finalToHit}+`} />
          </span>
          <span className="sr-only">Hit chance</span>
          <span
            className="text-tactical-text-strong font-semibold"
            data-testid="physical-forecast-prob"
          >
            {probability}%
          </span>
        </div>
      </div>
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
  onMiss,
  limb,
  targetName,
  onDeclare,
  unavailable,
  onClose,
  showZweihanderToggle = false,
  zweihanderTwoHanded = false,
  onZweihanderTwoHandedChange,
}: PhysicalAttackPreviewProps): React.ReactElement {
  const board = useBattleSurface();
  const heading = React.useContext(ForecastHeading);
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
  const warning = missWarning(onMiss);
  const bothArms = blows.length > 1;
  const label = attackTypeLabel(
    attackInput.attackType,
    limb ?? attackInput.limb,
  );

  const title = (
    <BattleRow data-forecast-heading="">
      <span className="text-balance">
        {label}
        <span className={board ? 'sr-only' : undefined}>
          {' '}
          · {targetName ?? 'Target'}
        </span>
      </span>
      <BattleAction
        icon="close"
        label="Close Preview"
        onClick={onClose}
        data-testid="physical-forecast-back-button"
      />
    </BattleRow>
  );
  return (
    <BattleSection
      role="region"
      id={PHYSICAL_ATTACK_PREVIEW_ID}
      ref={board ? showPreview : undefined}
      tabIndex={board ? -1 : undefined}
      className="flex flex-col px-2 text-sm"
      aria-label="Physical attack preview"
      data-testid="physical-attack-preview"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      {heading ? createPortal(title, heading) : title}
      {showZweihanderToggle && (
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={zweihanderTwoHanded}
            onChange={(event) =>
              onZweihanderTwoHandedChange?.(event.target.checked)
            }
            data-testid="physical-forecast-zweihander-toggle"
          />
          Two-handed Zweihander
        </label>
      )}

      {!toHit.allowed && (
        <BattleRow role="alert" data-testid="physical-forecast-restriction">
          {toHit.restrictionReason ?? 'Attack not allowed'}
        </BattleRow>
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
            <div data-testid="physical-forecast-damage-section">
              <div className="flex items-center justify-between">
                <span className="font-normal">Damage on hit</span>
                {warning && (
                  <span className="text-warning text-xs font-semibold">
                    {warning}
                  </span>
                )}
                <span
                  className="text-tactical-text-strong font-semibold"
                  data-testid="physical-forecast-damage"
                >
                  {blows.map((each) => each.damage.targetDamage).join(' + ')}
                </span>
              </div>

              {damage.damageOnSpikes !== undefined && (
                <p className="text-xs" data-testid="physical-forecast-spikes">
                  On a location with spikes: {spikeDamageText(damage)} damage
                </p>
              )}
              {damage.attackerDamage > 0 && (
                <p
                  className="mt-1 text-xs font-semibold"
                  data-testid="physical-forecast-self-damage"
                >
                  Self-risk: {damage.attackerDamage} damage to attacker
                  {damage.attackerPSR ? ' (auto PSR)' : ''}
                </p>
              )}
            </div>
          )}
          {(!needsNoRoll(attackInput.attackType, toHit.finalToHit) ||
            !dealsNoDamage(attackInput.attackType)) && (
            <details>
              <summary className="min-h-11 cursor-pointer py-0! leading-[44px]">
                Roll Details
              </summary>
              {!needsNoRoll(attackInput.attackType, toHit.finalToHit) && (
                <RollModifiers blows={blows} />
              )}
              {!dealsNoDamage(attackInput.attackType) && (
                <p
                  className="py-1 text-xs"
                  data-testid="physical-forecast-hit-table"
                >
                  Damage location: {HIT_TABLE_LABELS[damage.hitTable]}
                </p>
              )}
            </details>
          )}
        </>
      )}
      <BattleOutlet into="commit">
        <BattleAction
          icon="check"
          tone="primary"
          label={'Declare ' + label}
          onClick={onDeclare}
          disabled={unavailable || !toHit.allowed}
          data-testid="physical-forecast-confirm-button"
        />
      </BattleOutlet>
    </BattleSection>
  );
}
