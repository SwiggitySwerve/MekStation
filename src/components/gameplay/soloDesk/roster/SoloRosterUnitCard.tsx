/**
 * One roster unit: pilot, force, eligibility, saved condition against its
 * construction limits, and the repair tickets open for it.
 */
import { useId, type ReactElement } from 'react';

import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { SerializedCampaignRosterEntry } from '@/types/campaign/SerializedCampaign';

import { CampaignFact } from '@/components/campaign/CampaignRow';
import {
  pilotStatusDisplayLabel,
  repairStatusDisplayLabel,
  repairWorkLabel,
} from '@/components/campaign/campaignStatusLabels';
import { readinessStatusVariant } from '@/components/campaign/missionLaunchReadinessPanel';
import { readinessVariant } from '@/components/campaign/RosterStateCards';
import { Badge } from '@/components/ui/Badge';
import { Disclosure } from '@/components/ui/Disclosure';
import { MAX_WOUNDS } from '@/constants/PilotConstants';
import { plural } from '@/utils/formatting/plural';

import {
  ELIGIBILITY_LABEL,
  isBelowLimit,
  repairHours,
  repairTarget,
  unmatchedParts,
  variantSuffix,
  type IConditionGroup,
  type IRosterUnitView,
} from './soloRosterModel';

const termClass = 'text-text-theme-secondary text-xs';
const cellClass = 'px-2 py-1';

export function PilotFacts({
  pilot,
}: {
  readonly pilot: SerializedCampaignRosterEntry;
}): ReactElement {
  return (
    <span className="text-text-theme-secondary flex flex-wrap gap-x-3 gap-y-1 text-xs">
      <span>{pilotStatusDisplayLabel(pilot.status)}</span>
      <CampaignFact icon="wound" word="Wounds">
        {`${pilot.wounds} of ${MAX_WOUNDS}`}
      </CampaignFact>
      {pilot.recoveryTime > 0 ? (
        <CampaignFact icon="clock" word="Recovery">
          {`${plural(pilot.recoveryTime, 'day')} to recover`}
        </CampaignFact>
      ) : null}
      <CampaignFact
        icon="star"
        word="Experience"
      >{`${pilot.xp} XP`}</CampaignFact>
      <CampaignFact icon="mission" word="Missions">
        {plural(pilot.campaignMissions, 'mission')}
      </CampaignFact>
      {pilot.departureReason ? (
        <span>{`Departed: ${pilot.departureReason}`}</span>
      ) : null}
    </span>
  );
}

