/** Orders a battle against an enemy convoy, beside an engagement of one's own. */
import { useState } from 'react';
import { useStore } from 'zustand';

import type { IContract } from '@/types/campaign/Mission';

import { ConfirmDialog, Button, Select } from '@/components/ui';
import { interdictionForces } from '@/lib/campaign/contracts/convoyInterdiction';
import { INTERDICTION } from '@/lib/quick-game/quickGameScenarios';
import { orderConvoyInterdiction } from '@/stores/campaign/contractBattleActions';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

export function InterdictConvoyButton({
  contract,
}: {
  readonly contract: IContract;
}): React.ReactElement | null {
  const campaign = useStore(useCampaignStore(), (state) => state.campaign);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!campaign || campaign.coopSession?.mode === 'guest') return null;
  const forces = interdictionForces(campaign, contract).map(({ forceId }) => ({
    value: forceId,
    label: campaign.forces.get(forceId)?.name ?? forceId,
  }));
  if (forces.length === 0) return null;
  const forceId =
    forces.find(({ value }) => value === chosen)?.value ?? forces[0].value;

  return (
    <>
      <Button
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
        data-testid={`contract-interdict-${contract.id}`}
      >
        Interdict a Convoy
      </Button>
      <ConfirmDialog
        isOpen={open}
        title="Interdict a Convoy"
        confirmLabel="Order Interdiction"
        confirmTestId="contract-interdict-confirm"
        tone="primary"
        busy={busy}
        error={error}
        onCancel={() => setOpen(false)}
        onConfirm={() => {
          setBusy(true);
          void orderConvoyInterdiction(contract.id, forceId)
            .then(({ applied, reason }) => {
              setError(applied ? null : (reason ?? null));
              if (applied) setOpen(false);
            })
            .catch(() => setError('The star map could not be loaded.'))
            .finally(() => setBusy(false));
        }}
      >
        <p>{INTERDICTION.summary}</p>
        <Select
          className="mt-3"
          label="Force"
          data-testid="contract-interdict-force"
          value={forceId}
          options={forces}
          disabled={busy}
          onChange={({ target }) => setChosen(target.value)}
        />
      </ConfirmDialog>
    </>
  );
}
