/** The target picker, roll and damage rows for every live battle.
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import React from 'react';

import {
  eligiblePhysicalAttackOptionCount,
  physicalAttackAnnouncement,
} from './PhysicalAttackPanel.model';
import {
  PhysicalAttackOptionList,
  PhysicalAttackTargetList,
} from './PhysicalAttackPanel.renderers';

type PhysicalAttackPlanViewProps = React.ComponentProps<
  typeof PhysicalAttackTargetList
> &
  React.ComponentProps<typeof PhysicalAttackOptionList> & {
    readonly notices?: React.ReactNode;
    readonly targetOptions?: React.ReactNode;
    readonly children?: React.ReactNode;
    readonly className?: string;
  };

export function PhysicalAttackPlanView({
  className = '',
  meleeTargets,
  selectedTargetId,
  onSelectTarget,
  notices,
  targetOptions,
  children,
  ...rows
}: PhysicalAttackPlanViewProps): React.ReactElement {
  const announcement = physicalAttackAnnouncement(
    meleeTargets.length,
    rows.hasTarget,
    eligiblePhysicalAttackOptionCount(rows.options),
  );
  return (
    <section
      className={`bg-surface-base border-border-theme-subtle flex flex-col gap-3 border-t p-3 ${className}`}
      aria-label="Physical attack planning"
      data-testid="physical-attack-panel"
    >
      <header>
        <h3 className="text-text-theme-primary text-sm font-semibold">
          Physical Attacks
        </h3>
        {meleeTargets.length > 0 && (
          <p className="text-text-theme-muted text-xs">
            Pick an adjacent enemy, then declare an attack from the row list.
          </p>
        )}
      </header>
      <p
        role="status"
        aria-live="polite"
        className="sr-only"
        data-testid="physical-attack-phase-announcement"
      >
        {announcement}
      </p>
      {notices}
      <PhysicalAttackTargetList
        meleeTargets={meleeTargets}
        selectedTargetId={selectedTargetId}
        onSelectTarget={onSelectTarget}
      />
      {targetOptions}
      <PhysicalAttackOptionList {...rows} />
      {children}
    </section>
  );
}
