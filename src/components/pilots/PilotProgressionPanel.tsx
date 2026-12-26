/**
 * Pilot Progression Panel
 *
 * Displays pilot XP, skills and skill upgrades. Abilities are not here: each
 * screen mounts `<PilotAbilitiesPanel>` in its own place.
 */

import React, { useState } from 'react';

import { Card, Notice } from '@/components/ui';
import {
  campaignSkillUpgradeCost,
  type CampaignSkillTerms,
} from '@/lib/campaign/progression/combatSkillUpgrade';
import { SKILL_PRICE_RULE } from '@/lib/campaign/progression/skillCostTraits';
import { skillTrainingPrice } from '@/lib/campaign/progression/skillTrainingCost';
import { usePilotSelector } from '@/stores/usePilotStore';
import {
  IPilot,
  getGunneryImprovementCost,
  getPilotingImprovementCost,
} from '@/types/pilot';

import { CombatSkills, type SkillName } from './CombatSkills';

interface PilotProgressionPanelProps {
  /** The pilot to display progression for */
  pilot: IPilot;
  /** The campaign the pilot serves in sets the price of an upgrade. */
  campaignTerms?: CampaignSkillTerms;
  /** The trade these skills are of, for a pilot who has others besides it. */
  trade?: string;
}

export function PilotProgressionPanel({
  pilot,
  campaignTerms,
  trade,
}: PilotProgressionPanelProps): React.ReactElement {
  const improveGunnery = usePilotSelector((state) => state.improveGunnery);
  const improvePiloting = usePilotSelector((state) => state.improvePiloting);
  const refreshPilot = usePilotSelector((state) => state.refreshPilot);
  const error = usePilotSelector((state) => state.error);
  const [refusal, setRefusal] = useState<string>();
  const [upgrading, setUpgrading] = useState<SkillName | null>(null);

  // Calculate XP and costs
  const availableXp = pilot.career?.xp ?? 0;
  const totalXpEarned = pilot.career?.totalXpEarned ?? 0;
  const { gunnery, piloting } = pilot.skills;
  const gunneryCost = campaignTerms
    ? (campaignSkillUpgradeCost('gunnery', gunnery, campaignTerms) ?? null)
    : getGunneryImprovementCost(gunnery);
  const pilotingCost = campaignTerms
    ? (campaignSkillUpgradeCost('piloting', piloting, campaignTerms) ?? null)
    : getPilotingImprovementCost(piloting);

  const training = {
    gunnery: skillTrainingPrice('gunnery', gunnery, campaignTerms ?? {}),
    piloting: skillTrainingPrice('piloting', piloting, campaignTerms ?? {}),
  };

  const handleUpgrade = async (skill: SkillName) => {
    const improve = skill === 'gunnery' ? improveGunnery : improvePiloting;
    setUpgrading(skill);
    setRefusal(undefined);
    try {
      const unsaved =
        trade &&
        training[skill] === 0 &&
        (await (
          await import('@/stores/campaign/campaignPersonnelActions')
        ).keepLaterTrades(pilot, skill));
      if (unsaved) setRefusal(unsaved);
      else if (training[skill] > 0) {
        // Loaded on demand: the campaign store is large.
        const { trainForMoney } =
          await import('@/stores/campaign/campaignTrainingActions');
        const { applied, reason } = await trainForMoney(pilot, skill);
        if (applied) await refreshPilot(pilot.id);
        else setRefusal(reason ?? 'The training could not be saved.');
      } else await improve(pilot.id, campaignTerms);
    } finally {
      setUpgrading(null);
    }
  };

  return (
    <div className="space-y-6" data-testid="pilot-progression-panel">
      <Card
        variant="accent-left"
        className="flex flex-wrap items-baseline justify-between gap-2"
      >
        <p className="text-text-theme-primary">
          <span className="text-accent text-lg font-bold tabular-nums">
            {availableXp}
          </span>{' '}
          XP available
        </p>
        <p className="text-text-theme-secondary text-xs tabular-nums">
          {totalXpEarned} XP earned, {totalXpEarned - availableXp} XP spent
        </p>
      </Card>

      <CombatSkills
        trade={trade}
        skills={pilot.skills}
        upgrades={{
          costs: { gunnery: gunneryCost, piloting: pilotingCost },
          availableXp,
          training,
          funds: campaignTerms?.funds,
          upgrading,
          onUpgrade: handleUpgrade,
        }}
      />

      {campaignTerms && (
        <p className="text-text-theme-secondary text-sm">{SKILL_PRICE_RULE}</p>
      )}

      <Notice>{refusal ?? error}</Notice>
    </div>
  );
}
