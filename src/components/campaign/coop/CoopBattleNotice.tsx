import Link from 'next/link';
import { useState } from 'react';

import type { CoopBattle } from '@/lib/campaign/coop/coopBattles';

import { Button, buttonClasses, Notice } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { buildEncounterDetailHref } from '@/lib/encounters/encounterRouteIdentity';
import { recordCoopMissionOutcome } from '@/stores/campaign/coopMissionOutcomes';

/**
 * A mission's launched battle that the campaign does not count yet: the way
 * back into it, or why its result is missing. Only the host can put a result
 * on the campaign that the server could not.
 */
export function CoopBattleNotice({
  campaignId,
  battle,
  isHost,
  onRecorded,
}: {
  readonly campaignId: string;
  readonly battle: CoopBattle;
  readonly isHost: boolean;
  readonly onRecorded: () => Promise<void>;
}): React.ReactElement {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { encounterId, missionId, scenarioId, state } = battle;

  if (state === 'no-result')
    return (
      <Notice
        tone="warning"
        className="mb-3"
        title="Battle Without a Result"
        data-testid={`coop-battle-${missionId}`}
      >
        The last battle was closed before it ended, so nothing was recorded. The
        host can launch the mission again.
      </Notice>
    );

  if (state === 'fighting') {
    // The launch page finds a started battle whose encounter is not linked.
    const href = encounterId
      ? buildEncounterDetailHref(encounterId, { campaignId, missionId })
      : `/gameplay/campaigns/${encodeURIComponent(campaignId)}/missions/${encodeURIComponent(missionId)}/launch${scenarioId ? `?battle=${encodeURIComponent(scenarioId)}` : ''}`;
    return (
      <Notice
        tone="info"
        className="mb-3"
        title="Battle in Progress"
        data-testid={`coop-battle-${missionId}`}
        action={
          encounterId || isHost ? (
            <Link
              prefetch={false}
              className={`${buttonClasses('primary')} max-sm:w-full`}
              href={href}
              data-testid={`coop-battle-open-${missionId}`}
            >
              <AppIcon name="swords" size="inline" />
              {encounterId ? 'Open Battle' : 'Resume Launch'}
            </Link>
          ) : undefined
        }
      >
        {encounterId
          ? undefined
          : isHost
            ? 'The battle has started, but its launch was cut short.'
            : 'The battle has started. It opens here once the host resumes the launch.'}
      </Notice>
    );
  }

  const record = async (): Promise<void> => {
    setRecording(true);
    setError(null);
    try {
      await recordCoopMissionOutcome(campaignId, missionId);
      await onRecorded();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setRecording(false);
    }
  };

  return (
    <Notice
      tone={error ? 'error' : 'warning'}
      className="mb-3"
      title="Battle Result Pending"
      data-testid={`coop-battle-${missionId}`}
      action={
        isHost ? (
          <Button
            onClick={() => void record()}
            isLoading={recording}
            disabled={recording}
            data-testid={`coop-battle-record-${missionId}`}
          >
            Record Result
          </Button>
        ) : undefined
      }
    >
      {error ??
        (isHost
          ? 'The battle is over, but its result is not on the campaign yet.'
          : 'The battle is over. The host still has to put its result on the campaign.')}
    </Notice>
  );
}
