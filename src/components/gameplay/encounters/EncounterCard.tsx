/**
 * EncounterCard
 *
 * One row on the encounter list page. Renders the encounter name, status,
 * description, template, and a per-side pill for the player and opponent
 * slot. Two pill flavours per side:
 *
 *  - "set + valid"     — gray pill with the force name (or `OpFor: Generated`
 *                        for an opponent slot fed by `opForConfig`).
 *  - "missing"         — amber pill with `Player force missing` /
 *                        `Opponent force missing` when the row stored a
 *                        forceId but the hydrated reference came back null
 *                        (the force was deleted out from under the row).
 *  - "empty"           — amber pill with `No Player Force` / `No Opponent`
 *                        when the row never had a force in that slot.
 *
 * Broken-state detection runs through `encounterBrokenRefs(encounter,
 * rawForceIds)` so this component shares the same predicate as the detail
 * page repair banner. The page passes `rawForceIds` in from the store
 * slot populated by `loadEncounters()`.
 */

import Link from 'next/link';

import { Badge, buttonClasses, Card } from '@/components/ui';
import {
  encounterBrokenRefs,
  type IRawForceIds,
} from '@/services/encounter/encounterBrokenRefs';
import { IEncounter, SCENARIO_TEMPLATES } from '@/types/encounter';
import { encounterDescription } from '@/utils/encounterDescription';
import { encounterForceName } from '@/utils/encounterForceName';
import { getStatusColor, getStatusLabel } from '@/utils/encounterStatus';

export interface EncounterCardProps {
  readonly encounter: IEncounter;
  /** The encounter's page. */
  readonly href: string;
  readonly onOpen?: () => void;
  /** Its running battle, when this browser holds one. */
  readonly battleHref?: string;
  /**
   * Raw stored force-id strings for this encounter. When `null` the card
   * defaults to "no missing refs" — useful for callers (older server
   * builds) that don't have the rawForceIds payload.
   */
  readonly rawForceIds?: IRawForceIds | null;
}

/** A force name can be longer than the card: it wraps. */
const WRAPPING = 'max-w-full !whitespace-normal [overflow-wrap:anywhere]';

const EMPTY_RAW_IDS: IRawForceIds = {
  playerForceId: null,
  opponentForceId: null,
};

export function EncounterCard({
  encounter,
  href,
  onOpen,
  battleHref,
  rawForceIds,
}: EncounterCardProps): React.ReactElement {
  const template = encounter.template
    ? SCENARIO_TEMPLATES.find((t) => t.type === encounter.template)
    : null;

  const description = encounterDescription(encounter);

  // Detect broken refs via the shared helper so the card and the detail
  // page banner agree on the predicate. When rawForceIds is unavailable
  // (legacy server) treat both sides as "not
  // missing" — the helper still returns `false/false` for empty inputs.
  const broken = encounterBrokenRefs(encounter, rawForceIds ?? EMPTY_RAW_IDS);

  return (
    <Card
      variant="interactive"
      className="relative h-full"
      data-testid={`encounter-card-${encounter.id}`}
    >
      <div className="mb-3 flex items-start justify-between gap-2">
        <h2
          className="text-text-theme-primary min-w-0 font-semibold [overflow-wrap:anywhere]"
          data-testid="encounter-name"
        >
          {/* The link covers the card; Continue Battle lies above it. */}
          <Link
            prefetch={false}
            href={href}
            onClick={onOpen}
            className="after:absolute after:inset-0 after:rounded-xl"
          >
            {encounter.name}
          </Link>
        </h2>
        <Badge
          variant={getStatusColor(encounter.status)}
          data-testid="encounter-status"
        >
          {getStatusLabel(encounter.status)}
        </Badge>
      </div>

      {description && (
        <p className="text-text-theme-secondary mb-3 line-clamp-2 text-sm">
          {description}
        </p>
      )}

      {template && (
        <div className="text-text-theme-muted mb-3 text-xs">
          Template: {template.name}
        </div>
      )}

      <div className="flex flex-wrap gap-2 text-xs">
        {/* Player slot — broken (amber + "missing") wins over the empty
            amber pill, which itself wins over the gray "Set" pill. */}
        {broken.playerForceMissing ? (
          <Badge variant="warning" data-testid="encounter-card-player-missing">
            Player force missing
          </Badge>
        ) : encounter.playerForce ? (
          <Badge variant="muted" className={WRAPPING}>
            Player: {encounterForceName(encounter, 'player') || 'Set'}
          </Badge>
        ) : (
          <Badge variant="warning">No Player Force</Badge>
        )}

        {/* Opponent slot — same precedence: broken > set > opForConfig
            generation > empty. */}
        {broken.opponentForceMissing ? (
          <Badge
            variant="warning"
            data-testid="encounter-card-opponent-missing"
          >
            Opponent force missing
          </Badge>
        ) : encounter.opponentForce ? (
          <Badge variant="muted" className={WRAPPING}>
            Opponent: {encounterForceName(encounter, 'opponent') || 'Set'}
          </Badge>
        ) : encounter.opForConfig ? (
          <Badge variant="muted">OpFor: Generated</Badge>
        ) : (
          <Badge variant="warning">No Opponent</Badge>
        )}
      </div>

      <div className="border-border-theme-subtle text-text-theme-muted mt-3 border-t pt-3 text-xs">
        Updated: {new Date(encounter.updatedAt).toLocaleDateString()}
      </div>
      {battleHref && (
        <Link
          prefetch={false}
          href={battleHref}
          className={`${buttonClasses('primary')} relative z-10 mt-3`}
        >
          Continue Battle
        </Link>
      )}
    </Card>
  );
}
