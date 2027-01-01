/** Rents hospital beds, kitchens and guards for a running contract. */
import { useState } from 'react';
import { useStore } from 'zustand';

import type { IContract, IRentedFacilities } from '@/types/campaign/Mission';

import { useHostChoice } from '@/components/campaign/useHostChoice';
import { Button, Dialog, IconButton, Notice } from '@/components/ui';
import {
  MOST_RENTED,
  offeredRentals,
  rentalPrice,
  type RentalKind,
} from '@/lib/campaign/facilities/rentals';
import { rentForContract } from '@/stores/campaign/rentFacilitiesAction';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { formatCBills } from '@/types/campaign/Money';

const NOTHING: Readonly<Record<RentalKind, number>> = {
  hospitalBeds: 0,
  kitchens: 0,
  holdingCells: 0,
};

export function RentFacilitiesButton({
  contract,
}: {
  readonly contract: IContract;
}): React.ReactElement | null {
  const campaign = useStore(useCampaignStore(), (state) => state.campaign);
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(NOTHING);
  const { busy, refusal, run, clearRefusal } = useHostChoice();
  if (!campaign || campaign.coopSession?.mode === 'guest') return null;
  const { options } = campaign;
  const offered = offeredRentals(options);
  if (!offered.length) return null;

  const rented: IRentedFacilities = contract.rentedFacilities ?? {};
  const monthly = offered.reduce(
    (sum, one) =>
      sum +
      // While it is saved, the contract already counts what is added.
      ((rented[one.kind] ?? 0) + (busy ? 0 : more[one.kind])) *
        rentalPrice(options, one),
    0,
  );
  const chosen = offered.some(({ kind }) => more[kind] > 0);
  const close = (): void => {
    setOpen(false);
    setMore(NOTHING);
    clearRefusal();
  };
  const add = (kind: RentalKind, change: 1 | -1): void =>
    setMore((now) => ({ ...now, [kind]: now[kind] + change }));

  return (
    <>
      <Button
        onClick={() => setOpen(true)}
        data-testid={`contract-rent-${contract.id}`}
      >
        Rent Facilities
      </Button>
      <Dialog
        isOpen={open}
        onClose={close}
        preventClose={busy}
        title="Rent Facilities"
        subtitle={contract.name}
        footer={
          <>
            <Button variant="ghost" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button
              variant="primary"
              isLoading={busy}
              disabled={!chosen}
              aria-describedby="rent-about"
              onClick={() =>
                run(
                  () => rentForContract(contract.id, more),
                  ({ applied }) => {
                    if (applied) close();
                  },
                )
              }
            >
              Rent
            </Button>
          </>
        }
      >
        <p id="rent-about" className="text-text-theme-secondary text-sm">
          You pay the first month now, then on the first of each month until the
          contract ends. You cannot cancel it, and a bill you cannot pay ends
          the rental.
        </p>
        <ul className="divide-edge-box mt-3 divide-y">
          {offered.map((rental) => {
            const { kind, label, adds, unit } = rental;
            return (
              <li
                key={kind}
                className="flex items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <p className="text-text-theme-primary font-normal">{label}</p>
                  <p className="text-text-theme-secondary text-xs">
                    {adds} {unit}, {formatCBills(rentalPrice(options, rental))}{' '}
                    a month
                    {rented[kind] ? `. ${rented[kind]} rented now` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <IconButton
                    icon="remove"
                    label={`Fewer: ${label}`}
                    disabled={busy || more[kind] === 0}
                    className="disabled:opacity-40"
                    onClick={() => add(kind, -1)}
                  />
                  <span
                    className="text-text-theme-primary w-8 text-center font-semibold"
                    data-testid={`rent-${kind}`}
                  >
                    {more[kind]}
                  </span>
                  <IconButton
                    icon="add"
                    label={`More: ${label}`}
                    disabled={busy || more[kind] >= MOST_RENTED}
                    className="disabled:opacity-40"
                    onClick={() => add(kind, 1)}
                  />
                </div>
              </li>
            );
          })}
        </ul>
        <p className="text-text-theme-secondary mt-3 text-sm">
          Due now, then each month:{' '}
          <strong className="text-text-theme-primary">
            {formatCBills(monthly)}
          </strong>
        </p>
        <Notice className="mt-2">{refusal}</Notice>
      </Dialog>
    </>
  );
}
