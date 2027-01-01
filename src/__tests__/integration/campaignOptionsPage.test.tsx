/**
 * The Campaign Options page: every option once, searched, filtered and reset
 * through the live store; a guest reads it and changes nothing.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import type { ICampaign, ICampaignOptions } from '@/types/campaign/Campaign';

import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { applyPreset, newCampaignOptions } from '@/lib/campaign/presetService';
import CampaignOptionsPage from '@/pages/gameplay/campaigns/[id]/options';
import { serveCampaign } from '@/stores/campaign/__tests__/fakeCampaignRecord.test-helpers';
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
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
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
let server: ReturnType<typeof serveCampaign>;

/** Time for the save, the request for the backup and one more. */
const settle = () =>
  act(async () => {
    for (let turn = 0; turn < 3; turn += 1)
      await new Promise((resolve) => setTimeout(resolve, 0));
  });

/** A guest reads the record of the host. */
function openAsGuest(): void {
  server.record = buildSerializedCampaign(live(), 'host', 1);
  campaignStore().setState({
    campaign: { ...live(), coopSession: createGuestCoopSession('s', 'ROOM') },
  });
}

const fields = () =>
  allCampaignOptionSections(live().options, newCampaignOptions(live())).flatMap(
    (s) => s.fields,
  );
const changedIds = () =>
  fields()
    .filter((field) => !field.isDefault)
    .map((field) => field.id);

const create = (preset: CampaignPreset) =>
  campaignStore()
    .getState()
    .createCampaign(
      'Options',
      'mercenary',
      applyPreset(preset, CampaignType.MERCENARY),
      { preset },
    );

beforeEach(() => {
  server = serveCampaign();
  window.localStorage.clear();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  create(CampaignPreset.CUSTOM);
});

afterEach(async () => {
  // What the page asked for is answered here, inside the test that opened it.
  await settle();
  const { saveState } = useCampaignPersistenceStore.getState();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  jest.restoreAllMocks();
  expect(['idle', 'saved']).toContain(saveState);
});

