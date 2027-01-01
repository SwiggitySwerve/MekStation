import Link from 'next/link';
import { useState } from 'react';

import type { CoopBattle } from '@/lib/campaign/coop/coopBattles';

import { Button, buttonClasses, Notice } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { requestCoopSettlement } from '@/lib/campaign/coop/requestCoopSettlement';
import { buildEncounterDetailHref } from '@/lib/encounters/encounterRouteIdentity';
import { recordCoopBattle } from '@/stores/campaign/coopMissionOutcomes';

import { SettleCoopBattleButton } from './SettleCoopBattleButton';

/** What every member reads about settling a battle that is still open. */
function settlementText(battle: CoopBattle): string | undefined {
  const { settlement } = battle;
  if (settlement?.state === 'failed')
    return `${settlement.message} The host can settle it again, or you play it.`;
  return settlement?.state === 'interrupted'
    ? 'The server stopped while it was settling this battle. The host can settle it again, or you play on from here.'
    : undefined;
}

/**
 * A mission's launched battle that the campaign does not count yet: the way
 * back into it, or why its result is missing. Only the host can put a result
 * on the campaign that the server could not.
 */
export function CoopBattleNotice({
  campaignId,
  sessionId,
  battle,
  isHost,
  name,
  onRecorded,
}: {
  readonly campaignId: string;
  readonly sessionId: string | undefined;
  readonly battle: CoopBattle;
  readonly isHost: boolean;
  /** Given where the page alone does not tell which battle this is. */
  readonly name?: string;
  /** Reads the list again: a result was recorded, or a settlement started. */
  readonly onRecorded: () => Promise<void>;
}): React.ReactElement {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { encounterId, missionId, scenarioId, state, settlement } = battle;

  const titled = (title: string): string =>
    name ? `${name}: ${title}` : title;

  if (state === 'no-result')
    return (
      <Notice
        tone="warning"
        className="mb-3"
        title={titled('Battle Without a Result')}
        data-testid={`coop-battle-${missionId}`}
      >
        The last battle was closed before it ended, so nothing was recorded. The
        host can launch the mission again.
      </Notice>
    );

  if (settlement?.state === 'running')
    return (
      <Notice
        tone="info"
        className="mb-3"
        title={titled('The Computer Is Fighting This Battle')}
        data-testid={`coop-battle-${missionId}`}
      >
        {settlement.step === 'fighting'
          ? `Turn ${settlement.turn} of at most ${settlement.turnLimit}. You can leave this page; the result goes on the campaign by itself.`
          : 'The battle is over. The server is saving its result.'}
      </Notice>
    );

  if (state === 'fighting') {
    // The launch page finds a started battle whose encounter is not linked.
    const href = encounterId
      ? buildEncounterDetailHref(encounterId, { campaignId, missionId })
      : `/gameplay/campaigns/${encodeURIComponent(campaignId)}/missions/${encodeURIComponent(missionId)}/launch${scenarioId ? `?battle=${encodeURIComponent(scenarioId)}` : ''}`;
    return (
      <Notice
        tone={settlement?.state === 'failed' ? 'warning' : 'info'}
        className="mb-3"
        title={titled('Battle in Progress')}
        data-testid={`coop-battle-${missionId}`}
        action={
          encounterId || isHost ? (
            <span className="flex flex-col gap-2 sm:flex-row">
              <Link
                prefetch={false}
                className={`${buttonClasses('primary')} max-sm:w-full`}
                href={href}
                data-testid={`coop-battle-open-${missionId}`}
              >
                <AppIcon name="swords" size="inline" />
                {encounterId ? 'Open Battle' : 'Resume Launch'}
              </Link>
              {isHost && encounterId && sessionId && settlement && (
                <SettleCoopBattleButton
                  onSettle={async () => {
                    await requestCoopSettlement(sessionId, battle.matchId);
                    await onRecorded();
                  }}
                />
              )}
            </span>
          ) : undefined
        }
      >
        {encounterId
          ? settlementText(battle)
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
      const result = await recordCoopBattle(campaignId, battle);
      if (result === 'withdrawn')
        setError('The game master withdrew this result, so it does not count.');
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
      title={titled('Battle Result Pending')}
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
