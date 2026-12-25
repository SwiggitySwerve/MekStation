/**
 * The Campaign Options page: every option once, searched, filtered and reset
 * through the live store; a guest reads it and changes nothing.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import type { ICampaign } from '@/types/campaign/Campaign';

import CampaignOptionsPage from '@/pages/gameplay/campaigns/[id]/options';
import {
  changeCampaignOption,
  resetCampaignOptions,
} from '@/stores/campaign/campaignOptionActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';
import { CAMPAIGN_OPTION_SECTIONS } from '@/types/campaign/options/campaignOptionSectionList';
import {
  allCampaignOptionSections,
  campaignOptionSections,
  PRICE_GROUPS_RESET_ID,
} from '@/types/campaign/options/workingOptions';

jest.mock('next/router', () => ({
  useRouter: () => ({
    query: { id: campaignStore().getState().campaign?.id },
    isReady: true,
    push: jest.fn(),
    replace: jest.fn(),
    pathname: '/gameplay/campaigns/[id]/options',
    asPath: '/gameplay/campaigns/x/options',
    events: { on: jest.fn(), off: jest.fn() },
  }),
}));

const live = (): ICampaign => campaignStore().getState().campaign!;
const fields = () =>
  allCampaignOptionSections(live().options).flatMap((s) => s.fields);
const changedIds = () =>
  fields()
    .filter((field) => !field.isDefault)
    .map((field) => field.id);

beforeEach(() => {
  window.localStorage.clear();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  campaignStore().getState().createCampaign('Options', 'mercenary');
});

afterEach(() => {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

/** The options the page offered before it listed the unavailable ones. */
const OFFERED =
  `payForSalaries salaryMultiplier payForMaintenance maintenanceCostMultiplier
combatMaintenanceCostMultiplier transitMaintenanceCostMultiplier maintenanceOnContract
maintenanceOffContract maintenanceInTransit checkMaintenance maintenanceCycleDays
useRoleBasedSalaries overheadPercent payForFood payForHousing useTaxes taxRate taxFrequency
useLoanSystem defaultLoanRate payForSecondaryRole useShareSystem sharesPercent payForRepairs
payForAmmunition acquisitionCostMultiplier mixedTechPartPriceMultiplier
cancelledOrderRefundMultiplier repairCostMultiplier
useAcquisitionSystem acquisitionTransitUnit planetAffectsParts clanPartsPenalty
noClanPartsFromInnerSphere clanPartsFromInnerSpherePenalty clanAcquisitionPenalty
innerSphereAcquisitionPenalty maxAcquisitions techLevel limitByYear allowClanEquipment
allowInnerSpherePurchases restockParts unitMarketMethod
unitMarketRarityModifier innerSphereUnitPriceMultiplier clanUnitPriceMultiplier
mixedTechUnitPriceMultiplier innerSpherePartPriceMultiplier clanPartPriceMultiplier
commonPartPriceMultiplier sellUnits sellParts usedPriceQualityA usedPriceQualityB
usedPriceQualityC usedPriceQualityD usedPriceQualityE usedPriceQualityF
damagedEquipmentMultiplier unrepairablePartsValueMultiplier scenarioXP killXPAward killsForXP
vocationalXP vocationalXPTargetNumber vocationalXPCheckFrequency xpCostMultiplier
healingRateMultiplier healingWaitingPeriod maxPatientsPerDoctor doctorsUseAdministration
tougherHealing useToughness useSupportEdge permanentInjuries taskXP nTasksXP adminXP adminXPPeriod missionFailXP
missionSuccessXP missionOutstandingXP awardVeterancyAbilities useAgingEffects
personnelMarketStyle useTurnover turnoverCheckFrequency turnoverFixedTargetNumber
turnoverPayoutMultiplier turnoverCommanderImmune automaticAwards useHRStrain useFactionModifiers useRecentPromotionModifier rankSystemCode
maxUnitsPerLance allowMixedFormations enforceFormationRules playWithoutQuirks useAtBScenarios
difficultyMultiplier useContractEvents usePrisonerEvents allowPilotCapture
trackFactionStanding regardChangeMultiplier contractMarketMethod useRandomEvents
useLifeEvents simulateGrayMonday enableDayReportNotifications`.split(/\s+/);

