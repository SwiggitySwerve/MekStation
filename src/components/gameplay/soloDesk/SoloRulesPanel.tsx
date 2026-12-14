/**
 * A rules draft is private until the owner confirms the exact comparison.
 * A fresh server head invalidates that comparison, but preserves the draft.
 * @spec openspec/specs/campaign-presets/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */
import { useState, type ReactElement } from 'react';

import type { SetHouseRules } from '@/types/campaign/SoloCampaign';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';
import type { HouseRulesDraft } from '@/types/gameplay/HouseRules';

import { Button } from '@/components/ui';

import { BattleRulesEditor } from '../campaignRules/BattleRulesEditor';
import { BattleRulesSummary } from '../campaignRules/BattleRulesSummary';
import {
  draftOf,
  reviewDraft,
  ruleKeys,
  ruleDefinition,
} from '../campaignRules/ruleDisplay';
import { ValueChange } from '../campaignRules/ValueChange';

interface ISoloRulesProps {
  readonly desk: ISoloOperationDesk;
  readonly busy: boolean;
  readonly onSave: (command: SetHouseRules) => Promise<boolean>;
}

export function SoloRulesPanel({
  desk,
  busy,
  onSave,
}: ISoloRulesProps): ReactElement {
  const [draft, setDraft] = useState<HouseRulesDraft>();
  const [review, setReview] = useState<SetHouseRules>();
  const [message, setMessage] = useState('');
  const proposed = draft && reviewDraft(draft);
  const saved = desk.rules;
  if (!saved)
    return (
      <p
        role="alert"
        className="border-border-theme bg-surface-raised rounded-lg border p-4"
      >
        This version cannot read the saved rules for future battles. Existing
        battles and replays still use their original rules. Open the campaign in
        a compatible version to deploy again.
      </p>
    );
  const changes = proposed?.ok
    ? ruleKeys.filter(
        (key) =>
          proposed.review.recorded.values[key] !== saved.recorded.values[key],
      )
    : [];
  const frozen =
    desk.operation?.kind === 'playing' || desk.operation?.kind === 'ended';
  const confirm = review?.expected === desk.head ? review : undefined;
  function edit(value?: HouseRulesDraft) {
    setMessage('');
    setReview(undefined);
    setDraft(value);
  }
  async function save(command: SetHouseRules) {
    if (await onSave(command)) {
      edit();
      setMessage('Battle rules saved for future battles.');
    }
  }
  return (
    <section className="space-y-3" aria-label="Campaign battle rules">
      <BattleRulesSummary
        rules={saved.recorded}
        title="Saved rules for future battles"
      />
      <p className="text-text-theme-secondary text-sm">
        {frozen ? 'The current battle keeps its original rules. ' : ''}Changes
        apply to battles launched after you save. Replays keep the rules used at
        launch.
      </p>
      {!draft ? (
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => edit(draftOf(saved.selection))}
        >
          Edit battle rules
        </Button>
      ) : (
        <>
          <BattleRulesEditor value={draft} onChange={edit} disabled={busy} />
          {confirm && proposed?.ok && (
            <div className="border-border-theme bg-surface-raised space-y-2 rounded-lg border p-3 text-sm">
              <h3 className="font-semibold">Changes from the saved rules</h3>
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
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {confirm ? (
              <Button
                variant="primary"
                disabled={busy || changes.length === 0}
                onClick={() => void save(confirm)}
              >
                Save battle rules
              </Button>
            ) : (
              <Button
                disabled={busy || changes.length === 0}
                onClick={() =>
                  setReview({
                    kind: 'SetHouseRules',
                    expected: desk.head,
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
    </section>
  );
}
