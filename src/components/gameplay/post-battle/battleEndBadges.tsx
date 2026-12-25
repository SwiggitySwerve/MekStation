/**
 * How a unit and its pilot came out of a battle, as badges. The post-battle
 * review and a co-op mission's card both show them.
 */
import React from 'react';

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
  outcome: ICombatOutcome,
  unitId: string,
): string {
  const report = outcome.report.units.find((u) => u.unitId === unitId);
  return recordedUnitName(report?.designation ?? unitId);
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
        <Badge
          variant="sky"
          size="sm"
          data-testid={`casualty-exit-${delta.unitId}`}
        >
          <UnitEndSign code={exitReason} word={EXIT_LABEL[exitReason]} />
        </Badge>
      ) : null}
      <Badge
        variant={statusBadgeVariant(delta.finalStatus)}
        size="sm"
        data-testid={`casualty-status-${delta.unitId}`}
      >
        <UnitEndSign code={delta.finalStatus} />
      </Badge>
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
    <Badge variant={variant} size="sm" data-testid={testId}>
      {label}
    </Badge>
  );
}
