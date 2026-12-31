/**
 * The future battle rules of a campaign, shared by the solo desk and the co-op
 * lobby. An older campaign waiting for a choice shows the proposed MekStation
 * v1 rules with the historical explanation; only a holder of an edit head can
 * confirm them unchanged or edit them, and a moved head requires a new review.
 * It stays mounted across the save, so the confirmation survives the refresh.
 * A refresh that re-reads the same head keeps a held command, so a retry after
 * a lost reply sends the same command id.
 */
import { useState, type ReactElement, type ReactNode } from 'react';

import type { SetHouseRules, SoloHead } from '@/types/campaign/SoloCampaign';
import type { IHouseRuleReview } from '@/utils/gameplay/houseRules';

import { AppIcon, Button } from '@/components/ui';
import { sameCampaignHead } from '@/lib/campaign/authority/campaignHeadEquality';

import { BattleRulesDraftFlow } from './BattleRulesDraftFlow';
import { BattleRulesSummary } from './BattleRulesSummary';
import { ConfirmStrip } from './ConfirmStrip';
import { draftOf } from './ruleDisplay';
import {
  isPendingMigration,
  PendingRulesExplanation,
  PinnedRulesNotice,
  type RuleMigration,
} from './RulesMigrationNotice';

export const STALE_RULES_NOTICE =
  'The rules changed while you were reviewing. Review the changes again.';
const CONFIRMED = 'Battle rules confirmed for future battles.';

interface IHeldHead {
  readonly head: SoloHead | null;
  readonly migration?: RuleMigration;
}

/**
 * Held reviews compare heads by identity. A re-read of the same head keeps
 * the identity they hold; a moved head, a changed migration or a lapse of
 * edit authority gets one no review has seen.
 */
function useHeldHead(
  head: SoloHead | null,
  migration: RuleMigration | undefined,
): SoloHead | null {
  const [held, setHeld] = useState<IHeldHead>({ head, migration });
  const kept =
    held.migration === migration &&
    (held.head && head
      ? sameCampaignHead(held.head, head)
      : held.head === head);
  if (kept) return held.head;
  const next = { head: head && { ...head }, migration };
  setHeld(next);
  return next.head;
}

export interface ICampaignRulesChoiceProps {
  /** The saved rules, or the proposed rules while a choice is pending. */
  readonly rules: Pick<IHouseRuleReview, 'selection' | 'recorded'>;
  readonly migration?: RuleMigration;
  /** Null for anyone who may only read the rules. */
  readonly head: SoloHead | null;
  readonly busy: boolean;
  readonly onSave: (command: SetHouseRules) => Promise<boolean>;
  /** Says which battles a change reaches. */
  readonly scopeNote: ReactNode;
  /** Shown to a reader while a choice is pending. */
  readonly waitingNotice?: string;
  /** Shown once the rules are saved. */
  readonly reviewStatus?: ReactNode;
  /**
   * For saved rules while no draft is open: beside the edit button, or alone for
   * a reader. On a campaign page it waits until every rule is in view, and the
   * toggle names the review until then.
   */
  readonly savedAction?: ReactNode;
  /** Saved rules only; a pending choice always reports a moved head. */
  readonly staleNotice?: string;
  /**
   * The rules' title, value and toggle in one row, for a campaign page. The
   * scope note then waits for whoever edits or, without that right, reads on.
   */
  readonly pageRow?: boolean;
  /** Told when a draft opens and when it is saved, cancelled or gone. */
  readonly onDraftChange?: (drafting: boolean) => void;
}

