/**
 * CasualtyPanel
 *
 * Lists every player-side unit that ended damaged or destroyed, or that
 * ejected or retreated, with a per-unit damage summary: exit badge, final
 * status badge,
 * destroyed locations, destroyed components, ammo bins consumed, and
 * final heat reading.
 *
 * Operates on the campaign-facing `IUnitCombatDelta` slice of the
 * outcome; exits are read through `readDeltaExitReason`, which consults
 * the report log only for outcomes stored before `exitReason` existed.
 *
 * @module components/gameplay/post-battle/CasualtyPanel
 */

import React from 'react';

import { Badge } from '@/components/ui/Badge';
import { Card, CardSection } from '@/components/ui/Card';
import { LogSign } from '@/components/ui/Log';
import { UnitEndSign } from '@/components/ui/LogKind';
import { readDeltaExitReason } from '@/lib/battle-session/outcome/deltaExitReason';
import {
  type ICombatOutcome,
  type IUnitCombatDelta,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { plural } from '@/utils/formatting/plural';

import { humanLocation } from '../damageFeedback';
import { recordedUnitName } from '../recordedUnitName';
import { useNamedReport } from './useNamedReport';

export interface CasualtyPanelProps {
  /** Hand-off shape from the engine. */
  readonly outcome: ICombatOutcome;
  /** Side this UI player controls. Defaults to Player. */
  readonly playerSide?: GameSide;
  /** Unit name lookup keyed by unit id; design and pilot when left out. */
  readonly unitNames?: Readonly<Record<string, string>>;
  /** Pilot name lookup keyed by unit id. */
  readonly pilotNames?: Readonly<Record<string, string>>;
}

/**
 * Map a unit's final status onto a badge variant. Intact stays muted
 * because intact units don't appear in the casualty list — but we keep
 * the mapping exhaustive so a future refactor that surfaces *all*
 * units doesn't get a surprise default.
 */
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

/** The bins carry ids only, so the row gives their total. */
function ammoLeft(bins: Readonly<Record<string, number>>): string {
  const rounds = Object.values(bins);
  const total = rounds.reduce((sum, left) => sum + left, 0);
  return `${plural(total, 'shot')} in ${plural(rounds.length, 'bin')}`;
}

const EXIT_LABEL = { ejected: 'Ejected', retreated: 'Retreated' } as const;

/**
 * Find the human-readable designation for a unit by walking the
 * composed Phase 1 report. The delta only carries the unit id; the
 * report carries the designation that was on the record sheet.
 */
function designationFor(
  { units }: ICombatOutcome['report'],
  unitId: string,
): string {
  const unit = units.find((one) => one.unitId === unitId);
  return recordedUnitName(unit?.designation ?? unitId);
}

/**
 * One row in the casualty list. Extracted so the empty / non-empty
 * paths in `CasualtyPanel` stay legible.
 */
function CasualtyRow({
  outcome,
  delta,
  unitName,
  pilotName,
}: {
  readonly outcome: ICombatOutcome;
  readonly delta: IUnitCombatDelta;
  readonly unitName: string;
  readonly pilotName: string | undefined;
}): React.ReactElement {
  const exitReason = readDeltaExitReason(outcome, delta);
  // A unit the roster does not have is named by, or with, its pilot.
  const pilotBelow =
    pilotName && unitName !== pilotName && !unitName.endsWith(`(${pilotName})`);
  return (
    <li
      className="border-border-theme-subtle border-b py-3 last:border-b-0"
      data-testid={`casualty-row-${delta.unitId}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-text-theme-primary font-medium">{unitName}</div>
          {pilotBelow && (
            <div className="text-text-theme-secondary text-xs">{pilotName}</div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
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
        </div>
      </div>
      <div className="text-text-theme-secondary mt-1 text-xs">
        <LogSign icon="flame" word="Heat at End:" title="Heat at End" />{' '}
        {delta.heatEnd}
        {delta.destroyedLocations.length > 0 ? (
          <>
            {' '}
            &middot;{' '}
            <LogSign
              icon="destroyed"
              word="Destroyed Locations:"
              title="Destroyed Locations"
            />{' '}
            <span className="text-red-400">
              {delta.destroyedLocations.map(humanLocation).join(', ')}
            </span>
          </>
        ) : null}
      </div>
      {delta.destroyedComponents.length > 0 ? (
        <div
          className="text-text-theme-secondary mt-1 text-xs"
          data-testid={`casualty-components-${delta.unitId}`}
        >
          <LogSign
            icon="criticals"
            word="Components Destroyed:"
            title="Components Destroyed"
          />{' '}
          <span className="text-amber-400">
            {delta.destroyedComponents.join(', ')}
          </span>
        </div>
      ) : null}
      {Object.keys(delta.ammoRemaining).length > 0 ? (
        <div
          className="text-text-theme-secondary mt-1 text-xs"
          data-testid={`casualty-ammo-${delta.unitId}`}
        >
          <LogSign icon="ammo" word="Ammo Left:" title="Ammo Left" />{' '}
          <span className="text-cyan-400">{ammoLeft(delta.ammoRemaining)}</span>
        </div>
      ) : null}
    </li>
  );
}

export function CasualtyPanel({
  outcome,
  playerSide = GameSide.Player,
  unitNames = {},
  pilotNames = {},
}: CasualtyPanelProps): React.ReactElement {
  const report = useNamedReport(outcome.report);
  // Player-side units that took meaningful damage or left the battle by
  // ejecting or retreating. Intact units that stayed don't belong here.
  const casualties = outcome.unitDeltas.filter(
    (d) =>
      d.side === playerSide &&
      !d.playedBy &&
      (d.finalStatus !== UnitFinalStatus.Intact ||
        readDeltaExitReason(outcome, d) !== null),
  );

  return (
    <Card data-testid="casualty-panel">
      <CardSection title="Casualties" titleColor="rose">
        {casualties.length === 0 ? (
          <p
            className="text-text-theme-secondary text-sm"
            data-testid="casualty-empty"
          >
            No casualties — all units returned intact.
          </p>
        ) : (
          <ul className="divide-border-theme-subtle">
            {casualties.map((delta) => (
              <CasualtyRow
                key={delta.unitId}
                outcome={outcome}
                delta={delta}
                unitName={
                  unitNames[delta.unitId] ??
                  designationFor(report, delta.unitId)
                }
                pilotName={pilotNames[delta.unitId]}
              />
            ))}
          </ul>
        )}
      </CardSection>
    </Card>
  );
}