/** The options the page offered before it listed the unavailable ones. */
const OFFERED =
  `payForSalaries salaryMultiplier payForMaintenance maintenanceCostMultiplier
combatMaintenanceCostMultiplier transitMaintenanceCostMultiplier maintenanceOnContract
maintenanceOffContract maintenanceInTransit checkMaintenance maintenanceCycleDays
useRoleBasedSalaries overheadPercent payForFood payForHousing useTaxes taxRate taxFrequency
useLoanSystem defaultLoanRate loanLimits payForSecondaryRole useShareSystem sharesPercent payForRepairs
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

  it('marks what an older campaign has otherwise, and keeps it until reset', () => {
    // Made before the preset and this option were stored.
    const { useRecentPromotionModifier: _, ...older } = live().options;
    campaignStore()
      .getState()
      .updateCampaign({ options: older, activePreset: undefined });
    const id = 'useRecentPromotionModifier';
    expect(fields().find((field) => field.id === id)).toMatchObject({
      value: true,
      defaultValue: false,
    });
    expect(changedIds()).toEqual([id]);

    // Another change writes nothing about it.
    changeCampaignOption('scenarioXP', 7);
    resetCampaignOptions(['scenarioXP']);
    expect(live().options).not.toHaveProperty(id);

    resetCampaignOptions([id]);
    expect(live().options.useRecentPromotionModifier).toBe(false);
    expect(changedIds()).toEqual([]);
  });

  // What the game does in a campaign that never saved the option.
  it.each([
    ['randomUnitQuality', false],
    ['clanPartsPenalty', false],
    ['taskXP', 0],
    ['nTasksXP', 1],
    ['adminXPPeriod', 1],
    ['missionFailXP', 0],
    ['missionSuccessXP', 0],
    ['missionOutstandingXP', 0],
  ])('shows and marks what a missing %s does', (id, value) => {
    const { [id]: _, ...older } = live().options as unknown as Record<
      string,
      unknown
    >;
    campaignStore()
      .getState()
      .updateCampaign({ options: older as unknown as ICampaignOptions });
    expect(fields().find((field) => field.id === id)).toMatchObject({ value });
    expect(changedIds()).toEqual([id]);
  });

  it.each([CampaignPreset.STANDARD, CampaignPreset.CASUAL])(
    'finds nothing changed in a new %s campaign',
    (preset) => {
      create(preset);
      expect(changedIds()).toEqual([]);
      // The same options are changes for a campaign without a preset.
      campaignStore().getState().updateCampaign({ activePreset: undefined });
      expect(changedIds()).not.toEqual([]);
    },
  );
});

describe('resetting through the store', () => {
  it('refuses to change an unavailable option, an unknown one and a guest', () => {
    expect(changeCampaignOption('taxRate', 5)).toEqual({
      applied: false,
      reason: 'Turn on Salaries By Role first.',
    });
    expect(resetCampaignOptions(['nonsense'])).toMatchObject({
      applied: false,
    });
    openAsGuest();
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
  const filters = () =>
    fireEvent.click(screen.getByRole('button', { name: /^Filters/ }));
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
    expect(screen.queryByLabelText('Technology')).toBeNull();
    filters();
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
    // Folded, the button still says that a filter is set.
    filters();
    expect(screen.queryByLabelText('Applies To')).toBeNull();
    expect(screen.getByRole('button', { name: /^Filters/ })).toHaveTextContent(
      '1',
    );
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
    filters();
    choose('Show', 'changed');
    expect(row('scenarioXP')).toHaveTextContent('Changed. New campaign:');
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
    filters();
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
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Salary Multiplier2 → 1');
    expect(dialog).toHaveTextContent('Group Prices1 set → None');
    confirm();
    expect(changedIds()).toEqual([]);
    expect(live().options.priceGroups).toBeUndefined();
    expect(screen.queryByRole('button', { name: 'Reset All' })).toBeNull();
    expect(
      screen.getByText('Every setting is as in a new Custom campaign.'),
    ).toBeInTheDocument();
  });

  it('counts and resets the whole campaign, whatever the page shows', () => {
    changeCampaignOption('salaryMultiplier', 2);
    changeCampaignOption('scenarioXP', 7);
    render(<CampaignOptionsPage />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Search options' }), {
      target: { value: 'wounded pilot' },
    });
    filters();
    choose('Applies To', 'units');
    expect(row('salaryMultiplier')).toBeNull();
    expect(
      screen.getByText('2 changed, compared with a new Custom campaign.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reset All' }));
    expect(
      within(screen.getByRole('dialog')).getAllByRole('checkbox'),
    ).toHaveLength(2);
    confirm();
    expect(changedIds()).toEqual([]);
  });

  it('keeps an unticked setting, and everything after Cancel', () => {
    changeCampaignOption('salaryMultiplier', 2);
    changeCampaignOption('scenarioXP', 7);
    const before = live().options;
    render(<CampaignOptionsPage />);
    const ask = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reset All' }));
      return within(screen.getByRole('dialog'));
    };
    fireEvent.click(ask().getByRole('button', { name: 'Cancel' }));
    expect(live().options).toBe(before);
    const lines = ask().getAllByRole('checkbox');
    expect(lines).toHaveLength(2);
    for (const line of lines) fireEvent.click(line);
    expect(screen.getByTestId('confirm-reset-btn')).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /^Salary/ }));
    expect(screen.getByTestId('confirm-reset-btn')).toHaveTextContent(
      'Reset 1 Setting',
    );
    confirm();
    expect(live().options.salaryMultiplier).toBe(1);
    expect(live().options.scenarioXP).toBe(7);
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
    const backupRequests = () =>
      jest
        .mocked(global.fetch)
        .mock.calls.filter(([url]) => String(url).endsWith('/shared-log'));
    useCampaignPersistenceStore.setState({ dirty: false });
    const own = render(<CampaignOptionsPage />);
    await settle();
    expect(backupRequests()).toHaveLength(1);
    own.unmount();

    openAsGuest();
    useCampaignPersistenceStore.setState({ dirty: false });
    render(<CampaignOptionsPage />);
    await settle();
    expect(live().coopSession?.mode).toBe('guest');
    expect(backupRequests()).toHaveLength(1);
  });

  it('lets a guest read everything and change nothing, and says why', () => {
    changeCampaignOption('salaryMultiplier', 2);
    openAsGuest();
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
