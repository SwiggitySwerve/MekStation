/** The target picker, roll and damage rows for every live battle.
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

type PhysicalAttackPlanViewProps = Omit<
  React.ComponentProps<typeof PhysicalAttackTargetList>,
  'eligibleCount'
> &
  React.ComponentProps<typeof PhysicalAttackOptionList> & {
    readonly notices?: React.ReactNode;
    readonly targetOptions?: React.ReactNode;
    readonly children?: React.ReactNode;
    /** The attacker is a battle armor squad, which attacks only legs. */
    readonly isSquad?: boolean;
    /** A target in this same hex is one the squad can already attack. */
    readonly attackerPosition?: { readonly q: number; readonly r: number };
  };

export function PhysicalAttackPlanView({
  isSquad = false,
  attackerPosition,
  meleeTargets,
  selectedTargetId,
  onSelectTarget,
  notices,
  targetOptions,
  children,
  ...rows
}: PhysicalAttackPlanViewProps): React.ReactElement {
  const eligibleCount = eligiblePhysicalAttackOptionCount(rows.options);
  const announcement = physicalAttackAnnouncement(
    meleeTargets.length,
    rows.hasTarget,
    eligibleCount,
  );
  const sharesHex = meleeTargets.some(
    ({ position }) =>
      position.q === attackerPosition?.q && position.r === attackerPosition.r,
  );
  return (
    <section
      className="bg-surface-base border-border-theme-subtle flex flex-col gap-3 border-t p-3"
      aria-label="Physical attack planning"
      data-testid="physical-attack-panel"
    >
      <header
        data-attack-chosen={(!isSquad && !!selectedTargetId) || undefined}
      >
        <h3 className="text-text-theme-primary text-sm font-semibold">
          Physical Attacks
        </h3>
        {meleeTargets.length > 0 && !(isSquad && sharesHex) && (
          <p className="text-text-theme-muted text-xs">
            {isSquad
              ? "A leg attack needs a 'Mech in this squad's own hex. Move into its hex first."
              : selectedTargetId
                ? 'Choose an attack.'
                : 'Tap a target below, then an attack.'}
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
        eligibleCount={rows.hasTarget ? eligibleCount : 0}
      />
      {targetOptions}
      <PhysicalAttackOptionList {...rows} />
      {children}
    </section>
  );
}
