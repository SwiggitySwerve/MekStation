import Link from 'next/link';
import { useId, useRef, useState, type ReactElement } from 'react';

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

import { COOP_MISSION_PLACEHOLDER } from '../coopMissionDescription';
import styles from './CoopMissionDetails.module.css';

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
  const warning = useRef<HTMLParagraphElement>(null);
  const notice = getModeNotice('coop');
  const home = encounterHome(campaignId);
  const name = encounterName ?? 'Co-op Mission';
  const [copy, setCopy] = useState<'ready' | 'busy' | 'failed'>('ready');
  return (
    <BattleSection
      data-testid="coop-mission-details"
      className={styles.mission}
    >
      {watching && (
        <BattleRow role="group" aria-label="Mission access">
          <span>Game Master</span>
          <span className="text-text-theme-secondary">Watching</span>
        </BattleRow>
      )}
      <BattleRow>
        <h3 className={styles.name} title={name}>
          {name}
        </h3>
        <Link
          href={home.backLink}
          aria-label={home.backLabel}
          title={home.backLabel}
          className={styles.icon}
        >
          <AppIcon name="sign-out" size="control" />
        </Link>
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
        <BattleRow role="alert" className={styles.briefing}>
          Failed to copy encounter
        </BattleRow>
      )}
      {(campaignId || notice) && (
        <BattleRow>
          {notice && (
            <details
              className="group min-w-0 flex-1"
              onToggle={(event) => {
                const target = event.currentTarget.open
                  ? warning.current
                  : event.currentTarget
                      .querySelector('summary:focus-visible')
                      ?.closest('[data-battle-row]');
                const body = target?.closest('[data-battle-scroll]');
                if (!target || !body) return;
                const view = body.getBoundingClientRect();
                const box = target.getBoundingClientRect();
                if (box.bottom > view.bottom)
                  body.scrollTop += box.bottom - view.bottom;
                else if (box.top < view.top)
                  body.scrollTop += box.top - view.top;
              }}
            >
              <summary aria-describedby={warningId} className={styles.preview}>
                <span className="flex-1 font-semibold">Co-op</span>
                <span className="text-text-theme-secondary text-xs">
                  {notice.label}
                </span>
                <span className={styles.icon}>
                  <AppIcon
                    name="chevron-down"
                    className="group-open:rotate-180"
                  />
                </span>
              </summary>
              <p ref={warning} id={warningId} className={styles.warning}>
                {notice.sentence}
              </p>
            </details>
          )}
          {campaignId ? (
            <Link
              href={campaignHref(campaignId)}
              aria-label="Open campaign"
              title="Open campaign"
              className={styles.icon}
            >
              <AppIcon name="players" size="control" />
            </Link>
          ) : (
            <div className={styles.icon}>
              <AppIcon name="players" />
            </div>
          )}
        </BattleRow>
      )}
      {description && description !== COOP_MISSION_PLACEHOLDER && (
        <BattleRow className={styles.briefing}>{description}</BattleRow>
      )}
      {rules && rules.kind !== 'unreadable' && (
        <BattleRulesSummary
          title="Rules Used in This Battle"
          compactTitle="Rules"
          compactDetail="changes"
          chosen={rules.kind === 'recorded' ? rules.chosen : undefined}
          rules={rules.kind === 'recorded' ? rules.rules : undefined}
        />
      )}
    </BattleSection>
  );
}
