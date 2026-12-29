import Link from 'next/link';
import { useId, useState, type ReactElement } from 'react';

import type { IReplayBattleRules } from '@/components/audit/replay/replayBattleRules';

import { BattleRulesSummary } from '@/components/gameplay/campaignRules/BattleRulesSummary';
import {
  BattleAction,
  BattleRow,
  BattleSection,
} from '@/components/gameplay/compactBattle/BattleWindow';
import { AppIcon } from '@/components/ui/AppIcon';
import { encounterHome } from '@/lib/encounters/encounterRouteIdentity';
import { getModeNotice } from '@/lib/multiplayer/modeAvailability';

export interface ICoopMissionContext {
  readonly encounterName?: string;
  readonly description?: string;
  readonly onCopy?: () => Promise<boolean>;
}

export function campaignHref(campaignId: string): string {
  return `/gameplay/campaigns/${encodeURIComponent(campaignId)}`;
}

/** The match owns this slot in Details, during a pause and before the map loads. */
export function CoopMissionDetails({
  campaignId,
  watching,
  rules,
  encounterName,
  description,
  onCopy,
}: ICoopMissionContext & {
  readonly campaignId: string | null;
  readonly watching: boolean;
  readonly rules?: IReplayBattleRules;
}): ReactElement {
  const warningId = useId();
  const notice = getModeNotice('coop');
  const home = encounterHome(campaignId);
  const [copy, setCopy] = useState<'ready' | 'busy' | 'failed'>('ready');
  return (
    <BattleSection data-testid="coop-mission-details">
      <BattleRow>
        <Link
          href={home.backLink}
          aria-label={home.backLabel}
          title={home.backLabel}
          className="grid size-11 shrink-0 place-items-center"
        >
          <AppIcon name="arrow-left" size="control" />
        </Link>
        <span className="min-w-0 flex-1 wrap-anywhere">
          {encounterName ?? 'Co-op Mission'}
        </span>
        {onCopy && (
          <BattleAction
            icon="copy"
            label="Copy Encounter"
            disabled={copy === 'busy'}
            onClick={async () => {
              setCopy('busy');
              try {
                setCopy((await onCopy()) ? 'ready' : 'failed');
              } catch {
                setCopy('failed');
              }
            }}
          />
        )}
      </BattleRow>
      {copy === 'failed' && (
        <BattleRow role="alert">Failed to copy encounter</BattleRow>
      )}
      {watching && (
        <BattleRow>You are watching this battle as game master.</BattleRow>
      )}
      {(campaignId || notice) && (
        <BattleRow>
          {campaignId && (
            <Link
              href={campaignHref(campaignId)}
              aria-label="Open campaign"
              title="Open campaign"
              className="grid size-11 shrink-0 place-items-center self-start"
            >
              <AppIcon name="campaign" size="control" />
            </Link>
          )}
          {notice && (
            <details className="group min-w-0 flex-1">
              <summary
                aria-describedby={warningId}
                className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm"
              >
                Co-op <span>{notice.label}</span>
                <AppIcon
                  name="chevron-down"
                  size="inline"
                  className="group-open:rotate-180"
                />
              </summary>
              <p id={warningId} className="text-sm">
                {notice.sentence}
              </p>
            </details>
          )}
        </BattleRow>
      )}
      {description && <BattleRow>{description}</BattleRow>}
      {rules && rules.kind !== 'unreadable' && (
        <BattleRulesSummary
          title="Rules Used in This Battle"
          chosen={rules.kind === 'recorded' ? rules.chosen : undefined}
          rules={rules.kind === 'recorded' ? rules.rules : undefined}
        />
      )}
    </BattleSection>
  );
}
