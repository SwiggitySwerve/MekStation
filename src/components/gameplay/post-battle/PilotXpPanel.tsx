/**
 * PilotXpPanel
 *
 * Summary card for each person: name, wound state, KIA/MIA status and the XP
 * that applying the outcome will add under the campaign's options. A unit with
 * a crew of several people lists each with their seat.
 *
 * The processor writes the XP and wounds; this panel previews them. Wounds and
 * final status are the engine's, and XP comes from `battleXP`, which the
 * processor reads too.
 *
 * @module components/gameplay/post-battle/PilotXpPanel
 */

import React from 'react';

import type { IReviewedCrew } from '@/lib/campaign/processors/crewResults';

import { Badge } from '@/components/ui/Badge';
import { Card, CardSection } from '@/components/ui/Card';
import { LogSign } from '@/components/ui/Log';
import { KindSign } from '@/components/ui/LogKind';
import { seatState } from '@/lib/campaign/personnel/vehicleCrew';
import { battleXP } from '@/lib/campaign/progression/xpAwards';
import {
  createDefaultCampaignOptions,
  type ICampaignOptions,
} from '@/types/campaign/Campaign';
import {
  type ICombatOutcome,
  type IUnitCombatDelta,
  PilotFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

export interface PilotXpPanelProps {
  /** Hand-off shape from the engine. */
  readonly outcome: ICombatOutcome;
  /** Side this UI player controls. Defaults to Player. */
  readonly playerSide?: GameSide;
  /** Pilot name lookup keyed by unit id. */
  readonly pilotNames?: Readonly<Record<string, string>>;
  /** Each unit's pilot's career kills before this battle; 0 when left out. */
  readonly careerKills?: Readonly<Record<string, number>>;
  /** The crews of several people, keyed by unit id. */
  readonly crews?: Readonly<Record<string, IReviewedCrew>>;
  /** The campaign's options; its XP amounts default as the apply step's do. */
  readonly options?: ICampaignOptions;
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

function unnamedPilot(outcome: ICombatOutcome, delta: IUnitCombatDelta) {
  const unit = outcome.report.units.find((u) => u.unitId === delta.unitId);
  return unit ? `Pilot of ${unit.designation}` : 'Unnamed Pilot';
}

/** The rows of a unit: its pilot, then the rest of its crew. */
function UnitRows({
  outcome,
  delta,
  pilotName,
  careerKills,
  crew,
  options,
}: {
  readonly outcome: ICombatOutcome;
  readonly delta: IUnitCombatDelta;
  readonly pilotName: string | undefined;
  readonly careerKills: number;
  readonly crew: IReviewedCrew | undefined;
  readonly options: ICampaignOptions;
}): React.ReactElement {
  const { unitId } = delta;
  const report = outcome.report.units.find((u) => u.unitId === unitId);
  const unitName = crew?.unitName;
  const people = [
    {
      name: pilotName ?? unnamedPilot(outcome, delta),
      seat: crew?.pilotSeat,
      state: seatState(delta.pilotState, 0),
      careerKills,
    },
    ...(crew?.others ?? []),
  ];
  return (
    <>
      {people.map(({ name, seat, state, careerKills: kills }, place) => (
        <PersonRow
          key={place}
          rowId={place === 0 ? unitId : `${unitId}-${place}`}
          name={name}
          seat={seat && unitName ? `${seat} · ${unitName}` : seat}
          state={state}
          xp={battleXP(
            // The amount does not depend on who it is.
            { pilotId: unitId, campaignKills: kills },
            options,
            {
              killed: state.finalStatus === PilotFinalStatus.KIA,
              kills: report?.kills ?? 0,
              neverArrived: delta.neverArrived,
            },
          )}
        />
      ))}
    </>
  );
}

function PersonRow({
  rowId,
  name,
  seat,
  state,
  xp,
}: {
  readonly rowId: string;
  readonly name: string;
  readonly seat: string | undefined;
  readonly state: IUnitCombatDelta['pilotState'];
  readonly xp: number;
}): React.ReactElement {
  const { variant, label } = pilotStatusBadge(state.finalStatus);
  const isKia = state.finalStatus === PilotFinalStatus.KIA;
  // Clamp wounds to the 0..6 tracker capacity so junk data never
  // produces 7+ filled dots.
  const wounds = Math.min(6, Math.max(0, state.wounds));

  return (
    <li
      className="border-border-theme-subtle flex items-center justify-between border-b py-3 last:border-b-0"
      data-testid={`pilot-row-${rowId}`}
    >
      <div>
        <div className="text-text-theme-primary font-medium">{name}</div>
        {seat && (
          <div className="text-text-theme-secondary text-xs">{seat}</div>
        )}
        <div
          className="mt-1 flex items-center gap-1"
          aria-label={`Wounds taken: ${wounds} of 6`}
          data-testid={`pilot-wound-tracker-${rowId}`}
        >
          {Array.from({ length: 6 }).map((_, i) => (
            <span
              key={i}
              data-testid={`pilot-wound-dot-${rowId}-${i}`}
              data-filled={i < wounds ? 'true' : 'false'}
              className={
                i < wounds
                  ? 'inline-block h-2 w-2 rounded-full bg-red-500'
                  : 'bg-surface-raised/60 inline-block h-2 w-2 rounded-full'
              }
            />
          ))}
          <span className="text-text-theme-secondary ml-2 text-xs">
            {wounds}/6
          </span>
        </div>
        {isKia && (
          <div
            className="mt-1 text-xs text-red-400"
            data-testid={`pilot-kia-notice-${rowId}`}
          >
            KIA, so no scenario XP. Kills still count.
          </div>
        )}
        <div className="text-text-theme-secondary mt-1 text-xs">
          <KindSign kind="experience" word="XP Gain:" />{' '}
          <span className="text-emerald-400">+{xp}</span>
        </div>
      </div>
      <Badge variant={variant} size="sm" data-testid={`pilot-status-${rowId}`}>
        {label}
      </Badge>
    </li>
  );
}

export function PilotXpPanel({
  outcome,
  playerSide = GameSide.Player,
  pilotNames = {},
  careerKills = {},
  crews = {},
  options = createDefaultCampaignOptions(),
}: PilotXpPanelProps): React.ReactElement {
  const playerDeltas = outcome.unitDeltas.filter(
    (d) => d.side === playerSide && !d.playedBy,
  );

  return (
    <Card data-testid="pilot-xp-panel">
      <CardSection title="Pilot XP & Wounds" titleColor="cyan">
        {playerDeltas.length === 0 ? (
          <p
            className="text-text-theme-secondary text-sm"
            data-testid="pilot-empty"
          >
            No pilots to update.
          </p>
        ) : (
          <ul className="divide-border-theme-subtle">
            {playerDeltas.map((delta) => (
              <UnitRows
                key={delta.unitId}
                outcome={outcome}
                delta={delta}
                pilotName={pilotNames[delta.unitId]}
                careerKills={careerKills[delta.unitId] ?? 0}
                crew={crews[delta.unitId]}
                options={options}
              />
            ))}
          </ul>
        )}
      </CardSection>
    </Card>
  );
}
