/**
 * The company's prisoners of war: how many are held against how many it can
 * guard, the open matter awaiting an answer, and for each prisoner release,
 * recruit a willing one or accept the ransom on offer. A co-op guest sees no
 * buttons. Renders nothing when there are none and no answer was just given.
 */
import React, { useState } from 'react';

import type { ICommandActionResult } from '@/stores/campaign/campaignCommandActions';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPrisoner } from '@/types/campaign/Prisoner';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { Badge, Button, ConfirmDialog, Notice } from '@/components/ui';
import { prisonerCapacity } from '@/lib/campaign/prisoners/capacity';
import { openPrisonerDecision } from '@/lib/campaign/prisoners/decisions';
import {
  answerPrisonerDecision,
  ransomPrisoner,
  recruitPrisoner,
  releasePrisoner,
} from '@/stores/campaign/prisonerActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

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
    <CampaignPanel
      title="Prisoners"
      className="mb-4"
      data-testid="prisoners-card"
      note={
        campaign.options.usePrisonerEvents !== false && (
          <>
            <span className="text-text-theme-primary font-medium">
              Held / Capacity: {prisoners.length} / {capacity.total}
            </span>{' '}
            (Base {capacity.base}, Soldiers {capacity.soldiers} × 5, Battle
            Armor {capacity.battleArmour} × 20, at {capacity.percent}%)
          </>
        )
      }
    >
      <div className="space-y-2">
        {decision && (
          <PrisonerMatter
            campaign={campaign}
            decision={decision}
            capacity={capacity.total}
            onAnswer={(answerId) => answer(decision.openedOn, answerId)}
          />
        )}
        <Notice tone="info">{outcome}</Notice>
        {offer && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-text-theme-secondary text-sm">
              Ransom offered: {offer.amount.toLocaleString('en-US')} C-bills for{' '}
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
        <Notice>{refusal}</Notice>
        {prisoners.map((prisoner) => (
          <CampaignRow
            key={prisoner.id}
            title={prisoner.name}
            facts={
              <>
                <span>Enemy: {prisoner.faction}</span>
                <CampaignFact icon="calendar" word="Captured">
                  {prisoner.capturedOn}
                </CampaignFact>
                <span>{skillsLine(prisoner)}</span>
              </>
            }
            actions={
              <>
                {prisoner.willingToDefect && (
                  <Badge variant="emerald">Willing to Join</Badge>
                )}
                {offer?.prisonerIds.includes(prisoner.id) && (
                  <Badge variant="amber">Ransom Offered</Badge>
                )}
                {!guest && prisoner.willingToDefect && (
                  <Button
                    size="sm"
                    onClick={() => run(recruitPrisoner(prisoner.id))}
                  >
                    Recruit
                  </Button>
                )}
                {!guest && (
                  <Button size="sm" onClick={() => setReleasing(prisoner)}>
                    Release
                  </Button>
                )}
              </>
            }
          />
        ))}
      </div>
      <ConfirmDialog
        isOpen={releasing !== null}
        title="Release Prisoner"
        confirmLabel="Release Prisoner"
        tone="primary"
        onCancel={() => setReleasing(null)}
        onConfirm={() => {
          if (releasing) run(releasePrisoner(releasing.id));
          setReleasing(null);
        }}
      >
        {releasing?.name} goes home and cannot be ransomed or recruited.
      </ConfirmDialog>
    </CampaignPanel>
  );
}
