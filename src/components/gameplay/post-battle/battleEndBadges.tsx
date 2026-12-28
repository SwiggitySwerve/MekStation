/**
 * How a unit and its pilot came out of a battle, as badges. The post-battle
 * review and a co-op mission's card both show them.
 */
import React, { useState } from 'react';

import { Badge } from '@/components/ui/Badge';
import { LogSign } from '@/components/ui/Log';
import { KindSign, UnitEndSign } from '@/components/ui/LogKind';
import { readDeltaExitReason } from '@/lib/battle-session/outcome/deltaExitReason';
import {
  type ICombatOutcome,
  type IUnitCombatDelta,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';

import { recordedUnitName } from '../recordedUnitName';

function statusBadgeVariant(
  status: UnitFinalStatus,
): 'emerald' | 'amber' | 'orange' | 'red' | 'slate' {
  switch (status) {
    case UnitFinalStatus.Intact:
      return 'emerald';
    case UnitFinalStatus.Damaged:
      return 'amber';
    case UnitFinalStatus.Crippled:
      return 'orange';
    case UnitFinalStatus.Destroyed:
      return 'red';
    case UnitFinalStatus.Ejected:
      return 'slate';
    default:
      return 'slate';
  }
}

const EXIT_LABEL = { ejected: 'Ejected', retreated: 'Retreated' } as const;

/**
 * Find the human-readable designation for a unit by walking the
 * composed Phase 1 report. The delta only carries the unit id; the
 * report carries the designation that was on the record sheet.
 */
export function designationFor(
  { units }: ICombatOutcome['report'],
  unitId: string,
): string {
  const unit = units.find((one) => one.unitId === unitId);
  return recordedUnitName(unit?.designation ?? unitId);
}

/**
 * A badge whose icon stands for a word. A tap writes the word beside the icon
 * and another takes it away, because a finger cannot hover. The word is the one
 * the sign holds for screen readers.
 */
function SignBadge(
  props: React.ComponentProps<typeof Badge>,
): React.ReactElement {
  const [named, setNamed] = useState(false);
  return (
    <button
      type="button"
      onClick={() => setNamed(!named)}
      className={`focus-visible:ring-accent rounded-control inline-flex cursor-pointer items-center p-0 focus-visible:ring-2 focus-visible:outline-none pointer-coarse:min-h-9 ${
        named
          ? '[&_.relative]:inline-flex [&_.relative]:items-center [&_.relative]:gap-1 [&_.sr-only]:not-sr-only'
          : ''
      }`}
    >
      <Badge size="sm" {...props} />
    </button>
  );
}

/** How the unit left the battle, if it did, and the state it ended in. */
export function UnitEndBadges({
  outcome,
  delta,
}: {
  readonly outcome: ICombatOutcome;
  readonly delta: IUnitCombatDelta;
}): React.ReactElement {
  const exitReason = readDeltaExitReason(outcome, delta);
  return (
    <>
      {exitReason !== null ? (
        <SignBadge variant="sky" data-testid={`casualty-exit-${delta.unitId}`}>
          <UnitEndSign code={exitReason} word={EXIT_LABEL[exitReason]} />
        </SignBadge>
      ) : null}
      <SignBadge
        variant={statusBadgeVariant(delta.finalStatus)}
        data-testid={`casualty-status-${delta.unitId}`}
      >
        <UnitEndSign code={delta.finalStatus} />
      </SignBadge>
    </>
  );
}

function pilotStatusBadge(status: PilotFinalStatus): {
  variant: 'emerald' | 'amber' | 'orange' | 'red' | 'slate';
  label: React.ReactNode;
} {
  switch (status) {
    case PilotFinalStatus.Active:
      return {
        variant: 'emerald',
        label: <KindSign kind="intact" word="Active" />,
      };
    case PilotFinalStatus.Wounded:
      return { variant: 'amber', label: <KindSign kind="wounded" /> };
    case PilotFinalStatus.Unconscious:
      return {
        variant: 'orange',
        label: (
          <LogSign icon="unconscious" word="Unconscious" title="Unconscious" />
        ),
      };
    case PilotFinalStatus.KIA:
      return { variant: 'red', label: <KindSign kind="killed" /> };
    case PilotFinalStatus.MIA:
      return { variant: 'slate', label: <KindSign kind="missing" /> };
    case PilotFinalStatus.Captured:
      return { variant: 'slate', label: <KindSign kind="captured" /> };
    default:
      return { variant: 'slate', label: status };
  }
}

export function PilotStatusBadge({
  status,
  'data-testid': testId,
}: {
  readonly status: PilotFinalStatus;
  readonly 'data-testid'?: string;
}): React.ReactElement {
  const { variant, label } = pilotStatusBadge(status);
  return (
    <SignBadge variant={variant} data-testid={testId}>
      {label}
    </SignBadge>
  );
}
