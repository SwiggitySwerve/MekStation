/**
 * Campaign Forces Page (TO&E)
 * Table of Organization and Equipment - manage force hierarchy.
 */
import { useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import {
  Badge,
  EmptyState,
  LoadingState,
  PageError,
  PageLayout,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  CampaignPageFrame,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import { ForceAssignments } from '@/pages-modules/gameplay/campaigns/ForceAssignments';
import { ForceRolePicker } from '@/pages-modules/gameplay/campaigns/ForceRolePicker';
import { useGuestForces } from '@/pages-modules/gameplay/campaigns/useGuestForces';
import { FormationLevel } from '@/types/campaign/enums';
import { IForce } from '@/types/campaign/Force';

// =============================================================================
// Force Tree Node Component
// =============================================================================

interface ForceNodeProps {
  campaign: ICampaign;
  force: IForce;
  allForces: Map<string, IForce>;
  level: number;
}

const FORMATION_VARIANT: Partial<
  Record<FormationLevel, 'blue' | 'emerald' | 'yellow' | 'red'>
> = {
  [FormationLevel.LANCE]: 'blue',
  [FormationLevel.COMPANY]: 'emerald',
  [FormationLevel.BATTALION]: 'yellow',
  [FormationLevel.REGIMENT]: 'red',
};

function ForceNode({
  campaign,
  force,
  allForces,
  level,
}: ForceNodeProps): React.ReactElement {
  const [isExpanded, setIsExpanded] = useState(true);
  const hasChildren = force.subForceIds.length > 0;
  const indent = level * 24;

  return (
    <div>
      <div
        className="hover:bg-surface-raised/50 flex cursor-pointer flex-wrap items-center gap-3 rounded p-3 transition-colors"
        style={{ paddingLeft: `${indent + 12}px` }}
        onClick={() => hasChildren && setIsExpanded(!isExpanded)}
      >
        {/* Expand/Collapse Icon */}
        {hasChildren ? (
          <AppIcon
            name="chevron-right"
            className={`text-text-theme-secondary h-4 w-4 transition-transform ${isExpanded ? 'rotate-90' : ''}`}
          />
        ) : (
          <div className="w-4" />
        )}

        {/* Force Icon */}
        <AppIcon name="force" className="text-accent" />

        {/* Force Name */}
        <span className="text-text-theme-primary min-w-0 flex-1 basis-32 font-semibold">
          {force.name}
        </span>

        {/* Formation Level Badge */}
        <Badge variant={FORMATION_VARIANT[force.formationLevel] ?? 'slate'}>
          {force.formationLevel}
        </Badge>

        {/* Force Type */}
        <span className="text-text-theme-secondary text-sm">
          {force.forceType}
        </span>

        {/* Unit Count */}
        <span className="text-text-theme-secondary text-sm">
          {force.unitIds.length} {force.unitIds.length === 1 ? 'unit' : 'units'}
        </span>
      </div>

      <ForceRolePicker campaign={campaign} force={force} indent={indent} />

      {/* Child Forces */}
      {hasChildren && isExpanded && (
        <div>
          {force.subForceIds.map((subForceId) => {
            const subForce = allForces.get(subForceId);
            if (!subForce) return null;
            return (
              <ForceNode
                key={subForceId}
                campaign={campaign}
                force={subForce}
                allForces={allForces}
                level={level + 1}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

// =============================================================================
// Main Page Component
// =============================================================================

export default function ForcesPage(): React.ReactElement {
  const { campaign, isClient, breadcrumbs } =
    useCampaignPageShell('Forces (TO&E)');
  useGuestForces(campaign);

  // Hydration fix — see PT-102 (`src/pages/gameplay/campaigns/index.tsx`).
  // Show loading state during SSR/hydration
  if (!isClient) {
    return (
      <PageLayout
        title="Forces (TO&E)"
        subtitle="Loading forces..."
        maxWidth="wide"
      >
        <LoadingState />
      </PageLayout>
    );
  }

  if (!campaign) {
    return (
      <PageError
        title="Campaign Not Found"
        message="Return to campaigns list to select a campaign."
        backLink="/gameplay/campaigns"
        backLabel="Back to Campaigns"
      />
    );
  }

  // Get root force
  const rootForce = campaign.forces.get(campaign.rootForceId);

  return (
    <CampaignPageFrame
      campaign={campaign}
      title="Forces (TO&E)"
      subtitle={`${campaign.name} - Table of Organization and Equipment`}
      currentPage="forces"
      breadcrumbs={breadcrumbs}
    >
      {!rootForce ? (
        <EmptyState
          icon={
            <div className="bg-surface-raised/50 mx-auto flex h-16 w-16 items-center justify-center rounded-full">
              <AppIcon
                name="force"
                size="feature"
                className="text-text-theme-muted"
              />
            </div>
          }
          title="No Force Structure"
          message="This campaign has no force organization defined."
        />
      ) : (
        <CampaignPanel
          title="Force Hierarchy"
          note={`${campaign.forces.size} total forces`}
        >
          <div className="space-y-1">
            <ForceNode
              campaign={campaign}
              force={rootForce}
              allForces={campaign.forces}
              level={0}
            />
          </div>
        </CampaignPanel>
      )}
      {rootForce && <ForceAssignments campaign={campaign} />}
    </CampaignPageFrame>
  );
}