function ConditionTable({
  caption,
  head,
  group,
}: {
  readonly caption: string;
  readonly head: string;
  readonly group: IConditionGroup;
}): ReactElement | null {
  if (group.rows.length === 0) return null;
  const numeric = `${cellClass} text-right tabular-nums`;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <caption className="text-text-theme-primary py-1 text-left font-medium">
          {caption}
        </caption>
        <thead className="text-text-theme-secondary">
          <tr>
            <th scope="col" className={`${cellClass} text-left`}>
              {head}
            </th>
            <th scope="col" className={numeric}>
              Current
            </th>
            <th scope="col" className={numeric}>
              Limit
            </th>
            <th scope="col" className={`${cellClass} text-left`}>
              Status
            </th>
          </tr>
        </thead>
        <tbody className="text-text-theme-primary">
          {group.rows.map((row) => (
            <tr key={row.key} className="border-border-theme-subtle border-t">
              <th scope="row" className={`${cellClass} text-left font-normal`}>
                {row.label}
              </th>
              <td className={numeric}>{row.current ?? 'Not recorded'}</td>
              <td className={numeric}>{row.limit ?? 'Not recorded'}</td>
              <td className={cellClass}>
                {isBelowLimit(row) ? 'Below limit' : ''}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Condition({
  view,
  name,
}: {
  readonly view: IRosterUnitView;
  readonly name: string;
}): ReactElement | null {
  const state = view.condition;
  // An undamaged unit that never fought has nothing to report.
  if (state.kind === 'unrecorded') return null;
  const lines: readonly [string, string][] = [
    ['Armor', state.armor.summary],
    [state.structureLabel, state.structure.summary],
    ['Ammunition', state.ammo.summary],
  ];
  return (
    <div className="space-y-2">
      <ul aria-label={`Condition for ${name}`} className="space-y-1 text-sm">
        {lines.map(([term, value]) => (
          <li key={term} className="flex flex-wrap justify-between gap-x-2">
            <span className={termClass}>{term}</span>
            <span className="text-text-theme-primary tabular-nums">
              {value}
            </span>
          </li>
        ))}
        {state.destroyedLocations.length > 0 ? (
          <li className="text-sm">
            <span className={termClass}>Destroyed Locations </span>
            {state.destroyedLocations.join(', ')}
          </li>
        ) : null}
        {state.destroyedComponents.length > 0 ? (
          <li className="text-sm">
            <span className={termClass}>Destroyed Components </span>
            {state.destroyedComponents.join(', ')}
          </li>
        ) : null}
        {state.heatEnd > 0 ? (
          <li className="text-sm">
            <span className={termClass}>Heat at Last Battle </span>
            {state.heatEnd}
          </li>
        ) : null}
      </ul>
      <Disclosure title="Condition by Location and Bin">
        <div className="space-y-2">
          <ConditionTable
            caption={`Armor for ${name}`}
            head="Location"
            group={state.armor}
          />
          <ConditionTable
            caption={`${state.structureLabel} for ${name}`}
            head="Location"
            group={state.structure}
          />
          <ConditionTable
            caption={`Ammunition for ${name}`}
            head="Bin"
            group={state.ammo}
          />
        </div>
      </Disclosure>
    </div>
  );
}

export function RepairItems({
  tickets,
  label,
  showUnit = false,
}: {
  readonly tickets: readonly IRepairTicket[];
  readonly label: string;
  readonly showUnit?: boolean;
}): ReactElement {
  return (
    <ul aria-label={label} className="space-y-1">
      {tickets.map((ticket) => {
        const parts = unmatchedParts(ticket);
        const target = repairTarget(ticket);
        return (
          <li
            key={ticket.ticketId}
            className="bg-surface-raised/40 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-2 py-1 text-xs"
          >
            <span className="text-text-theme-primary font-medium">
              {repairWorkLabel(ticket)}
            </span>
            {showUnit ? (
              <span className="text-text-theme-secondary">{`Unit ${ticket.unitId}`}</span>
            ) : null}
            {target ? (
              <span className="text-text-theme-secondary">{target}</span>
            ) : null}
            <span className="text-text-theme-primary">
              {repairStatusDisplayLabel(ticket.status)}
            </span>
            <span className="text-text-theme-secondary tabular-nums">
              {repairHours(ticket)}
            </span>
            {parts > 0 ? (
              <span className="text-text-theme-secondary">{`${plural(parts, 'part')} needed`}</span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function SoloRosterUnitCard({
  view,
}: {
  readonly view: IRosterUnitView;
}): ReactElement {
  const headingId = useId();
  const { entry, pilot, pilotId, crew, forces, repairs } = view;
  const name = entry.unit.unitName;
  const variant = variantSuffix(name, entry.unit.chassisVariant);
  return (
    <article
      aria-labelledby={headingId}
      className="border-border-theme-subtle space-y-3 border-t pt-3"
      data-testid={`solo-roster-unit-${entry.unit.unitId}`}
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <h3 id={headingId} className="text-text-theme-primary font-semibold">
          {name}
          {variant ? (
            <>
              {' '}
              <span className="text-text-theme-secondary text-sm font-normal">
                {variant}
              </span>
            </>
          ) : null}
        </h3>
        <span className="flex flex-wrap gap-1">
          <Badge variant={readinessVariant(entry.readiness)} size="sm">
            {entry.readiness}
          </Badge>
          <Badge variant={readinessStatusVariant(entry.status)} size="sm">
            {ELIGIBILITY_LABEL[entry.status]}
          </Badge>
        </span>
      </header>

      <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1 text-sm">
        <dt className={termClass}>Pilot</dt>
        <dd className="text-text-theme-primary min-w-0">
          {pilot ? (
            <span className="flex flex-col gap-1">
              <span>{pilot.pilotName}</span>
              <PilotFacts pilot={pilot} />
            </span>
          ) : pilotId ? (
            'Pilot record missing'
          ) : (
            'No pilot assigned'
          )}
        </dd>
        {crew.length > 0 ? (
          <>
            <dt className={termClass}>Crew</dt>
            <dd className="text-text-theme-primary min-w-0 space-y-1">
              {crew.map((member) => (
                <span key={member.pilotId} className="flex flex-col gap-1">
                  <span>{member.pilotName}</span>
                  <PilotFacts pilot={member} />
                </span>
              ))}
            </dd>
          </>
        ) : null}
        <dt className={termClass}>Force</dt>
        <dd className="text-text-theme-primary">
          {forces.length > 0 ? forces.join(', ') : 'Not in a force'}
        </dd>
      </dl>

      {entry.reasons.length > 0 ? (
        <ul
          aria-label={`Eligibility notes for ${name}`}
          className="text-text-theme-secondary list-disc space-y-0.5 pl-5 text-xs"
        >
          {entry.reasons.map((reason) => (
            <li key={`${reason.code}:${reason.message}`}>{reason.message}</li>
          ))}
        </ul>
      ) : null}

      <Condition view={view} name={name} />

      {repairs.length > 0 ? (
        <RepairItems tickets={repairs} label={`Repairs for ${name}`} />
      ) : null}
    </article>
  );
}
