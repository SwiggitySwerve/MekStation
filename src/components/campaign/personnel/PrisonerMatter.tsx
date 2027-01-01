/**
 * The open prisoner matter with a button for each answer and what each costs or
 * risks. Executing asks for confirmation. A co-op guest sees no buttons.
 */
import React, { useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPrisonerDecision } from '@/types/campaign/Prisoner';

import { Button, ConfirmDialog } from '@/components/ui';
import { EVENT_RESPONSES } from '@/lib/campaign/events/prisoner/eventResponses';
import { MAJOR_EVENT_DEFINITIONS } from '@/lib/campaign/events/prisoner/majorEventDefinitions';
import { MINOR_EVENT_DEFINITIONS } from '@/lib/campaign/events/prisoner/minorEventDefinitions';
import { prisonerPlaces } from '@/lib/campaign/prisoners/capacity';
import { guardedPrisoners } from '@/lib/campaign/prisoners/fate';

interface IAnswer {
  readonly id: string;
  readonly label: string;
  readonly terms: string;
}

interface IMatter {
  readonly title: string;
  readonly description: string;
  readonly answers: readonly IAnswer[];
}

/** The words for the matter and its answers. */
function matterOf(
  campaign: ICampaign,
  decision: IPrisonerDecision,
  capacity: number,
): IMatter {
  if (decision.kind === 'event') {
    const definition =
      MINOR_EVENT_DEFINITIONS.get(decision.eventType) ??
      MAJOR_EVENT_DEFINITIONS.get(decision.eventType);
    return {
      title: definition?.title ?? 'Prisoner Matter',
      description: `${definition?.description ?? ''} Unanswered, the first course is taken at the next check.`,
      answers: EVENT_RESPONSES.get(decision.eventType) ?? [],
    };
  }
  const { freeIds, executeIds } = decision;
  const factions = Array.from(
    new Set(
      (campaign.prisoners ?? [])
        .filter(({ id }) => executeIds.includes(id))
        .map(({ faction }) => faction),
    ),
  ).join(', ');
  const victims = executeIds.length;
  // A noticed execution is known from the standing history alone, so without
  // standing it costs no reputation either.
  const regard = campaign.options.trackFactionStanding
    ? `standing with ${factions} falls and the company loses 1 reputation`
    : 'nothing more follows';
  const held = guardedPrisoners(campaign).length;
  const places = prisonerPlaces(campaign);
  const taking = places > held ? `, who take ${places} places,` : '';
  return {
    title: 'Too Many Prisoners',
    description: `You hold ${held}${taking} and can guard ${capacity}. This choice lapses at the next check.`,
    answers: [
      {
        id: 'free',
        label: `Free ${freeIds.length} Prisoner${freeIds.length === 1 ? '' : 's'}`,
        terms:
          'They go home for nothing. They may give away intelligence and raise enemy morale on one contract.',
      },
      {
        id: 'execute',
        label: `Execute ${victims} Prisoner${victims === 1 ? '' : 's'}`,
        terms: `They die. 1 in 6 chance it backfires and holding capacity falls by ${victims * 2} points; otherwise it rises by as much. ${Math.min(100, victims)} in 100 chance that it is noticed, and then ${regard}.`,
      },
      {
        id: 'wait',
        label: 'Do Nothing',
        terms: 'Nobody leaves. Trouble among the prisoners stays more likely.',
      },
    ],
  };
}

export function PrisonerMatter({
  campaign,
  decision,
  capacity,
  busy = false,
  onAnswer,
}: {
  readonly campaign: ICampaign;
  readonly decision: IPrisonerDecision;
  readonly capacity: number;
  /** An answer is being saved. */
  readonly busy?: boolean;
  readonly onAnswer: (answerId: string) => void;
}): React.ReactElement {
  const [executing, setExecuting] = useState<IAnswer | null>(null);
  const { title, description, answers } = matterOf(
    campaign,
    decision,
    capacity,
  );
  const guest = campaign.coopSession?.mode === 'guest';
  const choose = (answer: IAnswer): void => {
    if (decision.kind === 'overflow' && answer.id === 'execute')
      setExecuting(answer);
    else onAnswer(answer.id);
  };

  return (
    <div className="mt-3" data-testid="prisoner-matter">
      <h3 className="text-text-theme-primary font-semibold">{title}</h3>
      <p className="text-text-theme-secondary text-sm">{description}</p>
      <ul className="mt-2 space-y-2">
        {answers.map((answer) => (
          <li key={answer.id} className="flex flex-wrap items-center gap-2">
            {!guest && (
              <Button disabled={busy} onClick={() => choose(answer)}>
                {answer.label}
              </Button>
            )}
            <span className="text-text-theme-secondary text-xs">
              {guest ? `${answer.label}: ${answer.terms}` : answer.terms}
            </span>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        isOpen={executing !== null}
        title="Execute Prisoners"
        confirmLabel="Confirm Execution"
        onCancel={() => setExecuting(null)}
        onConfirm={() => {
          if (executing) onAnswer(executing.id);
          setExecuting(null);
        }}
      >
        {executing?.terms} This cannot be undone.
      </ConfirmDialog>
    </div>
  );
}