describe('the list of options', () => {
  it('loses none and doubles none', () => {
    const ids = fields().map((field) => field.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining(OFFERED));
    expect(ids.filter((id) => id.startsWith('autoAwardConfig-'))).toHaveLength(
      11,
    );
  });

  it('says what to do first for every option that needs another', () => {
    const waiting = fields().filter((field) => field.unavailable);
    expect(waiting.length).toBeGreaterThan(50);
    for (const { id, unavailable, waitsFor } of waiting)
      expect([id, unavailable, waitsFor.length > 0]).toEqual([
        id,
        expect.stringMatching(/^(Turn on|Turn off|Set) .+ first\.$/),
        true,
      ]);
  });

  it('marks as unavailable exactly what the short list leaves out', () => {
    const short = campaignOptionSections(live().options).flatMap((section) =>
      section.fields.map((field) => field.id),
    );
    expect(
      fields()
        .filter((field) => !field.unavailable)
        .map((field) => field.id),
    ).toEqual(short);
  });

  it('finds nothing changed in a new campaign', () => {
    expect(changedIds()).toEqual([]);
  });

  it('does not call an option changed that an older campaign never had', () => {
    const { useRecentPromotionModifier: _, ...older } = live().options;
    campaignStore().getState().updateCampaign({ options: older });
    const bonus = () =>
      fields().find(({ id }) => id === 'useRecentPromotionModifier');
    expect(bonus()).toMatchObject({ value: true, defaultValue: false });
    expect(changedIds()).toEqual([]);

    // Resetting leaves such a campaign as it was.
    resetCampaignOptions(fields().map((field) => field.id));
    expect(live().options).not.toHaveProperty('useRecentPromotionModifier');

    // Once the player sets it, it is like any other.
    changeCampaignOption('useRecentPromotionModifier', false);
    expect(changedIds()).toEqual([]);
    changeCampaignOption('useRecentPromotionModifier', true);
    expect(changedIds()).toEqual(['useRecentPromotionModifier']);
  });
});

describe('resetting through the store', () => {
  it('refuses an unavailable option with its sentence, and a guest', () => {
    const refused = {
      applied: false,
      reason: 'Turn on Salaries By Role first.',
    };
    expect(changeCampaignOption('taxRate', 5)).toEqual(refused);
    expect(resetCampaignOptions(['taxRate'])).toEqual(refused);
    expect(resetCampaignOptions(['nonsense'])).toMatchObject({
      applied: false,
    });
    campaignStore()
      .getState()
      .updateCampaign({ coopSession: createGuestCoopSession('s', 'ROOM') });
    expect(resetCampaignOptions(['salaryMultiplier'])).toEqual({
      applied: false,
      reason: 'Only the host can change the options.',
    });
  });

  it('resets everything, also what another option has put out of use', () => {
    const before = live().options;
    changeCampaignOption('useRoleBasedSalaries', true);
    changeCampaignOption('useTaxes', true);
    changeCampaignOption('taxRate', 25);
    changeCampaignOption('useTaxes', false);
    expect(resetCampaignOptions(fields().map((field) => field.id))).toEqual({
      applied: true,
    });
    expect(changedIds()).toEqual([]);
    expect(live().options.taxRate).toBe(before.taxRate);
  });
});

