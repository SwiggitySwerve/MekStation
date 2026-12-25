/** Rents a better repair bay for single units, by the week. */
import { useState } from 'react';
import { useStore } from 'zustand';

import type { RepairBayKind } from '@/types/campaign/RentedBays';

import { Button, Dialog, Notice, Select } from '@/components/ui';
import {
  bayPrice,
  bayRefusal,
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
  const [refusal, setRefusal] = useState<string>();
  if (!campaign || campaign.coopSession?.mode === 'guest') return null;
  const { options } = campaign;
  if (!bayPrice(options, 'maintenance') || units.length === 0) return null;

  const unavailable = bayRefusal(campaign);
  const bays = Object.values(REPAIR_BAYS);
  const rows = units.map(({ unitId, unitName }) => {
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
    setRefusal(undefined);
  };

  return (
    <>
      <Button onClick={() => setOpen(true)}>Rent Repair Bays</Button>
      <Dialog
        isOpen={open}
        onClose={close}
        title="Rent Repair Bays"
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!changed.length}
              aria-describedby="bays-about"
              onClick={() => {
                const result = rentRepairBays(wanted);
                if (result.applied) close();
                else setRefusal(result.reason);
              }}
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
            <ul className="divide-border-theme-subtle mt-3 divide-y">
              {rows.map(({ unitId, unitName, next }) => (
                <li
                  key={unitId}
                  className="flex flex-wrap items-center justify-between gap-2 py-3"
                >
                  <span className="text-text-theme-primary min-w-0 font-medium">
                    {unitName}
                  </span>
                  <div className="w-full sm:w-80">
                    <Select
                      aria-label={`Repair Bay for ${unitName}`}
                      value={next ?? ''}
                      onChange={({ target }) =>
                        setWanted((before) => ({
                          ...before,
                          [unitId]: (target.value || null) as RepairBayKind,
                        }))
                      }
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
            <p className="text-text-theme-secondary mt-3 flex flex-wrap gap-x-4 text-sm">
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
          </>
        )}
        <Notice className="mt-2">{refusal}</Notice>
      </Dialog>
    </>
  );
}
