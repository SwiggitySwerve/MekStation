/**
 * Edit, review and save flow for a campaign's future battle rules. The draft
 * stays private until the owner confirms the exact comparison; a fresh head
 * invalidates that comparison but preserves the draft.
 */
import {
  useEffect,
  useId,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';

import type { SetHouseRules, SoloHead } from '@/types/campaign/SoloCampaign';
import type { HouseRulesDraft } from '@/types/gameplay/HouseRules';
import type { IHouseRuleReview } from '@/utils/gameplay/houseRules';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { Button } from '@/components/ui';
import { plural } from '@/utils/formatting/plural';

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
  readonly allowUnchanged: boolean;
  readonly editLabel: string;
  readonly changesTitle: string;
  readonly saveLabel: string;
  readonly savedMessage: string;
  /** Shown while a review waits on a head that has since moved. */
  readonly staleNotice?: string;
  /** Extra controls beside the edit button while no draft is open. */
  readonly idleActions?: ReactNode;
  /** Above the editor. */
  readonly draftNote?: ReactNode;
  /** Told when a draft opens and when it is saved, cancelled or gone. */
  readonly onDraftChange?: (drafting: boolean) => void;
}

export function BattleRulesDraftFlow({
  saved,
  head,
  busy,
  onSave,
  allowUnchanged,
  editLabel,
  changesTitle,
  saveLabel,
  savedMessage,
  staleNotice,
  idleActions,
  draftNote,
  onDraftChange,
}: IBattleRulesDraftFlowProps): ReactElement {
  const [draft, setDraft] = useState<HouseRulesDraft>();
  const [review, setReview] = useState<SetHouseRules>();
  const [message, setMessage] = useState('');
  const drafting = draft !== undefined;
  useEffect(() => {
    if (!drafting) return undefined;
    onDraftChange?.(true);
    return () => onDraftChange?.(false);
  }, [drafting, onDraftChange]);
  const proposed = draft && reviewDraft(draft);
  const changes = proposed?.ok
    ? ruleKeys.filter(
        (key) =>
          proposed.review.recorded.values[key] !== saved.recorded.values[key],
      )
    : [];
  const unsavable = !proposed?.ok || (!allowUnchanged && changes.length === 0);
  const confirm = review?.expected === head ? review : undefined;
  const unchangedId = useId();
  const unchanged = !allowUnchanged && proposed?.ok && changes.length === 0;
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
          <div className="flex flex-wrap gap-2 max-sm:flex-col">
            {editButton}
            {idleActions}
          </div>
        ) : (
          editButton
        )
      ) : (
        <>
          {draftNote}
          <BattleRulesEditor
            value={draft}
            onChange={edit}
            disabled={busy}
            finish={
              <>
                {confirm && proposed?.ok && (
                  <CampaignPanel
                    level={3}
                    title={changesTitle}
                    className="text-sm"
                  >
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
                  </CampaignPanel>
                )}
                {staleNotice && review && !confirm && (
                  <p
                    role="status"
                    className="text-text-theme-secondary text-sm"
                  >
                    {staleNotice}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  {confirm ? (
                    <Button
                      // A pending choice is the page's next step; a change is not.
                      variant={allowUnchanged ? 'primary' : 'secondary'}
                      disabled={busy || unsavable}
                      onClick={() => void save(confirm)}
                    >
                      {saveLabel}
                    </Button>
                  ) : (
                    <Button
                      disabled={busy || unsavable}
                      aria-describedby={unchanged ? unchangedId : undefined}
                      onClick={() =>
                        setReview({
                          kind: 'SetHouseRules',
                          expected: head,
                          commandId: crypto.randomUUID(),
                          selection: draftOf(draft),
                        })
                      }
                    >
                      Review Rule Changes
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() => edit()}
                  >
                    Cancel Rule Changes
                  </Button>
                  {!allowUnchanged && changes.length > 0 && (
                    <p className="text-text-theme-primary text-sm">
                      {plural(changes.length, 'change')} not saved.
                    </p>
                  )}
                  {unchanged && (
                    <p
                      id={unchangedId}
                      className="text-text-theme-secondary text-sm"
                    >
                      Change a rule to review it.
                    </p>
                  )}
                </div>
              </>
            }
          />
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