describe('the page', () => {
  const row = (id: string) => screen.queryByTestId(`option-${id}`);
  const section = (name: string) =>
    screen.getByTestId(`option-section-${name}`);
  const choose = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  /** A section has nothing on the page until it is opened. */
  const open = (title: string) => choose('Go To Section', title);
  const openAll = () => {
    // Found once: a search by label is slow in jsdom on a full page.
    const jump = screen.getByLabelText('Go To Section');
    for (const { title } of CAMPAIGN_OPTION_SECTIONS)
      fireEvent.change(jump, { target: { value: title } });
  };
  const confirm = () =>
    fireEvent.click(screen.getByTestId('confirm-reset-btn'));

  it('searches labels and descriptions and opens what matches', () => {
    render(<CampaignOptionsPage />);
    expect(section('healing')).not.toHaveAttribute('open');
    const search = screen.getByRole('textbox', { name: 'Search options' });
    fireEvent.change(search, { target: { value: 'wounded pilot' } });
    expect(row('healingRateMultiplier')).toBeInTheDocument();
    expect(row('salaryMultiplier')).toBeNull();
    expect(section('healing')).toHaveAttribute('open');
    fireEvent.change(search, { target: { value: 'zzzz' } });
    expect(screen.getByText('No Settings Match')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Clear Search And Filters' }),
    );
    expect(section('healing')).not.toHaveAttribute('open');
    open('Pay And Upkeep');
    expect(row('salaryMultiplier')).toBeInTheDocument();
  });

  it('says once what a run of options waits for, and leads there', () => {
    render(<CampaignOptionsPage />);
    open('Stock Levels');
    const line = screen.getByText('Turn on Restock Stores first.');
    for (const name of ['Stock Of Armor (%)', 'Stock Of Gyros (%)'])
      expect(
        screen.getByLabelText(name).getAttribute('aria-describedby'),
      ).toContain(line.id);
    // The switch is in Buying Parts, which is closed.
    expect(row('restockParts')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Go To Restock Stores' }),
    );
    expect(screen.getByLabelText('Restock Stores')).toHaveFocus();
  });

  it('leads to a switch that the search hides', () => {
    render(<CampaignOptionsPage />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Search options' }), {
      target: { value: 'spare' },
    });
    const go = screen.getAllByRole('button', { name: /^Go To / })[0];
    const label = go.textContent.replace('Go To ', '');
    fireEvent.click(go);
    expect(screen.getByLabelText(label)).toHaveFocus();
  });

  it('puts a section on the page only once it is opened', () => {
    render(<CampaignOptionsPage />);
    expect(row('salaryMultiplier')).toBeNull();
    expect(screen.queryByTestId('price-group-table')).toBeNull();
    open('Pay And Upkeep');
    expect(row('salaryMultiplier')).toBeInTheDocument();
    expect(row('healingRateMultiplier')).toBeNull();
  });

  it('opens a section from the list at the side and from the Select', () => {
    render(<CampaignOptionsPage />);
    const nav = screen.getByRole('navigation', { name: 'Sections' });
    fireEvent.click(within(nav).getByRole('button', { name: 'Healing' }));
    expect(section('healing')).toHaveAttribute('open');
    choose('Go To Section', 'Events');
    expect(section('events')).toHaveAttribute('open');
  });

  it('filters by technology and by units or equipment', () => {
    render(<CampaignOptionsPage />);
    choose('Technology', 'clan');
    expect(row('clanAcquisitionPenalty')).toBeInTheDocument();
    expect(row('innerSphereAcquisitionPenalty')).toBeNull();
    expect(row('payForSalaries')).toBeNull();
    choose('Technology', 'innerSphere');
    expect(row('innerSphereAcquisitionPenalty')).toBeInTheDocument();
    expect(row('clanAcquisitionPenalty')).toBeNull();
    choose('Technology', 'mixed');
    expect(row('mixedTechPartPriceMultiplier')).toBeInTheDocument();
    expect(row('clanAcquisitionPenalty')).toBeNull();
    choose('Technology', '');
    const prices = (name: string) =>
      screen.queryByRole('table', { name: `${name} Prices` });
    choose('Applies To', 'units');
    expect(prices('Units')).toBeInTheDocument();
    expect(prices('Equipment')).toBeNull();
    expect(row('sellUnits')).toBeInTheDocument();
    expect(row('sellParts')).toBeNull();
    choose('Applies To', 'equipment');
    expect(prices('Equipment')).toBeInTheDocument();
    expect(prices('Units')).toBeNull();
    expect(row('sellParts')).toBeInTheDocument();
    expect(row('sellUnits')).toBeNull();
  });

  it('counts changed settings and shows only those on request', () => {
    changeCampaignOption('salaryMultiplier', 2);
    changeCampaignOption('payForSecondaryRole', false);
    changeCampaignOption('scenarioXP', 7);
    const changed = changedIds();
    render(<CampaignOptionsPage />);
    expect(
      within(section('experience')).getByText('1 changed'),
    ).toBeInTheDocument();
    expect(within(section('healing')).queryByText(/changed/)).toBeNull();
    choose('Show', 'changed');
    expect(row('scenarioXP')).toHaveTextContent('Changed. Default:');
    expect(row('salaryMultiplier')).toBeInTheDocument();
    expect(row('payForSalaries')).toBeNull();
    expect(screen.queryByTestId('option-section-healing')).toBeNull();
    expect(screen.getAllByTestId(/^option-(?!section)/)).toHaveLength(
      changed.length,
    );
  });

  it('shows the group prices for the six main price fields', () => {
    render(<CampaignOptionsPage />);
    const table = () => screen.queryByTestId('price-group-table');
    open('Prices');
    expect(table()).toBeInTheDocument();
    expect(row('clanUnitPriceMultiplier')).toBeNull();
    const search = screen.getByRole('textbox', { name: 'Search options' });
    fireEvent.change(search, { target: { value: 'assault' } });
    expect(section('prices')).toHaveAttribute('open');
    expect(
      within(section('prices')).getByText("Assault 'Mechs"),
    ).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'wounded pilot' } });
    expect(table()).toBeNull();
    fireEvent.change(search, { target: { value: '' } });
    choose('Show', 'changed');
    expect(table()).toBeNull();
  });

  it('resets one option after asking', () => {
    changeCampaignOption('salaryMultiplier', 2);
    changeCampaignOption('scenarioXP', 7);
    render(<CampaignOptionsPage />);
    open('Healing');
    open('Pay And Upkeep');
    expect(
      screen.queryByRole('button', { name: 'Reset Healing Speed' }),
    ).toBeNull();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Reset Salary Multiplier',
        hidden: true,
      }),
    );
    expect(live().options.salaryMultiplier).toBe(2);
    confirm();
    expect(live().options.salaryMultiplier).toBe(1);
    expect(screen.getByLabelText('Salary Multiplier')).toHaveValue(1);
    expect(live().options.scenarioXP).toBe(7);
  });

  it('resets a section, and leaves the others', () => {
    changeCampaignOption('salaryMultiplier', 2);
    changeCampaignOption('scenarioXP', 7);
    changeCampaignOption('killXPAward', 9);
    render(<CampaignOptionsPage />);
    open('Experience');
    fireEvent.click(
      screen.getByRole('button', { name: 'Reset Experience', hidden: true }),
    );
    confirm();
    expect(changedIds()).toEqual(['salaryMultiplier']);
  });

  it('resets everything, group prices too', () => {
    changeCampaignOption('salaryMultiplier', 2);
    changeCampaignOption('clanUnitPriceMultiplier', 3);
    campaignStore()
      .getState()
      .updateCampaign({
        options: {
          ...live().options,
          priceGroups: { 'mech|clan': { multiplier: 2 } },
        },
      });
    render(<CampaignOptionsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Reset All' }));
    confirm();
    expect(changedIds()).toEqual([]);
    expect(live().options.priceGroups).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Reset All' })).toBeDisabled();
  });

  it('clears the group prices with the Prices section', () => {
    campaignStore()
      .getState()
      .updateCampaign({
        options: {
          ...live().options,
          priceGroups: { 'mech|clan': { multiplier: 2 } },
        },
      });
    changeCampaignOption('scenarioXP', 7);
    render(<CampaignOptionsPage />);
    expect(
      within(section('prices')).getByText('1 changed'),
    ).toBeInTheDocument();
    open('Prices');
    fireEvent.click(
      screen.getByRole('button', { name: 'Reset Prices', hidden: true }),
    );
    confirm();
    expect(live().options.priceGroups).toBeUndefined();
    expect(live().options.scenarioXP).toBe(7);
    expect(resetCampaignOptions([PRICE_GROUPS_RESET_ID])).toEqual({
      applied: true,
    });
  });

  it('asks for the backup of the own campaign, never as a guest', async () => {
    const before = global.fetch;
    const asked = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ backup: null }),
    });
    global.fetch = asked;
    const backupRequests = () =>
      asked.mock.calls.filter(([url]) => String(url).endsWith('/shared-log'));
    try {
      useCampaignPersistenceStore.setState({ dirty: false });
      const own = render(<CampaignOptionsPage />);
      await act(async () => undefined);
      expect(backupRequests()).toHaveLength(1);
      own.unmount();

      campaignStore()
        .getState()
        .updateCampaign({ coopSession: createGuestCoopSession('s', 'ROOM') });
      useCampaignPersistenceStore.setState({ dirty: false });
      render(<CampaignOptionsPage />);
      await act(async () => undefined);
      expect(backupRequests()).toHaveLength(1);
    } finally {
      global.fetch = before;
    }
  });

  it('lets a guest read everything and change nothing, and says why', () => {
    changeCampaignOption('salaryMultiplier', 2);
    campaignStore()
      .getState()
      .updateCampaign({ coopSession: createGuestCoopSession('s', 'ROOM') });
    render(<CampaignOptionsPage />);
    openAll();
    // Said once for the whole page.
    expect(
      screen.getByText('Only the host can change the options.'),
    ).toBeVisible();
    for (const control of screen
      .getByTestId('price-group-table')
      .querySelectorAll('input:not([type="search"]), select'))
      expect(control).toBeDisabled();
    const salary = within(row('salaryMultiplier')!).getByLabelText(
      'Salary Multiplier',
    );
    expect(salary).toHaveValue(2);
    expect(salary).toBeDisabled();
    for (const one of screen.getAllByTestId(/^option-(?!section)/))
      for (const control of one.querySelectorAll('input, select'))
        expect(control).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: /^Reset/, hidden: true }),
    ).toBeNull();
  });
});
