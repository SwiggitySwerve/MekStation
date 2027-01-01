/** Rents a better repair bay for single units, by the week. */
import { useState } from 'react';
import { useStore } from 'zustand';

import type { RepairBayKind } from '@/types/campaign/RentedBays';

import { useHostChoice } from '@/components/campaign/useHostChoice';
import { Button, Dialog, Notice, Select } from '@/components/ui';
import {
  bayPrice,
  bayRefusal,
  needsNoBay,
  REPAIR_BAYS,
  rentedBay,
  weeklyBill,
} from '@/lib/campaign/facilities/repairBays';
import { rentRepairBays } from '@/stores/campaign/rentFacilitiesAction';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { formatCBills } from '@/types/campaign/Money';

type Wanted = Readonly<Record<string, RepairBayKind | null>>;

export function RentBaysButton({
  units,
}: {
  readonly units: readonly {
    readonly unitId: string;
    readonly unitName: string;
  }[];
}): React.ReactElement | null {
  const campaign = useStore(useCampaignStore(), (state) => state.campaign);
  const [open, setOpen] = useState(false);
  const [wanted, setWanted] = useState<Wanted>({});
  const { busy, refusal, run, clearRefusal } = useHostChoice();
  if (!campaign || campaign.coopSession?.mode === 'guest') return null;
  const { options } = campaign;
  const housed = units.filter(({ unitId }) => !needsNoBay(campaign, unitId));
  if (!bayPrice(options, 'maintenance') || housed.length === 0) return null;

  const unavailable = bayRefusal(campaign);
  const bays = Object.values(REPAIR_BAYS);
  const rows = housed.map(({ unitId, unitName }) => {
    const now = rentedBay(campaign, unitId)?.kind ?? null;
    const next = unitId in wanted ? wanted[unitId] : now;
    return { unitId, unitName, now, next };
  });
  const changed = rows.filter(({ now, next }) => now !== next);
  const cost = (of: typeof rows): string =>
    formatCBills(
      weeklyBill(
        campaign,
        of.flatMap(({ next }) => next ?? []),
      ),
    );
  const close = (): void => {
    setOpen(false);
    setWanted({});
    clearRefusal();
  };

  return (
    <>
      <Button onClick={() => setOpen(true)}>Rent Repair Bays</Button>
      <Dialog
        isOpen={open}
        onClose={close}
        preventClose={busy}
        title="Rent Repair Bays"
        className="max-w-2xl"
        footer={
          <>
            <Notice className="mr-auto">{refusal}</Notice>
            {!unavailable && !refusal && !busy && (
              <p className="text-text-theme-secondary mr-auto flex flex-wrap gap-x-4 text-sm">
                <span>
                  Due now:{' '}
                  <strong className="text-text-theme-primary whitespace-nowrap">
                    {cost(changed)}
                  </strong>
                </span>
                <span>
                  Every Monday:{' '}
                  <strong className="text-text-theme-primary whitespace-nowrap">
                    {cost(rows)}
                  </strong>
                </span>
              </p>
            )}
            <Button variant="ghost" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button
              variant="primary"
              isLoading={busy}
              disabled={!changed.length}
              aria-describedby="bays-about"
              onClick={() =>
                run(
                  () => rentRepairBays(wanted),
                  ({ applied }) => {
                    if (applied) close();
                  },
                )
              }
            >
              Confirm
            </Button>
          </>
        }
      >
        <p id="bays-about" className="text-text-theme-secondary text-sm">
          {unavailable ??
            'A better bay lowers what maintenance checks and refits must roll, by the number in brackets. You pay the first week now, then every Monday. Move a unit back at any time; the week is not refunded. The bays are gone when you travel or a new contract starts.'}
        </p>
        {!unavailable && (
          <>
            <ul className="divide-edge-box mt-3 divide-y">
              {rows.map(({ unitId, unitName, next }) => (
                <li
                  key={unitId}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 sm:flex-nowrap"
                >
                  <span className="text-text-theme-primary min-w-0 font-normal">
                    {unitName}
                  </span>
                  <div className="w-full shrink-0 sm:w-80">
                    <Select
                      aria-label={`Repair Bay for ${unitName}`}
                      value={next ?? ''}
                      disabled={busy}
                      onChange={({ target }) => {
                        clearRefusal();
                        setWanted((before) => ({
                          ...before,
                          [unitId]: (target.value || null) as RepairBayKind,
                        }));
                      }}
                      options={[
                        { value: '', label: 'Usual Site' },
                        ...bays.map(({ kind, label, modifier }) => ({
                          value: kind,
                          label: `${label} (${modifier}), ${formatCBills(bayPrice(options, kind))}`,
                        })),
                      ]}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Dialog>
    </>
  );
}
