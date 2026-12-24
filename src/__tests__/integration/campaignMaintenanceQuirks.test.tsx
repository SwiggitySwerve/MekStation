/**
 * Catalog quirks in a campaign: the maintenance check of the real day step,
 * the Mech Bay line that shows it, and what a unit sells for.
 */
import { render, screen } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { MechBay } from '@/components/campaign/bays/MechBay';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { unitSaleValue } from '@/lib/campaign/markets/unitSale';
import { unitMaxStateFromAdapted } from '@/lib/campaign/maxState/unitMaxStateResolver';
import {
  deserializeCampaignBody,
  serializeCampaign,
} from '@/lib/campaign/persistence/serializeCampaign';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { Money } from '@/types/campaign/Money';
import {
  campaignOptionSections,
  campaignOptionsWith,
} from '@/types/campaign/options/workingOptions';

const live = (): ICampaign => campaignStore().getState().campaign!;

const catalog = (file: string) =>
  JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/battlemechs', file),
      'utf8',
    ),
  );

const DESIGNS = {
  plain: '1-age-of-war/standard/Locust LCT-1V.json',
  easy: '1-age-of-war/standard/Dervish DV-6M.json',
  difficult: '1-age-of-war/standard/BattleAxe BKX-7K.json',
  obsolete: '1-age-of-war/experimental/Gladiator GLD-1R.json',
  rugged: '1-age-of-war/standard/Thunderbolt TDR-5S.json',
  famous: '4-clan-invasion/advanced/Dragon Fire DGR-3F.json',
} as const;
type Design = keyof typeof DESIGNS;

/** A campaign whose stored limits come from the catalog units themselves. */
function seed(
  designs: readonly Design[],
  options: Partial<ICampaign['options']> = {},
): void {
  const store = campaignStore();
  store.getState().createCampaign('Bay', 'mercenary');
  const root = live().forces.get(live().rootForceId)!;
  const unitIds = [...designs];
  store
    .getState()
    .getForcesStore()!
    .getState()
    .addForce({ ...root, unitIds });
  store.getState().updateCampaign({
    currentDate: new Date('3025-01-02T00:00:00.000Z'),
    forces: new Map([[root.id, { ...root, unitIds }]]),
    options: {
      ...live().options,
      payForSalaries: false,
      useRoleBasedSalaries: false,
      checkMaintenance: true,
      maintenanceCycleDays: 0.25,
      ...options,
    },
    finances: { transactions: [], balance: new Money(1_000_000) },
    unitMaxStates: Object.fromEntries(
      designs.map((design) => [
        design,
        unitMaxStateFromAdapted(
          design,
          adaptUnitFromData(catalog(DESIGNS[design])),
        ),
      ]),
    ),
  });
}

const advance = () => campaignStore().getState().advanceDay();
const check = (design: Design) => live().unitMaintenance?.[design]?.lastCheck;

beforeEach(() => resetCampaignStore());

it('makes the maintenance check easier or harder by the quirks of the unit', async () => {
  seed(['plain', 'easy', 'difficult', 'obsolete']);
  await advance();

  expect(check('plain')?.targetNumber).toBe(6);
  expect(check('plain')?.quirks).toBeUndefined();
  expect(check('easy')).toMatchObject({
    targetNumber: 5,
    quirks: ['Easy to Maintain -1'],
  });
  expect(check('difficult')).toMatchObject({
    targetNumber: 7,
    quirks: ['Difficult to Maintain +1'],
  });
  // Obsolete since 2488: one for every 15 years, five at most.
  expect(check('obsolete')).toMatchObject({
    targetNumber: 11,
    quirks: ['Obsolete +5'],
  });
});

it('checks a rugged unit less often', async () => {
  seed(['plain', 'rugged'], { maintenanceCycleDays: 0.5 });
  for (let day = 0; day < 4; day++) await advance();
  expect(check('plain')?.date).toBe('3025-01-05');
  expect(check('rugged')).toBeUndefined();
  expect(live().unitMaintenance?.rugged.cycleLength).toBe(1.5);
  for (let day = 0; day < 2; day++) await advance();
  expect(check('rugged')?.date).toBe('3025-01-07');
});

it('shows the player the quirks of a check in the Mech Bay', async () => {
  seed(['easy', 'rugged'], { maintenanceCycleDays: 0.25 });
  await advance();
  render(
    <MechBay
      units={(['easy', 'rugged'] as const).map(
        (unitId) =>
          ({
            unitId,
            unitName: unitId,
            chassisVariant: unitId,
            readiness: 'Ready',
          }) as IRosterUnitProjection,
      )}
      repairBay={[]}
      campaignId={live().id}
      maintenanceByUnitId={live().unitMaintenance}
    />,
  );
  expect(screen.getByTestId('mech-bay-maintenance-easy')).toHaveTextContent(
    'Quirks: Easy to Maintain -1',
  );
  expect(screen.getByTestId('mech-bay-maintenance-rugged')).toHaveTextContent(
    'Rugged: checked every 0.75 days',
  );
});

it('leaves the quirks out of a campaign that plays without them', async () => {
  seed(['easy', 'rugged'], { playWithoutQuirks: true });
  await advance();
  expect(check('easy')?.targetNumber).toBe(6);
  expect(check('easy')?.quirks).toBeUndefined();
  expect(live().unitMaintenance?.rugged.cycleLength).toBeUndefined();
  const famous = unitSaleValue(
    live(),
    'famous',
    catalog(DESIGNS.famous),
    1_000_000,
  );
  expect(famous.quirks).toEqual([]);
});

it('loads a campaign saved with the old Use Quirks option, with quirks on', async () => {
  seed(['easy']);
  const saved = JSON.parse(JSON.stringify(serializeCampaign(live())));
  saved.options.useQuirks = false;
  delete saved.options.playWithoutQuirks;
  const loaded = deserializeCampaignBody(saved);
  campaignStore().getState().updateCampaign({ options: loaded.options });
  await advance();
  expect(check('easy')?.quirks).toEqual(['Easy to Maintain -1']);
});

it('offers the switch on the campaign options page', () => {
  seed([]);
  const field = campaignOptionSections(live().options)
    .flatMap(({ fields }) => fields)
    .find(({ meta }) => meta.key === 'playWithoutQuirks');
  expect(field).toMatchObject({
    value: true,
    meta: { label: 'Use Design Quirks', type: 'boolean' },
  });
  const off = campaignOptionsWith(live().options, 'playWithoutQuirks', false);
  expect(off.playWithoutQuirks).toBe(true);
});

it('sells a well regarded unit for more and an obsolete one for less', () => {
  seed([]);
  const price = (design: Design) =>
    unitSaleValue(live(), design, catalog(DESIGNS[design]), 1_000_000);
  expect(price('plain')).toMatchObject({ price: 500_000, quirks: [] });
  expect(price('famous').quirks).toEqual(['Good Reputation (1) x1.1']);
  expect(price('obsolete').quirks).toEqual(['Obsolete x0.5']);
  const factor = (design: Design) =>
    price(design).price /
    unitSaleValue(
      live(),
      design,
      { ...catalog(DESIGNS[design]), quirks: [] },
      1_000_000,
    ).price;
  expect(factor('famous')).toBeCloseTo(1.1);
  expect(factor('obsolete')).toBeCloseTo(0.5);
});
