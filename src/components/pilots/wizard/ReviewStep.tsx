import React from 'react';

import { Badge, Card } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { IPilotIdentity, IPilotSkills, getPilotRating } from '@/types/pilot';

import { SkillPreview } from './SkillsStep';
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
      <div className="mb-6 text-center">
        <h3 className="text-text-theme-primary text-lg font-semibold">
          Review &amp; Confirm
        </h3>
        <p className="text-text-theme-secondary mt-1 text-sm">
          Verify your pilot details before creation
        </p>
      </div>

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
            <h4 className="text-text-theme-primary truncate text-xl font-bold">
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

          <div className="flex-shrink-0 text-right">
            <div className="text-accent text-3xl font-bold tabular-nums">
              {getPilotRating(currentSkills)}
            </div>
            <div className="text-text-theme-secondary text-xs">
              Gunnery/Piloting
            </div>
          </div>
        </div>
      </Card>

      <SkillPreview
        skills={currentSkills}
        label="Combat Skills"
        showPointCost={isCustomMode}
      />

      {mode === 'statblock' && (
        <div className="flex items-start gap-3 rounded-lg border border-amber-600/30 bg-amber-900/20 p-3">
          <AppIcon name="warning" className="mt-0.5 text-amber-400" />
          <p className="text-sm text-amber-200">
            Statblock pilots are not saved to the database. They&apos;re
            intended for quick NPC creation during gameplay.
          </p>
        </div>
      )}
    </div>
  );
}
