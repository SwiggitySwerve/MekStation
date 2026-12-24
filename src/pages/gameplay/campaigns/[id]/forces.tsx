/**
 * Campaign Forces Page (TO&E)
 * Table of Organization and Equipment - manage force hierarchy.
 */
import { useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { PageLayout, Card, EmptyState, Badge } from '@/components/ui';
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

function ForceNode({
  campaign,
  force,
  allForces,
  level,
}: ForceNodeProps): React.ReactElement {
  const [isExpanded, setIsExpanded] = useState(true);
  const hasChildren = force.subForceIds.length > 0;
  const indent = level * 24;

  const getFormationColor = (formationLevel: FormationLevel): string => {
    switch (formationLevel) {
      case FormationLevel.LANCE:
        return 'bg-blue-500/20 text-blue-400';
      case FormationLevel.COMPANY:
        return 'bg-green-500/20 text-green-400';
      case FormationLevel.BATTALION:
        return 'bg-yellow-500/20 text-yellow-400';
      case FormationLevel.REGIMENT:
        return 'bg-red-500/20 text-red-400';
      default:
        return 'bg-surface-raised/20 text-text-theme-secondary';
    }
  };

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
        <Badge className={getFormationColor(force.formationLevel)}>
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
        <div className="animate-pulse">
          <Card className="h-96">
            <div className="h-full" />
          </Card>
        </div>
      </PageLayout>
    );
  }

  // Handle campaign not found
  if (!campaign) {
    return (
      <PageLayout
        title="Forces (TO&E)"
        subtitle="Campaign not found"
        maxWidth="wide"
      >
        <EmptyState
          icon={
            <div className="bg-surface-raised/50 mx-auto flex h-16 w-16 items-center justify-center rounded-full">
              <AppIcon
                name="warning"
                size="feature"
                className="text-text-theme-muted"
              />
            </div>
          }
          title="Campaign not found"
          message="Return to campaigns list to select a campaign."
        />
      </PageLayout>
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
          title="No force structure"
          message="This campaign has no force organization defined."
        />
      ) : (
        <Card>
          <div className="border-border-theme mb-4 border-b pb-4">
            <h2 className="text-text-theme-primary text-lg font-semibold">
              Force Hierarchy
            </h2>
            <p className="text-text-theme-secondary mt-1 text-sm">
              {campaign.forces.size} total forces
            </p>
          </div>

          <div className="space-y-1">
            <ForceNode
              campaign={campaign}
              force={rootForce}
              allForces={campaign.forces}
              level={0}
            />
          </div>
        </Card>
      )}
      {rootForce && <ForceAssignments campaign={campaign} />}
    </CampaignPageFrame>
  );
}
