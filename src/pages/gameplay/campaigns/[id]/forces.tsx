/**
 * Campaign Forces Page (TO&E)
 * Table of Organization and Equipment - manage force hierarchy.
 */
import { useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { PageLayout, Card, EmptyState, Badge } from '@/components/ui';
import { SvgIcon } from '@/components/ui/SvgIcon';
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
          <SvgIcon
            size="control"
            className={`text-text-theme-secondary h-4 w-4 transition-transform ${isExpanded ? 'rotate-90' : ''}`}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M9 5l7 7-7 7"
            />
          </SvgIcon>
        ) : (
          <div className="w-4" />
        )}

        {/* Force Icon */}
        <SvgIcon
          size="control"
          className="text-accent h-5 w-5"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
          />
        </SvgIcon>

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
              <SvgIcon
                size="feature"
                className="text-text-theme-muted h-8 w-8"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                />
              </SvgIcon>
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
              <SvgIcon
                size="feature"
                className="text-text-theme-muted h-8 w-8"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
                />
              </SvgIcon>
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
