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
      className="flex min-w-0 flex-col text-sm"
      aria-label="Physical attack planning"
      data-testid="physical-attack-panel"
    >
      <header
        data-attack-chosen={(!isSquad && !!selectedTargetId) || undefined}
      >
        <h3 className="sr-only">Physical Attacks</h3>
        {meleeTargets.length > 0 &&
          !(isSquad && sharesHex) &&
          (isSquad || !selectedTargetId) && (
            <p className="px-2 py-1 text-xs">
              {isSquad
                ? "A leg attack needs a 'Mech in this squad's own hex. Move into its hex first."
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
      {!rows.preview && (
        <PhysicalAttackTargetList
          meleeTargets={meleeTargets}
          selectedTargetId={selectedTargetId}
          onSelectTarget={onSelectTarget}
          eligibleCount={rows.hasTarget ? eligibleCount : 0}
        />
      )}
      {targetOptions}
      <PhysicalAttackOptionList {...rows} />
      {children}
    </section>
  );
}
