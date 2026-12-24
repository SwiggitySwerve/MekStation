import React from 'react';

import { Badge, Card, Notice } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { IPilotIdentity, IPilotSkills } from '@/types/pilot';

import { CombatSkills } from '../CombatSkills';
import { PointCost } from './SkillsStep';
import { CreationMode, MODE_INFO } from './WizardTypes';

interface ReviewStepProps {
  identity: IPilotIdentity;
  mode: CreationMode;
  currentSkills: IPilotSkills;
  isCustomMode: boolean;
}

export function ReviewStep({
  identity,
  mode,
  currentSkills,
  isCustomMode,
}: ReviewStepProps): React.ReactElement {
  return (
    <div className="space-y-6">
      <h3 className="text-text-theme-primary text-center font-semibold">
        Review &amp; Confirm
      </h3>

      <Card variant="accent-left" accentColor="amber" className="p-5">
        <div className="flex items-start gap-4">
          <div className="bg-surface-raised flex h-16 w-16 flex-shrink-0 items-center justify-center rounded-lg">
            <AppIcon
              name="pilot"
              size="feature"
              className="text-text-theme-secondary"
            />
          </div>

          <div className="min-w-0 flex-1">
            <h4 className="text-text-theme-primary truncate text-lg font-bold">
              {identity.name}
            </h4>
            {identity.callsign && (
              <p className="text-accent font-medium">
                &quot;{identity.callsign}&quot;
              </p>
            )}
            {identity.affiliation && (
              <p className="text-text-theme-secondary mt-1 text-sm">
                {identity.affiliation}
              </p>
            )}

            <div className="mt-2 flex items-center gap-2">
              <Badge
                variant={mode === 'statblock' ? 'amber' : 'emerald'}
                size="sm"
              >
                {mode === 'statblock' ? 'Statblock' : 'Persistent'}
              </Badge>
              <Badge variant="slate" size="sm">
                {MODE_INFO[mode].title}
              </Badge>
            </div>
          </div>
        </div>
      </Card>

      <CombatSkills skills={currentSkills}>
        {isCustomMode && <PointCost skills={currentSkills} />}
      </CombatSkills>

      {mode === 'statblock' && (
        <Notice tone="warning">
          Statblock pilots are not saved to your roster. They&apos;re intended
          for quick NPC creation during gameplay.
        </Notice>
      )}
    </div>
  );
}
