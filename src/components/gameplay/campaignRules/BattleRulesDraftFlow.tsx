/**
 * Edit, review and save flow for a campaign's future battle rules. The draft
 * stays private until the owner confirms the exact comparison; a fresh head
 * invalidates that comparison but preserves the draft.
 *
 * @spec openspec/specs/campaign-presets/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */
import { useState, type ReactElement, type ReactNode } from 'react';

import type { SetHouseRules, SoloHead } from '@/types/campaign/SoloCampaign';
import type { HouseRulesDraft } from '@/types/gameplay/HouseRules';
import type { IHouseRuleReview } from '@/utils/gameplay/houseRules';

import { Button } from '@/components/ui';

import { BattleRulesEditor } from './BattleRulesEditor';
import { draftOf, reviewDraft, ruleDefinition, ruleKeys } from './ruleDisplay';
import { ValueChange } from './ValueChange';

export interface IBattleRulesDraftFlowProps {
  /** The rules a draft starts from and is compared with. */
  readonly saved: Pick<IHouseRuleReview, 'selection' | 'recorded'>;
  /** Compared by identity; a new head requires a new review. */
  readonly head: SoloHead;
  readonly busy: boolean;
  readonly onSave: (command: SetHouseRules) => Promise<boolean>;
  /** Lets the owner confirm a draft identical to `saved`. */
  readonly allowUnchanged?: boolean;
  readonly editLabel?: string;
  readonly changesTitle?: string;
  readonly saveLabel?: string;
  readonly savedMessage?: string;
  /** Shown while a review waits on a head that has since moved. */
  readonly staleNotice?: string;
  /** Extra controls beside the edit button while no draft is open. */
  readonly idleActions?: ReactNode;
}

export function BattleRulesDraftFlow({
  saved,
  head,
  busy,
  onSave,
  allowUnchanged = false,
  editLabel = 'Edit battle rules',
  changesTitle = 'Changes from the saved rules',
  saveLabel = 'Save battle rules',
  savedMessage = 'Battle rules saved for future battles.',
  staleNotice,
  idleActions,
}: IBattleRulesDraftFlowProps): ReactElement {
  const [draft, setDraft] = useState<HouseRulesDraft>();
  const [review, setReview] = useState<SetHouseRules>();
  const [message, setMessage] = useState('');
  const proposed = draft && reviewDraft(draft);
  const changes = proposed?.ok
    ? ruleKeys.filter(
        (key) =>
          proposed.review.recorded.values[key] !== saved.recorded.values[key],
      )
    : [];
  const unsavable = !proposed?.ok || (!allowUnchanged && changes.length === 0);
  const confirm = review?.expected === head ? review : undefined;
  function edit(value?: HouseRulesDraft) {
    setMessage('');
    setReview(undefined);
    setDraft(value);
  }
  async function save(command: SetHouseRules) {
    if (await onSave(command)) {
      edit();
      setMessage(savedMessage);
    }
  }
  const editButton = (
    <Button
      variant="secondary"
      disabled={busy}
      onClick={() => edit(draftOf(saved.selection))}
    >
      {editLabel}
    </Button>
  );
  return (
    <>
      {!draft ? (
        idleActions ? (
          <div className="flex flex-wrap gap-2">
            {editButton}
            {idleActions}
          </div>
        ) : (
          editButton
        )
      ) : (
        <>
          <BattleRulesEditor value={draft} onChange={edit} disabled={busy} />
          {confirm && proposed?.ok && (
            <div className="border-border-theme bg-surface-raised space-y-2 rounded-lg border p-3 text-sm">
              <h3 className="font-semibold">{changesTitle}</h3>
              {changes.length === 0 ? (
                <p>No changes. The rules above are confirmed as shown.</p>
              ) : (
                <ul>
                  {changes.map((key) => (
                    <li key={key}>
                      {ruleDefinition(key).label}{' '}
                      <ValueChange
                        from={saved.recorded.values[key]}
                        to={proposed.review.recorded.values[key]}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {staleNotice && review && !confirm && (
            <p role="status" className="text-text-theme-secondary text-sm">
              {staleNotice}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {confirm ? (
              <Button
                variant="primary"
                disabled={busy || unsavable}
                onClick={() => void save(confirm)}
              >
                {saveLabel}
              </Button>
            ) : (
              <Button
                disabled={busy || unsavable}
                onClick={() =>
                  setReview({
                    kind: 'SetHouseRules',
                    expected: head,
                    commandId: crypto.randomUUID(),
                    selection: draftOf(draft),
                  })
                }
              >
                Review rule changes
              </Button>
            )}
            <Button variant="secondary" disabled={busy} onClick={() => edit()}>
              Cancel rule changes
            </Button>
          </div>
        </>
      )}
      {message && (
        <p role="status" className="text-text-theme-secondary text-sm">
          {message}
        </p>
      )}
    </>
  );
}
