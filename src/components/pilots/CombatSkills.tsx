import { useId } from 'react';

import { Button, Card, CardSection } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { skillTrainingRefusal } from '@/lib/campaign/progression/skillTrainingCost';
import { formatCBills } from '@/types/campaign/Money';
import { IPilotSkills, MIN_SKILL_VALUE } from '@/types/pilot';

import { SkillLevelBadge, skillTextClass } from './SkillLevel';

export type SkillName = keyof IPilotSkills;

/** What it takes to raise the skills of a pilot who can still advance. */
export interface ISkillUpgrades {
  readonly costs: Readonly<Record<SkillName, number | null>>;
  readonly availableXp: number;
  /** C-bills the campaign charges for the next level, and what it has. */
  readonly training?: Readonly<Record<SkillName, number>>;
  readonly funds?: number;
  readonly upgrading: SkillName | null;
  readonly onUpgrade: (skill: SkillName) => void;
}

const SKILL_LABELS: Record<SkillName, string> = {
  gunnery: 'Gunnery',
  piloting: 'Piloting',
};

/** The cost of the next level, with what is missing when it is not covered. */
function costText(
  value: number,
  cost: number | null,
  availableXp: number,
): string {
  if (cost === null) return 'No upgrade available.';
  const price = `Upgrade cost: ${cost} XP (${value} → ${value - 1}).`;
  return availableXp >= cost
    ? price
    : `${price} Need ${cost - availableXp} more XP.`;
}

function SkillRow({
  skill,
  value,
  upgrades,
  trade,
}: {
  readonly skill: SkillName;
  readonly value: number;
  readonly upgrades?: ISkillUpgrades;
  readonly trade?: string;
}): React.ReactElement {
  const costId = useId();
  const cost = upgrades?.costs[skill] ?? null;
  const isMaxed = value <= MIN_SKILL_VALUE;
  const fee = upgrades?.training?.[skill] ?? 0;
  const shortOfFunds = skillTrainingRefusal(fee, upgrades?.funds ?? 0);

  return (
    <li
      aria-label={SKILL_LABELS[skill]}
      className={`flex items-center gap-3 py-3 ${trade ? 'flex-wrap' : ''}`}
    >
      <span
        className={`w-8 text-center text-2xl font-bold tabular-nums ${skillTextClass(value)}`}
      >
        {value}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-text-theme-primary font-semibold">
            {SKILL_LABELS[skill]}
          </span>
          <SkillLevelBadge value={value} />
        </div>
        {upgrades && (
          <p id={costId} className="text-text-theme-secondary mt-1 text-xs">
            {isMaxed
              ? 'Maximum level reached.'
              : costText(value, cost, upgrades.availableXp)}
            {!isMaxed && cost !== null && fee > 0 && (
              <> {shortOfFunds ?? `Training costs ${formatCBills(fee)}.`}</>
            )}
          </p>
        )}
      </div>
      {upgrades && !isMaxed && (
        <Button
          onClick={() => upgrades.onUpgrade(skill)}
          disabled={
            cost === null ||
            upgrades.availableXp < cost ||
            shortOfFunds !== undefined ||
            upgrades.upgrading !== null
          }
          isLoading={upgrades.upgrading === skill}
          aria-describedby={costId}
          leftIcon={<AppIcon name="arrow-up" size="inline" />}
        >
          {trade ? `Upgrade as ${trade}` : 'Upgrade'}
        </Button>
      )}
    </li>
  );
}

/** Gunnery and piloting, once, with the upgrade beside each where possible. */
export function CombatSkills({
  skills,
  upgrades,
  title = 'Combat Skills',
  trade,
  children,
}: {
  readonly skills: IPilotSkills;
  readonly upgrades?: ISkillUpgrades;
  readonly title?: string;
  /** Named on the upgrades when the pilot has other trades. */
  readonly trade?: string;
  readonly children?: React.ReactNode;
}): React.ReactElement {
  return (
    <Card variant="dark">
      <CardSection title={title}>
        <ul className="divide-border-theme-subtle divide-y">
          <SkillRow
            skill="gunnery"
            value={skills.gunnery}
            upgrades={upgrades}
            trade={trade}
          />
          <SkillRow
            skill="piloting"
            value={skills.piloting}
            upgrades={upgrades}
            trade={trade}
          />
        </ul>
        {children}
      </CardSection>
    </Card>
  );
}
