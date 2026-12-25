/**
 * The company's prisoners of war: the places they take (a wounded one takes
 * two) against how many it can guard, the ransom on offer, and for each one
 * their wounds, release, recruiting a willing one or taking a bondsman into
 * service. Bondsmen are not counted as held. A choice without a handler has no
 * button.
 */
import { useState, type ReactElement, type ReactNode } from 'react';

import type { IPrisonersView, IPrisonerView } from '@/types/campaign/Prisoner';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { Badge, Button, ConfirmDialog } from '@/components/ui';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { formatCBills } from '@/types/campaign/Money';

const skillsLine = ({ gunnery, piloting }: IPrisonerView): string =>
  gunnery === undefined || piloting === undefined
    ? 'Skills unknown'
    : `Gunnery ${gunnery} · Piloting ${piloting}`;

export function PrisonersPanel({
  view,
  busy = false,
  onAcceptRansom,
  onRelease,
  onRecruit,
  onTakeIntoService,
  className,
  matter,
  children,
}: {
  /** Absent when the last of them is gone. */
  readonly view?: IPrisonersView;
  readonly busy?: boolean;
  readonly onAcceptRansom?: () => void;
  readonly onRelease?: (prisonerId: string) => void;
  readonly onRecruit?: (prisonerId: string) => void;
  readonly onTakeIntoService?: (prisonerId: string) => void;
  readonly className?: string;
  /** Shown above the offer. */
  readonly matter?: ReactNode;
  /** Shown above the list. */
  readonly children?: ReactNode;
}): ReactElement {
  const [releasing, setReleasing] = useState<IPrisonerView | null>(null);
  const {
    prisoners = [],
    offer,
    guarded = 0,
    places = 0,
    capacity,
  } = view ?? {};
  return (
    <CampaignPanel
      title="Prisoners"
      className={className}
      data-testid="prisoners-card"
      note={
        capacity && (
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
        {matter}
        {offer && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-text-theme-secondary text-sm">
              Ransom offered: {formatCBills(offer.amount)} for{' '}
              {offer.prisonerIds.length} of {guarded}. The offer lapses at the
              start of next month.
            </p>
            {onAcceptRansom && (
              <Button disabled={busy} onClick={onAcceptRansom}>
                Accept Ransom
              </Button>
            )}
          </div>
        )}
        {children}
        <ul className="space-y-2">
          {prisoners.map((prisoner) => (
            <CampaignRow
              key={prisoner.id}
              title={prisoner.name}
              facts={
                <>
                  <span>Enemy: {prisoner.faction}</span>
                  <CampaignFact icon="calendar" word="Captured">
                    {formatCampaignDate(prisoner.capturedOn)}
                  </CampaignFact>
                  <span>{skillsLine(prisoner)}</span>
                  {prisoner.woundsLeft > 0 && (
                    <span>
                      Wounds {prisoner.woundsLeft}
                      {!prisoner.bondsman && ', takes 2 places'}
                    </span>
                  )}
                  {prisoner.bondsmanFrom !== undefined &&
                    !prisoner.bondsman && (
                      <span>Bondsman from {prisoner.bondsmanFrom}</span>
                    )}
                </>
              }
              actions={
                <>
                  {prisoner.bondsmanFrom !== undefined &&
                    (prisoner.bondsman ? (
                      <Badge variant="cyan">Bondsman</Badge>
                    ) : (
                      <Badge variant="violet">Becoming Bondsman</Badge>
                    ))}
                  {prisoner.willingToDefect && (
                    <Badge variant="emerald">Willing to Join</Badge>
                  )}
                  {prisoner.asked && (
                    <Badge variant="amber">Ransom Offered</Badge>
                  )}
                  {onRecruit && prisoner.willingToDefect && (
                    <Button
                      disabled={busy}
                      onClick={() => onRecruit(prisoner.id)}
                    >
                      Recruit
                    </Button>
                  )}
                  {onTakeIntoService && prisoner.bondsman && (
                    <Button
                      disabled={busy}
                      onClick={() => onTakeIntoService(prisoner.id)}
                    >
                      Take Into Service
                    </Button>
                  )}
                  {onRelease && (
                    <Button
                      disabled={busy}
                      onClick={() => setReleasing(prisoner)}
                    >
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
          if (releasing) onRelease?.(releasing.id);
          setReleasing(null);
        }}
      >
        {releasing?.name} goes home and cannot be ransomed or recruited.
      </ConfirmDialog>
    </CampaignPanel>
  );
}
