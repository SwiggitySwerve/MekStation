import Link from 'next/link';
import React from 'react';

import type { ICoopParticipationRecord } from '@/lib/campaign/coop/coopRuntimeSession';
import type { IForce } from '@/types/campaign/Force';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CoopParticipationPicker } from '@/components/campaign/coop';
import { Select } from '@/components/ui';

import type { MissionForcePick } from './useMissionForces';

const COMMAND_HQ = 'command-hq';

/** One player of the session and, once known, what they bring. */
export interface IMissionPlayer {
  readonly playerId: string;
  readonly name: string;
  readonly record?: ICoopParticipationRecord;
}

interface IMissionForcesPanelProps {
  readonly campaignId: string;
  /** The campaign's forces that hold units. */
  readonly forces: readonly IForce[];
  readonly localPlayerId: string;
  readonly localPick: MissionForcePick;
  readonly others: readonly IMissionPlayer[];
  readonly isGameMaster: boolean;
  readonly hidden: string;
  readonly customObjective: boolean;
  /** "Name: why" for a unit that damage or the battle's air keeps home. */
  readonly whyStaysHome: (unitId: string) => string | undefined;
  readonly onChoose: (playerId: string, pick: MissionForcePick) => void;
}

function forceLabel(force: IForce): string {
  const count = force.unitIds.length;
  return `${force.name} (${count} ${count === 1 ? 'Unit' : 'Units'})`;
}

/**
 * Every player's force for the mission. A player picks a free force for
 * themselves; the game master picks for anybody, and giving someone a force
 * that is taken swaps the two players' forces. A force holding a unit that
 * stays home is listed but cannot be picked, with the reason below.
 */
export function MissionForcesPanel({
  campaignId,
  forces,
  localPlayerId,
  localPick,
  others,
  isGameMaster,
  hidden,
  customObjective,
  whyStaysHome,
  onChoose,
}: IMissionForcesPanelProps): React.ReactElement {
  const holders = new Map<string, { playerId: string; name: string }>();
  if (localPick.forceId)
    holders.set(localPick.forceId, { playerId: localPlayerId, name: 'You' });
  for (const { playerId, name, record } of others)
    if (record?.forceId) holders.set(record.forceId, { playerId, name });

  const held = new Map<string, readonly { id: string; why: string }[]>();
  for (const force of forces) {
    const home = force.unitIds.flatMap((id) => {
      const why = whyStaysHome(id);
      return why ? [{ id, why }] : [];
    });
    if (home.length > 0) held.set(force.id, home);
  }

  const optionsFor = (playerId: string) =>
    forces.flatMap((force) => {
      const holder = holders.get(force.id);
      const taken = holder && holder.playerId !== playerId;
      if (taken && !isGameMaster) return [];
      return [
        {
          value: force.id,
          disabled: held.has(force.id),
          label: held.has(force.id)
            ? `${forceLabel(force)} - Stays Home`
            : taken
              ? `${forceLabel(force)} - Swap With ${holder.name}`
              : forceLabel(force),
        },
      ];
    });

  const free = forces.find((force) => {
    const holder = holders.get(force.id);
    return (
      !held.has(force.id) && (!holder || holder.playerId === localPlayerId)
    );
  });
  const localOptions = optionsFor(localPlayerId);
  const forcesLink = (
    <Link
      prefetch={false}
      href={`/gameplay/campaigns/${encodeURIComponent(campaignId)}/forces`}
      className="text-accent underline"
    >
      {isGameMaster ? 'Move Units Between Forces' : 'See the Forces'}
    </Link>
  );
  const staysHome = held.size > 0 && (
    <div
      data-testid="mission-force-stays-home"
      className="text-text-theme-secondary space-y-1 text-sm break-words"
    >
      {Array.from(held.values())
        .flat()
        .map(({ id, why }) => (
          <p key={id}>{why}</p>
        ))}
      <p>{forcesLink}</p>
    </div>
  );
  const canDeploy =
    free !== undefined ||
    (localPick.choice === 'deploy' && !held.has(localPick.forceId ?? ''));
  // With no force to take, the reason stands where Deploy says it is off.
  const reasonAtDeploy = !canDeploy && held.size > 0;

  return (
    <div className="space-y-4" data-testid="mission-forces">
      <CoopParticipationPicker
        playerName={isGameMaster ? 'You (Host)' : 'You (Guest)'}
        hostHiddenInformation={isGameMaster ? hidden : undefined}
        customObjective={customObjective}
        value={localPick.choice}
        onChange={(choice) => {
          if (choice === 'command-hq') onChoose(localPlayerId, { choice });
          else if (free) onChoose(localPlayerId, { choice, forceId: free.id });
        }}
        canDeploy={canDeploy}
        cannotDeployReason={reasonAtDeploy ? staysHome : undefined}
        otherPlayerChoice={
          others.length > 0 &&
          others.every((player) => player.record?.choice === 'command-hq')
            ? 'command-hq'
            : undefined
        }
      >
        {localPick.choice === 'deploy' && localOptions.length > 0 && (
          <Select
            label="Your Force"
            data-testid="mission-force-own"
            value={localPick.forceId ?? ''}
            placeholder={localPick.forceId ? undefined : 'Pick a Force'}
            options={localOptions}
            onChange={(event) =>
              onChoose(localPlayerId, {
                choice: 'deploy',
                forceId: event.target.value,
              })
            }
          />
        )}
        {!reasonAtDeploy && staysHome}
        {!free && held.size === 0 && localPick.choice !== 'deploy' && (
          <p
            data-testid="mission-force-none-free"
            className="text-text-theme-secondary text-sm"
          >
            No free force has units. {forcesLink}
          </p>
        )}
      </CoopParticipationPicker>

      {others.length > 0 && (
        <CampaignPanel level={3} title="Other Players">
          <ul className="space-y-3">
            {others.map(({ playerId, name, record }) => (
              <li key={playerId}>
                {isGameMaster ? (
                  <Select
                    label={`Force for ${name}`}
                    data-testid={`mission-force-${playerId}`}
                    value={record ? (record.forceId ?? COMMAND_HQ) : ''}
                    placeholder={record ? undefined : 'Not Picked Yet'}
                    options={[
                      { value: COMMAND_HQ, label: 'Command HQ' },
                      ...optionsFor(playerId),
                    ]}
                    onChange={({ target: { value } }) => {
                      if (value === '') return;
                      onChoose(
                        playerId,
                        value === COMMAND_HQ
                          ? { choice: 'command-hq' }
                          : { choice: 'deploy', forceId: value },
                      );
                    }}
                  />
                ) : (
                  <p className="text-text-theme-primary text-sm">
                    {name}: {pickText(record, forces)}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </CampaignPanel>
      )}
    </div>
  );
}

function pickText(
  record: ICoopParticipationRecord | undefined,
  forces: readonly IForce[],
): string {
  if (!record) return 'Not Picked Yet';
  if (record.choice === 'command-hq') return 'Command HQ';
  return (
    forces.find((force) => force.id === record.forceId)?.name ?? 'Deploying'
  );
}
