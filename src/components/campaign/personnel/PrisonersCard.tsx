/**
 * The company's prisoners of war, with what can be done for each: release,
 * recruit a willing one, or accept the ransom on offer. Renders nothing when
 * there are none.
 */
import React, { useState } from 'react';

import type { ICommandActionResult } from '@/stores/campaign/campaignCommandActions';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPrisoner } from '@/types/campaign/Prisoner';

import { Badge, Button, Card } from '@/components/ui';
import { DialogTemplate } from '@/components/ui/DialogTemplate';
import {
  ransomPrisoner,
  recruitPrisoner,
  releasePrisoner,
} from '@/stores/campaign/prisonerActions';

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
  const prisoners = campaign.prisoners ?? [];
  const offer = campaign.prisonerRansomOffer;
  if (!prisoners.length) return null;

  const run = (result: ICommandActionResult): void =>
    setRefusal(result.applied ? undefined : result.reason);

  return (
    <Card className="mb-4 p-4" data-testid="prisoners-card">
      <h2 className="text-text-theme-primary text-lg font-semibold">
        Prisoners
      </h2>
      {offer && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-text-theme-secondary text-sm">
            Ransom offered: {offer.amount.toLocaleString('en-US')} C-bills for{' '}
            {offer.prisonerIds.length} of {prisoners.length}. The offer lapses
            at the start of next month.
          </p>
          <Button
            variant="primary"
            size="sm"
            onClick={() => run(ransomPrisoner())}
          >
            Accept Ransom
          </Button>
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
          </li>
        ))}
      </ul>
      <DialogTemplate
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
      </DialogTemplate>
    </Card>
  );
}
