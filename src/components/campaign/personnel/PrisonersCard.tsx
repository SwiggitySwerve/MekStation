import React, { useState } from 'react';

import type { ICommandActionResult } from '@/stores/campaign/campaignCommandActions';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPrisoner } from '@/types/campaign/Prisoner';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { Badge, Button, ConfirmDialog, Notice } from '@/components/ui';
import {
  prisonerCapacity,
  prisonerPlaces,
  prisonerWounds,
} from '@/lib/campaign/prisoners/capacity';
import { openPrisonerDecision } from '@/lib/campaign/prisoners/decisions';
import { guardedPrisoners, isBondsman } from '@/lib/campaign/prisoners/fate';
import {
  answerPrisonerDecision,
  ransomPrisoner,
  recruitPrisoner,
  releasePrisoner,
} from '@/stores/campaign/prisonerActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
/**
 * The company's prisoners of war: the places they take (a wounded one takes
 * two) against how many it can guard, the open matter awaiting an answer, and
 * for each prisoner their wounds, release,
 * recruit a willing one, take a bondsman into service or accept the ransom on
 * offer. Bondsmen are not counted as held. A co-op guest sees no buttons.
 * Renders nothing when there are none and no answer was just given.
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
  const pilots = useCampaignRosterStore((state) => state.pilots);
  const units = useCampaignRosterStore((state) => state.units);
  const prisoners = campaign.prisoners ?? [];
  const offer = campaign.prisonerRansomOffer;
  if (!prisoners.length && !outcome) return null;
  const guest = campaign.coopSession?.mode === 'guest';
  const roster = { pilots, units };
  const capacity = prisonerCapacity(campaign, roster);
  const guarded = guardedPrisoners(campaign).length;
  const places = prisonerPlaces(campaign);
  const decision = openPrisonerDecision(campaign, roster);
  const woundsOf = (prisoner: IPrisoner): number =>
    prisonerWounds(prisoner, campaign.options, campaign.currentDate);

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
              {places > guarded ? 'Places Used' : 'Held'} / Capacity: {places} /{' '}
              {capacity.total}
            </span>{' '}
            (Base {capacity.base}, Soldiers {capacity.soldiers} × 5, Battle
            Armor {capacity.battleArmour} × 20, Security Forces +
            {capacity.securityPercent}%, at {capacity.percent}%)
            {capacity.rented > 0 &&
              `, including ${capacity.rented} from rented guards`}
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
              Ransom offered: {formatCBills(offer.amount)} for{' '}
              {offer.prisonerIds.length} of {guarded}. The offer lapses at the
              start of next month.
            </p>
            {!guest && (
              <Button onClick={() => run(ransomPrisoner())}>
                Accept Ransom
              </Button>
            )}
          </div>
        )}
        <Notice>{refusal}</Notice>
        <ul className="space-y-2">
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
                  {woundsOf(prisoner) > 0 && (
                    <span>
                      Wounds {woundsOf(prisoner)}
                      {!isBondsman(prisoner, campaign.currentDate) &&
                        ', takes 2 places'}
                    </span>
                  )}
                  {prisoner.bondsmanFrom !== undefined &&
                    !isBondsman(prisoner, campaign.currentDate) && (
                      <span>Bondsman from {prisoner.bondsmanFrom}</span>
                    )}
                </>
              }
              actions={
                <>
                  {prisoner.bondsmanFrom !== undefined &&
                    (isBondsman(prisoner, campaign.currentDate) ? (
                      <Badge variant="cyan">Bondsman</Badge>
                    ) : (
                      <Badge variant="violet">Becoming Bondsman</Badge>
                    ))}
                  {prisoner.willingToDefect && (
                    <Badge variant="emerald">Willing to Join</Badge>
                  )}
                  {offer?.prisonerIds.includes(prisoner.id) && (
                    <Badge variant="amber">Ransom Offered</Badge>
                  )}
                  {!guest && prisoner.willingToDefect && (
                    <Button onClick={() => run(recruitPrisoner(prisoner.id))}>
                      Recruit
                    </Button>
                  )}
                  {!campaign.coopSession &&
                    isBondsman(prisoner, campaign.currentDate) && (
                      <Button onClick={() => run(recruitPrisoner(prisoner.id))}>
                        Take Into Service
                      </Button>
                    )}
                  {!guest && (
                    <Button onClick={() => setReleasing(prisoner)}>
                      Release
                    </Button>
                  )}
                </>
              }
            />
          ))}
        </ul>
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
