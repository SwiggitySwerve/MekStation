/**
 * Daily Battle Audit Feed
 *
 * Per `wire-encounter-to-campaign-round-trip` Wave 5 §7.3 / §7.4: the
 * campaign dashboard's audit feed for daily battle-effects rollups. Each
 * entry summarises one day's worth of post-battle / salvage / repair
 * processing and links to the per-match review page so the player can
 * re-inspect details.
 *
 * The component is purely presentational — the dashboard wires the
 * campaign store's `dailyBattleAudit` ledger to it.
 */

import Link from 'next/link';

import type { IDailyBattleAuditEntry } from '@/types/campaign/IDailyBattleAuditEntry';

import { LogHeading } from '@/components/ui/Log';
import {
  KindLogRow,
  KindSign,
  LOG_KINDS,
  LogMoney,
  type LogKind,
} from '@/components/ui/LogKind';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { formatCBills } from '@/types/campaign/Money';

/** What a day added up to. Only what happened is shown. */
const TOTALS: readonly (readonly [
  LogKind,
  string,
  (entry: IDailyBattleAuditEntry) => number,
])[] = [
  ['experience', 'XP awarded:', (entry) => entry.totalXpAwarded],
  ['wounded', 'Wounded:', (entry) => entry.pilotsWounded],
  ['killed', 'KIA:', (entry) => entry.pilotsKia],
  ['missing', 'MIA:', (entry) => entry.pilotsMia],
  ['salvage', 'Salvage value:', (entry) => entry.salvageValueSecured],
  ['repair', 'Repairs:', (entry) => entry.repairTicketsCreated],
];

/** A match summary opens with its result, as `buildMatchRef` writes it. */
const RESULT_KINDS = ['victory', 'defeat', 'draw'] as const;

/** How a battle ended, in the words of `buildMatchRef`; the rest stays text. */
const END_KINDS: Readonly<Record<string, LogKind>> = {
  destruction: 'destroyed',
  'objective met': 'objective',
  withdrawal: 'withdrawal',
  concede: 'concede',
  'turn limit': 'timeUp',
  aborted: 'aborted',
  ended: 'gameOver',
};

/** "destruction (2 pilots)" with icons for its words. */
function MatchEnd({ text }: { readonly text: string }): React.ReactElement {
  const [, ended, count, pilots] =
    /^(.+) \((\d+) (pilots?)\)$/.exec(text) ?? [];
  if (!Object.hasOwn(END_KINDS, ended)) return <>{text}</>;
  return (
    <>
      <KindSign kind={END_KINDS[ended]} word={ended} /> {count}{' '}
      <KindSign kind="person" word={pilots} />
    </>
  );
}

/** How many of the newest entries the card shows. */
const MAX_ENTRIES = 5;

export interface DailyBattleAuditFeedProps {
  /** Newest-first list of audit entries from the campaign ledger. */
  readonly entries: readonly IDailyBattleAuditEntry[];
  /** The campaign's contracts, for the names of the closed ones. */
  readonly contracts?: ReadonlyMap<string, { readonly name: string }>;
}

/**
 * Render the audit feed. Returns null when the ledger is empty so the
 * dashboard layout doesn't show an empty card.
 */
export function DailyBattleAuditFeed({
  entries,
  contracts,
}: DailyBattleAuditFeedProps): React.ReactElement | null {
  if (entries.length === 0) return null;

  // Newest-first slice for surface area control. The ledger itself is
  // append-only chronological so we reverse + cap.
  const visible = [...entries].reverse().slice(0, MAX_ENTRIES);

  return (
    <div
      className="border-border-theme-subtle bg-surface-raised mb-6 rounded-lg border p-4"
      data-testid="daily-battle-audit-feed"
    >
      <h3 className="text-text-theme-primary mb-3 text-base font-semibold">
        Battle Audit Feed
      </h3>
      {visible.map((entry) => (
        <div
          key={entry.date + ':' + entry.matches.map((m) => m.matchId).join(',')}
          data-testid={`audit-entry-${entry.date}`}
        >
          <LogHeading className="flex flex-wrap gap-x-3">
            <span>
              <KindSign kind="date" /> {formatCampaignDate(entry.date)}
            </span>
            {TOTALS.map(([kind, word, total]) => {
              const value = total(entry);
              return value === 0 ? null : (
                <span key={word}>
                  <KindSign kind={kind} word={word} />{' '}
                  {kind === 'salvage' ? (
                    <LogMoney text={formatCBills(value)} />
                  ) : (
                    value.toLocaleString()
                  )}
                </span>
              );
            })}
          </LogHeading>
          {entry.matches.map((match) => {
            const kind = RESULT_KINDS.find((result) =>
              match.summary.startsWith(LOG_KINDS[result].word + ' — '),
            );
            return (
              <KindLogRow
                key={match.matchId}
                kind={kind ?? 'battle'}
                text={
                  <Link
                    prefetch={false}
                    href={`/gameplay/games/${match.matchId}/review`}
                    className="text-accent hover:underline"
                    data-testid={`audit-match-link-${match.matchId}`}
                  >
                    {kind ? (
                      <MatchEnd
                        text={match.summary.slice(
                          LOG_KINDS[kind].word.length + 3,
                        )}
                      />
                    ) : (
                      match.summary
                    )}
                  </Link>
                }
                title={match.summary}
              />
            );
          })}
          {entry.contractsClosed.length > 0 && (
            <KindLogRow
              kind="contract"
              word="Contracts closed:"
              text={entry.contractsClosed
                .map((id) => contracts?.get(id)?.name ?? id.slice(0, 8))
                .join(', ')}
              data-testid={`audit-entry-${entry.date}-contracts-closed`}
            />
          )}
        </div>
      ))}
      {entries.length > MAX_ENTRIES && (
        <p className="text-text-theme-secondary mt-3 text-xs">
          Showing {visible.length} of {entries.length} entries.
        </p>
      )}
    </div>
  );
}
