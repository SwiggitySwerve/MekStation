/**
 * PilotXpPanel
 *
 * Per-pilot summary card: name, wound state, KIA/MIA status and the XP that
 * applying the outcome will add under the campaign's options.
 *
 * The processor writes the XP and wounds; this panel previews them. Wounds and
 * final status are the engine's, and XP comes from `battleXP`, which the
 * processor reads too.
 *
 * @module components/gameplay/post-battle/PilotXpPanel
 */

import React from 'react';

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

/** The XP applying the outcome will add for this delta's pilot (`battleXP`). */
function xpGain(
  outcome: ICombatOutcome,
  delta: IUnitCombatDelta,
  options: ICampaignOptions,
  campaignKills: number,
): number {
  const kills = outcome.report.units.find(
    (u) => u.unitId === delta.unitId,
  )?.kills;
  return battleXP(
    { pilotId: delta.pilotRef ?? delta.unitId, campaignKills },
    options,
    {
      killed:
        seatState(delta.pilotState, 0).finalStatus === PilotFinalStatus.KIA,
      kills: kills ?? 0,
      neverArrived: delta.neverArrived,
    },
  );
}

function unnamedPilot(outcome: ICombatOutcome, delta: IUnitCombatDelta) {
  const unit = outcome.report.units.find((u) => u.unitId === delta.unitId);
  return unit ? `Pilot of ${unit.designation}` : 'Unnamed Pilot';
}

function PilotRow({
  outcome,
  delta,
  pilotNames,
  careerKills,
  options,
}: {
  readonly outcome: ICombatOutcome;
  readonly delta: IUnitCombatDelta;
  readonly pilotNames: Readonly<Record<string, string>>;
  readonly careerKills: Readonly<Record<string, number>>;
  readonly options: ICampaignOptions;
}): React.ReactElement {
  const pilot = seatState(delta.pilotState, 0);
  const { variant, label } = pilotStatusBadge(pilot.finalStatus);
  const displayName = pilotNames[delta.unitId] ?? unnamedPilot(outcome, delta);
  const xp = xpGain(outcome, delta, options, careerKills[delta.unitId] ?? 0);
  const isKia = pilot.finalStatus === PilotFinalStatus.KIA;
  // Clamp wounds to the 0..6 tracker capacity so junk data never
  // produces 7+ filled dots.
  const wounds = Math.min(6, Math.max(0, pilot.wounds));

  return (
    <li
      className="border-border-theme-subtle flex items-center justify-between border-b py-3 last:border-b-0"
      data-testid={`pilot-row-${delta.unitId}`}
    >
      <div>
        <div className="text-text-theme-primary font-medium">{displayName}</div>
        <div
          className="mt-1 flex items-center gap-1"
          aria-label={`Wounds taken: ${wounds} of 6`}
          data-testid={`pilot-wound-tracker-${delta.unitId}`}
        >
          {Array.from({ length: 6 }).map((_, i) => (
            <span
              key={i}
              data-testid={`pilot-wound-dot-${delta.unitId}-${i}`}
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
            data-testid={`pilot-kia-notice-${delta.unitId}`}
          >
            KIA, so no scenario XP. Kills still count.
          </div>
        )}
        <div className="text-text-theme-secondary mt-1 text-xs">
          <KindSign kind="experience" word="XP Gain:" />{' '}
          <span className="text-emerald-400">+{xp}</span>
        </div>
      </div>
      <Badge
        variant={variant}
        size="sm"
        data-testid={`pilot-status-${delta.unitId}`}
      >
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
              <PilotRow
                key={delta.unitId}
                outcome={outcome}
                delta={delta}
                pilotNames={pilotNames}
                careerKills={careerKills}
                options={options}
              />
            ))}
          </ul>
        )}
      </CardSection>
    </Card>
  );
}
