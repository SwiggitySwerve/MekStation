import type React from 'react';

import { useCallback, useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';

import type { DayReport } from '@/lib/campaign/dayReportTypes';
import type { CampaignLaunchHeadRead } from '@/lib/campaign/encounter/readCampaignLaunchHead';
import type { CampaignActions } from '@/stores/campaign/useCampaignStore.types';
import type { IDailyBattleAuditEntry } from '@/types/campaign/IDailyBattleAuditEntry';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { useDayWarningGate } from '@/components/campaign/useDayWarningGate';
import { readCampaignLaunchHead } from '@/lib/campaign/encounter/readCampaignLaunchHead';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

interface UseCampaignDayReportsOptions {
  dayReportNotificationsEnabled: boolean | undefined;
  onAdvanceDay: CampaignActions['advanceDay'];
  onAdvanceDays: CampaignActions['advanceDays'];
}

interface UseCampaignDayReportsResult {
  dayReports: DayReport[];
  setDayReports: (reports: DayReport[]) => void;
  handleAdvanceDay: () => void;
  handleAdvanceWeek: () => void;
  handleAdvanceMonth: () => void;
  /** The dialog the three handlers ask with; the page renders it. */
  dayWarningDialog: React.ReactElement;
}

export function useClientReady(): boolean {
  const [isClient, setIsClient] = useState(false);

  useEffect(() => {
    setIsClient(true);
  }, []);

  return isClient;
}

export function useCampaignDayReports({
  dayReportNotificationsEnabled,
  onAdvanceDay,
  onAdvanceDays,
}: UseCampaignDayReportsOptions): UseCampaignDayReportsResult {
  const [dayReports, setDayReports] = useState<DayReport[]>([]);

  const showReports = useCallback(
    (reports: DayReport[] | null) => {
      if (reports && dayReportNotificationsEnabled) {
        setDayReports(reports);
      }
    },
    [dayReportNotificationsEnabled],
  );

  const { guard, dialog } = useDayWarningGate();

  const advanceOne = async (withoutPilots: boolean): Promise<boolean> => {
    const report = await onAdvanceDay(withoutPilots);
    showReports(report && [report]);
    return report !== null;
  };
  const advanceMany =
    (days: number) =>
    async (withoutPilots: boolean): Promise<boolean> => {
      const reports = await onAdvanceDays(days, withoutPilots);
      showReports(reports);
      return reports !== null;
    };

  return {
    dayReports,
    setDayReports,
    handleAdvanceDay: () => guard(1, advanceOne),
    handleAdvanceWeek: () => guard(7, advanceMany(7)),
    handleAdvanceMonth: () => guard(30, advanceMany(30)),
    dayWarningDialog: dialog,
  };
}

/**
 * Per `wire-encounter-to-campaign-round-trip` Wave 5: live snapshot of
 * `useCampaignStore.pendingBattleOutcomes` for the dashboard banner.
 *
 * Zustand stores already trigger React re-renders on `subscribe`. We
 * mirror the pending queue into local React state so the banner
 * re-renders when the engine bus → campaign store path enqueues a new
 * outcome, even if no other prop on the dashboard changed.
 */
export function usePendingOutcomes(): readonly ICombatOutcome[] {
  const store = useCampaignStore();
  const [outcomes, setOutcomes] = useState<readonly ICombatOutcome[]>(() =>
    store.getState().getPendingOutcomes(),
  );

  useEffect(() => {
    // Every state change lands here; keep the list unless a matchId changed.
    return store.subscribe((next) => {
      setOutcomes((prev) => {
        const a = prev;
        const b = next.pendingBattleOutcomes;
        if (a.length === b.length) {
          let same = true;
          for (let i = 0; i < a.length; i++) {
            if (a[i].matchId !== b[i].matchId) {
              same = false;
              break;
            }
          }
          if (same) return prev;
        }
        return [...b];
      });
    });
  }, [store]);

  return outcomes;
}

/**
 * Per `wire-encounter-to-campaign-round-trip` Wave 5 §7.3: live snapshot
 * of the campaign's `dailyBattleAudit` ledger for the dashboard audit
 * feed. Mirrors the same subscribe + cheap-equality pattern as
 * `usePendingOutcomes` so the audit feed re-renders only when the
 * ledger length changes.
 */
export function useDailyBattleAudit(): readonly IDailyBattleAuditEntry[] {
  const store = useCampaignStore();
  const readLedger = useCallback((): readonly IDailyBattleAuditEntry[] => {
    const campaign = store.getState().campaign as
      | (ReturnType<typeof store.getState>['campaign'] & {
          dailyBattleAudit?: readonly IDailyBattleAuditEntry[];
        })
      | null;
    return campaign?.dailyBattleAudit ?? [];
  }, [store]);

  const [entries, setEntries] = useState<readonly IDailyBattleAuditEntry[]>(
    () => readLedger(),
  );

  useEffect(() => {
    return store.subscribe(() => {
      const next = readLedger();
      setEntries((prev) => {
        if (prev === next) return prev;
        if (prev.length === next.length) {
          // Cheap equality: same length AND same last-entry date avoids a
          // re-render when an unrelated campaign field churns.
          const lastA = prev[prev.length - 1]?.date;
          const lastB = next[next.length - 1]?.date;
          if (lastA === lastB) return prev;
        }
        return next;
      });
    });
  }, [store, readLedger]);

  return entries;
}

/**
 * Per `wire-encounter-to-campaign-round-trip` Wave 5 §11.2: live
 * snapshot of the campaign store's `outcomeApplyErrors` map. Drives the
 * banner's "N outcome(s) failed to apply" sub-line.
 */
export function useOutcomeApplyErrors(): Readonly<Record<string, string>> {
  const store = useCampaignStore();
  return useStore(
    store,
    useShallow((state) => state.outcomeApplyErrors),
  );
}

/**
 * The authoritative head this campaign may launch from.
 *
 * Read once for each server record the page takes, by a load or by a save of
 * its own, and held until the next. Deliberately not re-read at launch time: a
 * head read a moment before it is sent always matches, so the comparison it
 * feeds would prove nothing. The window between that record and launch is
 * exactly where another client can advance the campaign, and catching that is
 * the point.
 */
export function useCampaignLaunchHead(
  campaignId: string | undefined,
): CampaignLaunchHeadRead | null {
  const [launchHead, setLaunchHead] = useState<CampaignLaunchHeadRead | null>(
    null,
  );
  // A new object with every load and save, even at the same version.
  const record = useCampaignPersistenceStore((state) => state.metadata);
  useEffect(() => {
    if (!campaignId) return () => undefined;
    let cancelled = false;
    void readCampaignLaunchHead(campaignId).then((head) => {
      if (!cancelled) setLaunchHead(head);
    });
    return () => {
      cancelled = true;
    };
  }, [campaignId, record]);
  return launchHead;
}
