import Link from 'next/link';
import React from 'react';

import type { ICoopParticipationRecord } from '@/lib/campaign/coop/coopRuntimeSession';
import type { IForce } from '@/types/campaign/Force';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CoopParticipationPicker } from '@/components/campaign/coop';
import { Select } from '@/components/ui';

import type { MissionForcePick } from './useMissionForces';

import { countedNames } from './countedNames';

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
  /** The host's effective pick before launch, including a force kept at HQ. */
  readonly hostChoice?: MissionForcePick['choice'];
  readonly hidden: string;
  readonly customObjective: boolean;
  /** The name of a unit that damage or the battle's air keeps home, and why. */
  readonly whyStaysHome: (
    unitId: string,
  ) => { readonly name: string; readonly why: string } | undefined;
  /** Another way to let them go than moving them between forces. */
  readonly otherWay?: React.ReactNode;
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
  hostChoice,
  hidden,
  customObjective,
  whyStaysHome,
  otherWay,
  onChoose,
}: IMissionForcesPanelProps): React.ReactElement {
  const holders = new Map<string, { playerId: string; name: string }>();
  if (localPick.forceId)
    holders.set(localPick.forceId, { playerId: localPlayerId, name: 'You' });
  for (const { playerId, name, record } of others)
    if (record?.forceId) holders.set(record.forceId, { playerId, name });

  const held = new Map<string, readonly { name: string; why: string }[]>();
  for (const force of forces) {
    const home = force.unitIds.flatMap((id) => {
      const why = whyStaysHome(id);
      return why ?? [];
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
      {Array.from(
        Map.groupBy(Array.from(held.values()).flat(), ({ why }) => why),
        ([why, units]) => (
          <p key={why}>
            {countedNames(units.map(({ name }) => name)).join(', ')}: {why}
          </p>
        ),
      )}
      <p>{forcesLink}</p>
      {otherWay && <p>{otherWay}</p>}
    </div>
  );
  const canDeploy =
    free !== undefined ||
    (localPick.choice === 'deploy' && !held.has(localPick.forceId ?? ''));
  // With no force to take, the reason stands where Deploy says it is off.
  const reasonAtDeploy = !canDeploy && held.size > 0;

  return (
    <div className="space-y-3" data-testid="mission-forces">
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
                  <>
                    <p className="text-text-theme-primary text-sm [overflow-wrap:anywhere]">
                      {name}: {pickText(record, forces, hostChoice)}
                    </p>
                    {record?.role === 'host' && hostChoice && (
                      <GuestBattleRoles
                        choice={hostChoice}
                        customObjective={customObjective}
                      />
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        </CampaignPanel>
      )}
    </div>
  );
}

/** The host's visibility setting stays in their tab until the battle starts. */
function GuestBattleRoles({
  choice,
  customObjective,
}: {
  readonly choice: MissionForcePick['choice'];
  readonly customObjective: boolean;
}): React.ReactElement {
  return (
    <div className="text-text-theme-secondary mt-1 space-y-1 text-sm">
      <p>
        The host chooses visibility before launch. Only the host sees that
        choice here.
      </p>
      {choice === 'command-hq' ? (
        <p>The host is the game master, sees both sides and can rewind.</p>
      ) : (
        <p>The host cannot rewind while deployed, even in open play.</p>
      )}
      <p>
        <strong>With hidden information,</strong>{' '}
        {choice === 'command-hq'
          ? 'the rules and the host can reveal units.'
          : customObjective
            ? 'the host must stay in Command HQ, where they can reveal units and rewind.'
            : 'the app referees. Only the rules reveal units.'}
      </p>
      <p>
        {customObjective
          ? 'The host decides the result of the custom objective.'
          : 'The rules decide the result.'}
      </p>
    </div>
  );
}

function pickText(
  record: ICoopParticipationRecord | undefined,
  forces: readonly IForce[],
  hostChoice?: MissionForcePick['choice'],
): string {
  if (!record) return 'Not Picked Yet';
  if (
    record.choice === 'command-hq' ||
    (record.role === 'host' && hostChoice === 'command-hq')
  )
    return 'Command HQ';
  const force = forces.find((entry) => entry.id === record.forceId);
  if (!force) return 'Deploying';
  return record.role === 'host' && hostChoice === 'deploy'
    ? `Deploying with ${force.name}`
    : force.name;
}
