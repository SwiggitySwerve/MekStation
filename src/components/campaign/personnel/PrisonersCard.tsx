import React, { useState } from 'react';

import type { ICommandActionResult } from '@/stores/campaign/campaignCommandActions';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPrisoner } from '@/types/campaign/Prisoner';

import { Badge, Button, Card } from '@/components/ui';
import { Dialog } from '@/components/ui/Dialog';
import { prisonerCapacity } from '@/lib/campaign/prisoners/capacity';
import { openPrisonerDecision } from '@/lib/campaign/prisoners/decisions';
import {
  answerPrisonerDecision,
  ransomPrisoner,
  recruitPrisoner,
  releasePrisoner,
} from '@/stores/campaign/prisonerActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
/**
 * The company's prisoners of war: how many are held against how many it can
 * guard, the open matter awaiting an answer, and for each prisoner release,
 * recruit a willing one or accept the ransom on offer. A co-op guest sees no
 * buttons. Renders nothing when there are none and no answer was just given.
 */
import { formatCBills } from '@/types/campaign/Money';

import { PrisonerMatter } from './PrisonerMatter';

const skillsLine = ({ gunnery, piloting }: IPrisoner): string =>
  gunnery === undefined || piloting === undefined
    ? 'Skills unknown'
    : `Gunnery ${gunnery} · Piloting ${piloting}`;

export function PrisonersCard({
  campaign,
}: {
  readonly campaign: ICampaign;
}): React.ReactElement | null {
  const [releasing, setReleasing] = useState<IPrisoner | null>(null);
  const [refusal, setRefusal] = useState<string>();
  const [outcome, setOutcome] = useState<string>();
  const roster = useCampaignRosterStore((state) => state.pilots);
  const prisoners = campaign.prisoners ?? [];
  const offer = campaign.prisonerRansomOffer;
  if (!prisoners.length && !outcome) return null;
  const guest = campaign.coopSession?.mode === 'guest';
  const capacity = prisonerCapacity(campaign, roster);
  const decision = openPrisonerDecision(campaign, roster);

  const run = (result: ICommandActionResult): void => {
    setRefusal(result.applied ? undefined : result.reason);
    setOutcome(undefined);
  };
  const answer = (openedOn: string, answerId: string): void => {
    const result = answerPrisonerDecision(openedOn, answerId);
    run(result);
    setOutcome(result.note);
  };

  return (
    <Card className="mb-4 p-4" data-testid="prisoners-card">
      <h2 className="text-text-theme-primary text-lg font-semibold">
        Prisoners
      </h2>
      {campaign.options.usePrisonerEvents !== false && (
        <p className="text-text-theme-secondary text-sm">
          <span className="text-text-theme-primary font-medium">
            Held / Capacity: {prisoners.length} / {capacity.total}
          </span>{' '}
          (Base {capacity.base}, Soldiers {capacity.soldiers} × 5, Battle Armor{' '}
          {capacity.battleArmour} × 20, at {capacity.percent}%)
        </p>
      )}
      {decision && (
        <PrisonerMatter
          campaign={campaign}
          decision={decision}
          capacity={capacity.total}
          onAnswer={(answerId) => answer(decision.openedOn, answerId)}
        />
      )}
      {outcome && (
        <p className="text-text-theme-primary mt-2 text-sm" role="status">
          {outcome}
        </p>
      )}
      {offer && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-text-theme-secondary text-sm">
            Ransom offered: {formatCBills(offer.amount)} for{' '}
            {offer.prisonerIds.length} of {prisoners.length}. The offer lapses
            at the start of next month.
          </p>
          {!guest && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => run(ransomPrisoner())}
            >
              Accept Ransom
            </Button>
          )}
        </div>
      )}
      {refusal && (
        <p className="mt-2 text-sm text-red-400" role="alert">
          {refusal}
        </p>
      )}
      <ul className="divide-border-theme-subtle mt-2 divide-y">
        {prisoners.map((prisoner) => (
          <li
            key={prisoner.id}
            className="flex flex-wrap items-center justify-between gap-2 py-3"
          >
            <div className="min-w-0">
              <p className="text-text-theme-primary flex flex-wrap items-center gap-2 font-medium">
                {prisoner.name}
                {prisoner.willingToDefect && (
                  <Badge variant="emerald">Willing to Join</Badge>
                )}
                {offer?.prisonerIds.includes(prisoner.id) && (
                  <Badge variant="amber">Ransom Offered</Badge>
                )}
              </p>
              <p className="text-text-theme-secondary text-xs">
                {prisoner.faction} · Captured {prisoner.capturedOn} ·{' '}
                {skillsLine(prisoner)}
              </p>
            </div>
            {!guest && (
              <div className="flex gap-2">
                {prisoner.willingToDefect && (
                  <Button
                    size="sm"
                    onClick={() => run(recruitPrisoner(prisoner.id))}
                  >
                    Recruit
                  </Button>
                )}
                <Button size="sm" onClick={() => setReleasing(prisoner)}>
                  Release
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <Dialog
        isOpen={releasing !== null}
        onClose={() => setReleasing(null)}
        title="Release Prisoner"
        footer={
          <>
            <Button onClick={() => setReleasing(null)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => {
                if (releasing) run(releasePrisoner(releasing.id));
                setReleasing(null);
              }}
            >
              Release Prisoner
            </Button>
          </>
        }
      >
        <p className="text-text-theme-secondary text-sm">
          {releasing?.name} goes home and cannot be ransomed or recruited.
        </p>
      </Dialog>
    </Card>
  );
}
