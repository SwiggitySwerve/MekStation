/** Aerospace Velocity tab: the thrust of the design, and what follows from it. */

import React from 'react';

import { useAerospaceStore } from '@/stores/useAerospaceStore';

import {
  CountField,
  DerivedValue,
  EditorCard,
  FieldGrid,
} from '../shared/EditorParts';

export interface AerospaceVelocityTabProps {
  readOnly?: boolean;
  className?: string;
}

export function AerospaceVelocityTab({
  readOnly = false,
  className = '',
}: AerospaceVelocityTabProps): React.ReactElement {
  const safeThrust = useAerospaceStore((s) => s.safeThrust);
  const maxThrust = useAerospaceStore((s) => s.maxThrust);
  const engineRating = useAerospaceStore((s) => s.engineRating);
  const setSafeThrust = useAerospaceStore((s) => s.setSafeThrust);
  return (
    <div className={className} data-testid="aerospace-velocity-tab">
      <EditorCard title="Thrust">
        <FieldGrid>
          <CountField
            label="Safe Thrust"
            value={safeThrust}
            min={1}
            max={12}
            onChange={(next) => setSafeThrust(Math.max(1, Math.min(12, next)))}
            disabled={readOnly}
            testIds={{
              decrease: 'aerospace-thrust-decrease',
              input: 'aerospace-safe-thrust-input',
              increase: 'aerospace-thrust-increase',
            }}
          />
          <DerivedValue label="Max Thrust" data-testid="aerospace-max-thrust">
            {maxThrust}
          </DerivedValue>
          <DerivedValue label="Engine Rating">{engineRating}</DerivedValue>
        </FieldGrid>
      </EditorCard>
    </div>
  );
}