export function CampaignRulesChoice({
  rules,
  migration,
  head: currentHead,
  busy,
  onSave,
  scopeNote,
  waitingNotice,
  reviewStatus,
  savedAction,
  staleNotice,
  pageRow,
  onDraftChange,
}: ICampaignRulesChoiceProps): ReactElement {
  const head = useHeldHead(currentHead, migration);
  const [confirming, setConfirming] = useState<SetHouseRules>();
  const [notice, setNotice] = useState('');
  const pending = isPendingMigration(migration);
  const action = !pending && savedAction;
  const confirm =
    head && confirming?.expected === head ? confirming : undefined;

  async function confirmProposed(command: SetHouseRules) {
    setNotice('');
    if (await onSave(command)) {
      setConfirming(undefined);
      setNotice(CONFIRMED);
    }
  }

  return (
    <>
      {isPendingMigration(migration) ? (
        <PendingRulesExplanation status={migration} />
      ) : (
        migration === 'equivalent' && <PinnedRulesNotice />
      )}
      <BattleRulesSummary
        rules={rules.recorded}
        expandedNote={pageRow && !head ? scopeNote : undefined}
        renderPageToggle={
          pageRow
            ? ({ label, icon, ...props }) => {
                const due = action && !props['aria-expanded'];
                return (
                  <Button
                    type="button"
                    variant={due ? 'secondary' : 'ghost'}
                    className={due ? undefined : '-mx-3'}
                    rightIcon={<AppIcon name={icon} size="inline" />}
                    {...props}
                  >
                    {due ? 'Review Rules' : label}
                  </Button>
                );
              }
            : undefined
        }
        title={
          pending
            ? 'Proposed Rules for Future Battles'
            : 'Saved Rules for Future Battles'
        }
      >
        {(allShown) => {
          const offered = action && (!pageRow || allShown) ? action : undefined;
          return (
            <>
              {!pageRow && scopeNote}
              {pending
                ? !head &&
                  waitingNotice && (
                    <p className="text-text-theme-secondary text-sm">
                      {waitingNotice}
                    </p>
                  )
                : reviewStatus}
              {!head && offered}
              {head && confirm ? (
                <ConfirmStrip
                  title="Use these rules for future battles?"
                  confirmLabel="Confirm Battle Rules"
                  cancelLabel="Keep Reviewing"
                  disabled={busy}
                  onConfirm={() => void confirmProposed(confirm)}
                  onCancel={() => setConfirming(undefined)}
                >
                  Future battles in this campaign will use the proposed rules
                  shown above. Battles already played keep their original rules.
                </ConfirmStrip>
              ) : (
                head && (
                  <BattleRulesDraftFlow
                    saved={rules}
                    head={head}
                    busy={busy}
                    onSave={onSave}
                    allowUnchanged={pending}
                    editLabel={
                      pending ? 'Edit Proposed Rules' : 'Edit Battle Rules'
                    }
                    changesTitle={
                      pending
                        ? 'Changes from the proposed rules'
                        : 'Changes from the saved rules'
                    }
                    saveLabel={
                      pending ? 'Confirm Battle Rules' : 'Save Battle Rules'
                    }
                    savedMessage={
                      pending
                        ? CONFIRMED
                        : 'Battle rules saved for future battles.'
                    }
                    staleNotice={pending ? STALE_RULES_NOTICE : staleNotice}
                    draftNote={pageRow ? scopeNote : undefined}
                    onDraftChange={onDraftChange}
                    idleActions={
                      pending ? (
                        <Button
                          variant="primary"
                          disabled={busy}
                          onClick={() => {
                            setNotice('');
                            setConfirming({
                              kind: 'SetHouseRules',
                              expected: head,
                              commandId: crypto.randomUUID(),
                              selection: draftOf(rules.selection),
                            });
                          }}
                        >
                          Confirm Proposed Rules
                        </Button>
                      ) : (
                        offered
                      )
                    }
                  />
                )
              )}
              {pending && confirming && !confirm && (
                <p role="status" className="text-text-theme-secondary text-sm">
                  {STALE_RULES_NOTICE}
                </p>
              )}
              {notice && (
                <p role="status" className="text-text-theme-secondary text-sm">
                  {notice}
                </p>
              )}
            </>
          );
        }}
      </BattleRulesSummary>
    </>
  );
}
