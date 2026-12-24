/**
 * Pilot Progression Panel
 *
 * Displays pilot XP, skills, and upgrade options. Hosts the SPA editor
 * via `<PilotAbilitiesPanel>` (Phase 5 Wave 2a) — the legacy
 * `AbilityPurchaseModal` was retired so we don't ship two SPA UIs.
 */

import React, { useState } from 'react';

import { Card, Notice } from '@/components/ui';
import {
  campaignSkillUpgradeCost,
  type CampaignSkillTerms,
} from '@/lib/campaign/progression/combatSkillUpgrade';
import { usePilotSelector } from '@/stores/usePilotStore';
import {
  IPilot,
  getGunneryImprovementCost,
  getPilotingImprovementCost,
} from '@/types/pilot';

import { CombatSkills, type SkillName } from './CombatSkills';
import { PilotAbilitiesPanel } from './PilotAbilitiesPanel';

interface PilotProgressionPanelProps {
  /** The pilot to display progression for */
  pilot: IPilot;
  /** Optional callback when pilot is updated */
  onUpdate?: () => void;
  /** The campaign the pilot serves in sets the price of an upgrade. */
  campaignTerms?: CampaignSkillTerms;
}

export function PilotProgressionPanel({
  pilot,
  onUpdate,
  campaignTerms,
}: PilotProgressionPanelProps): React.ReactElement {
  const improveGunnery = usePilotSelector((state) => state.improveGunnery);
  const improvePiloting = usePilotSelector((state) => state.improvePiloting);
  const error = usePilotSelector((state) => state.error);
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

  const handleUpgrade = async (skill: SkillName) => {
    const improve = skill === 'gunnery' ? improveGunnery : improvePiloting;
    setUpgrading(skill);
    const success = await improve(pilot.id, campaignTerms);
    setUpgrading(null);
    if (success) {
      onUpdate?.();
    }
  };

  // The Phase 5 SPA editor decides creation-flow gating from the URL
  // query (`?creating=1`) so the create page can hand off to the detail
  // page without forking layout. Outside that window the panel renders
  // the same chrome but disables Remove + flaws + origin-only.
  const isCreationFlow =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('creating') === '1';

  return (
    <div className="space-y-6" data-testid="pilot-progression-panel">
      <Card
        variant="accent-left"
        accentColor="amber"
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
        skills={pilot.skills}
        upgrades={{
          costs: { gunnery: gunneryCost, piloting: pilotingCost },
          availableXp,
          upgrading,
          onUpgrade: handleUpgrade,
        }}
      />

      <PilotAbilitiesPanel
        pilot={pilot}
        isCreationFlow={isCreationFlow}
        onPilotChange={onUpdate}
        embedded
      />

      {/* Skill and ability actions share the store's one error. */}
      <Notice>{error}</Notice>
    </div>
  );
}
