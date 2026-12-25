/**
 * Browser-side oracle for the private campaign loop. Observe only the public
 * response delivered to this player. No app imports, local store seeding or
 * simulation shortcuts.
 */
import {
  expect,
  type Locator,
  type Page,
  type Response,
} from '@playwright/test';

import { plotGroundRoute } from './interactiveQuickSkirmish';
import {
  aimWheelIfTarget,
  battleAdvance,
  openBattleDetails,
} from './sharedBattle';

type Amounts = Record<string, number>;
interface ICondition {
  combatReady: boolean;
  currentArmorPerLocation: Amounts;
  currentStructurePerLocation: Amounts;
  ammoRemaining: Amounts;
  heatEnd: number;
  lastCombatOutcomeId: string | null;
}
interface ISeat {
  unit: { unitId: string; pilotId: string; unitName: string };
  status: string;
  condition?: ICondition;
  limits?: {
    maxArmorPerLocation: Amounts;
    maxStructurePerLocation: Amounts;
    maxAmmoPerBin: Amounts;
  };
}
interface IReceipt {
  campaignId: string;
  matchId: string;
  payment: number;
  salvageValue: number;
  pilotIds: string[];
  unitIds: string[];
  repairTickets: number;
}
interface IRules {
  values: { rangedPenaltyPerWound: number; hullDownCover: string };
}
export interface IDesk {
  campaignId: string;
  name: string;
  currentDate: string;
  recovery?: {
    id: string;
    kind: string;
    pilotId?: string;
    unitId?: string;
    title: string;
    details: string[];
    training?: { skill: string; xpCost: number };
    cost: number;
    days: number;
    endsOn: string;
    upkeep: number;
    balanceAfter: number;
    blocked?: string;
  }[];
  head: { kind: string };
  units: ISeat[];
  pilots: {
    pilotId: string;
    pilotName: string;
    status: string;
    wounds: number;
    xp: number;
    campaignXpEarned: number;
    campaignMissions: number;
    assignedUnitId?: string;
  }[];
  balance: number;
  offers: { id: string; name: string }[];
  missions: { gameSessionId?: string; result: string }[];
  operation: { kind: string; matchId?: string } | null;
  receipts: IReceipt[];
  salvage: Record<
    string,
    { totalValueMercenary: number; exchangePaid?: number }
  >;
  repairs: {
    ticketId: string;
    unitId: string;
    matchId: string;
    kind: string;
    location?: string;
    ammoBinId?: string;
    pointsToRestore?: number;
  }[];
  transactions: unknown[];
  unitMarket?: {
    offers: {
      id: string;
      unitId: string;
      unitName: string;
      marketType: string;
      baseCost: number;
      pricePercent: number;
    }[];
    onTheWay: { unitId: string; unitName: string; arrivesOn: string }[];
  };
  rules: { recorded: IRules };
}
export function pilotOf(desk: IDesk, pilotId: string): IDesk['pilots'][number] {
  const pilot = desk.pilots.find((row) => row.pilotId === pilotId);
  expect(pilot, 'roster pilot ' + pilotId).toBeDefined();
  return pilot!;
}

export interface IBattle {
  playerAdapted: {
    id: string;
    heatSinks: number;
    heatSinkType: string;
    weapons: { ammoWeaponType: string; location: string }[];
    criticalSlotManifest: Record<
      string,
      { slotIndex: number; componentType: string }[]
    >;
  }[];
  expectedEvents: number;
  activeUnitId: string | null;
  session: {
    id: string;
    config: { campaignId: string; houseRules: IRules };
    events: { type: string }[];
    currentState: {
      turn: number;
      phase: string;
      status: string;
      units: Record<
        string,
        { side: string; position: { q: number; r: number } }
      >;
    };
    units: {
      id: string;
      name: string;
      unitRef: string;
      customUnitDefinition?: { id: string; model: string };
      pilotRef?: string;
      campaignCondition?: {
        armor: Amounts;
        structure: Amounts;
        ammo: Amounts;
        heat: number;
        pilotWounds: number;
      };
    }[];
  };
  receipt?: IReceipt;
}
type DeskRequest =
  | 'Desk'
  | 'Prepare'
  | 'Cancel'
  | 'SetHouseRules'
  | 'Recover'
  | 'Buy'
  | 'AssignPilot';
type BattleRequest =
  | 'Battle'
  | 'Launch'
  | 'StepOpponent'
  | 'Action'
  | 'Simulate';
type RequestKind = DeskRequest | BattleRequest | 'Apply' | 'Create';
type Reply<Kind extends RequestKind, Status extends number> = Status extends 200
  ? Kind extends DeskRequest
    ? { desk: IDesk }
    : Kind extends BattleRequest
      ? { battle: IBattle }
      : Kind extends 'Apply'
        ? { receipt: IReceipt }
        : { campaignId: string }
  : { code?: string; error: string };
export const button = (page: Page, name: string): Locator =>
  page.getByRole('button', { name, exact: true });
export const summary = (page: Page, name: string): Locator =>
  page.getByRole('region', { name, exact: true });
export const changedRules = {
  rangedPenaltyPerWound: 0,
  hullDownCover: 'stack',
};

function isResponse(response: Response, kind: string) {
  const request = response.request();
  if (!/^\/api\/campaigns\/[^/]+\/solo$/.test(new URL(response.url()).pathname))
    return false;
  if (request.method() === 'GET')
    return (
      kind ===
      (new URL(response.url()).searchParams.has('matchId') ? 'Battle' : 'Desk')
    );
  return request.method() === 'POST' && request.postDataJSON().kind === kind;
}

export async function after<
  Kind extends RequestKind,
  Status extends number = 200,
>(
  page: Page,
  kind: Kind,
  act: () => Promise<unknown>,
  status?: Status,
): Promise<Reply<Kind, Status>> {
  const [response] = await Promise.all([
    page.waitForResponse((r) => isResponse(r, kind), { timeout: 60_000 }),
    act(),
  ]);
  expect(response.status(), kind + ' response').toBe(status ?? 200);
  expect(response.headers()['cache-control']).toContain('no-store');
  const data = await response.json();
  expect(
    JSON.stringify(data).match(
      /"(seed|diceState|unitManifest|commands|opponentAdapted|credential|rolls)":/g,
    ),
  ).toBeNull();
  return data as Reply<Kind, Status>;
}

export function command<Kind extends RequestKind, Status extends number = 200>(
  page: Page,
  kind: Kind,
  label: string,
  status?: Status,
): Promise<Reply<Kind, Status>> {
  return after(page, kind, () => button(page, label).click(), status);
}

export async function createCompany(
  page: Page,
  preset: 'standard' | 'casual' = 'standard',
): Promise<IDesk> {
  await page.goto('/gameplay/campaigns/create', {
    waitUntil: 'domcontentloaded',
    timeout: 90_000,
  });
  await page.getByTestId('campaign-name-input').fill('Frost Valley Company');
  await page.getByTestId('solo-battles-toggle').check();
  const next = page.getByTestId('wizard-next-btn');
  await next.click();
  await next.click();
  await page.getByTestId(`template-${preset}`).click();
  await page.getByRole('radio', { name: '0', exact: true }).check();
  await page.getByRole('radio', { name: 'Stack', exact: true }).check();
  await page.getByRole('textbox', { name: 'Preset Name' }).fill('Valley rules');
  await button(page, 'Save as Preset').click();
  await next.click();
  await button(page, 'Add stock template Atlas AS7-D').click();
  await button(page, 'Add stock template Hunchback HBK-4G').click();
  for (let i = 0; i < 3; i++) await page.getByTestId('add-pilot-btn').click();
  const seats = page.getByRole('combobox', { name: /Assign pilot to/ });
  await seats.nth(0).selectOption({ index: 2 });
  await seats.nth(1).selectOption({ index: 1 });
  await next.click();
  await expect(summary(page, 'Solo Battle Rules')).toContainText('Stack');
  const { desk } = await after(page, 'Desk', () =>
    after(page, 'Create', () => page.getByTestId('wizard-submit-btn').click()),
  );
  expect(desk.head.kind).toBe('head');
  expect(desk.units.map((u) => u.unit.pilotId)).toEqual([
    desk.pilots[1].pilotId,
    desk.pilots[0].pilotId,
  ]);
  expect(desk.pilots[2].assignedUnitId).toBeUndefined();
  await expect(summary(page, 'Roster and Readiness')).toContainText(
    'MechWarrior 3',
  );
  return desk;
}

export async function openCompany(
  page: Page,
  campaignId: string,
): Promise<IDesk> {
  await page.goto('/gameplay/campaigns', {
    waitUntil: 'domcontentloaded',
    timeout: 90_000,
  });
  const { desk } = await after(page, 'Desk', () =>
    page.getByTestId('campaign-card-' + campaignId).click(),
  );
  await expect(summary(page, 'Roster and Readiness')).toBeVisible();
  expect(desk.campaignId).toBe(campaignId);
  return desk;
}

export async function stage(
  page: Page,
  desk: IDesk,
  unitId: string,
): Promise<IDesk> {
  const form = page.getByTestId('solo-deploy-form');
  await form.getByRole('radio').first().check();
  await form
    .getByRole('combobox', { name: 'Force', exact: true })
    .selectOption({ index: 0 });
  for (const { unit, status } of desk.units) {
    const choice = page.getByTestId('solo-deploy-unit-' + unit.unitId);
    if (status === 'blocked') {
      await expect(choice).toBeDisabled();
      continue;
    }
    await choice.setChecked(unit.unitId === unitId);
  }
  await form
    .getByRole('combobox', { name: 'Opponent' })
    .selectOption('locust-lct-1v');
  await form.getByRole('spinbutton', { name: 'Map Radius (Hexes)' }).fill('4');
  await form.getByRole('spinbutton', { name: 'Turn Limit' }).fill('3');
  const prepared = await command(page, 'Prepare', 'Review Deployment');
  expect(prepared.desk.operation?.kind).toBe('review');
  await expect(
    page.getByRole('list', { name: 'Your Lineup' }).getByRole('listitem'),
  ).toHaveCount(1);
  await expect(summary(page, 'Rules for This Battle')).toContainText(
    desk.rules.recorded.values.hullDownCover === 'stack'
      ? 'Stack'
      : 'Using defaults',
  );
  return prepared.desk;
}

export async function launch(page: Page): Promise<IBattle> {
  const { battle } = await command(page, 'Launch', 'Launch Battle');
  await expect(page.getByTestId('solo-battle-board')).toBeVisible();
  await expect(page).toHaveURL(/\?matchId=/);
  expect(battle.session.units).toHaveLength(2);
  expect(battle.session.currentState).toMatchObject({ sequencedTurns: true });
  expect(battle.session.events[0]).toMatchObject({
    payload: { replayFidelityVersion: 4, turnSequence: 'alternating' },
  });
  return battle;
}

/**
 * The walkable neighbour hex nearest to the enemy. The step also turns the unit
 * towards it, so its weapons bear in the attack phase.
 */
async function stepTowardsEnemy(
  page: Page,
  unitId: string,
  units: IBattle['session']['currentState']['units'],
): Promise<string> {
  const own = units[unitId].position;
  const enemy = Object.values(units).find(({ side }) => side !== 'player')!;
  const steps = [
    [0, -1],
    [1, -1],
    [1, 0],
    [0, 1],
    [-1, 1],
    [-1, 0],
  ]
    .map(([dq, dr]) => {
      const q = own.q + dq;
      const r = own.r + dr;
      const [x, y] = [q - enemy.position.q, r - enemy.position.r];
      const distance = Math.max(Math.abs(x), Math.abs(y), Math.abs(x + y));
      return { id: `hex-${q}-${r}`, distance };
    })
    .sort((a, b) => a.distance - b.distance);
  const walkable = page.locator(
    '[data-reachable="true"][data-movement-option-costs*="walk:"]',
  );
  await expect(walkable.first()).toBeAttached();
  const ids = await walkable.evaluateAll((cells) =>
    cells.map((cell) => cell.getAttribute('data-testid')),
  );
  const step = steps.find(({ id }) => ids.includes(id));
  expect(step, 'a neighbour hex to walk to').toBeDefined();
  return step!.id;
}

export async function playManually(
  page: Page,
  opening: IBattle,
): Promise<IBattle> {
  let moved = false;
  let opponent = false;
  let fired = false;
  let current = opening;
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  const board = page.getByTestId('solo-battle-board');
  await expect(board.getByTestId('compact-battle')).toBeVisible();
  for (let step = 0; step < 40 && !(moved && opponent && fired); step++) {
    await expect(board).toHaveAttribute('aria-busy', 'false');
    const { activeUnitId, session } = current;
    const { phase, units } = session.currentState;
    const own = activeUnitId && units[activeUnitId]?.side === 'player';
    let commandButton: Locator;
    let kind: 'Action' | 'StepOpponent' = 'Action';
    let shot = false;
    if (own && phase === 'movement') {
      await expect(board.getByTestId('firing-arc-overlay')).toBeVisible();
      await plotGroundRoute(
        page,
        'mouse',
        await stepTowardsEnemy(page, activeUnitId!, units),
      );
      await page.getByTestId('compact-orders').click();
      await page.getByTestId('budget-option-walk').click();
      await expect(page.getByTestId('waypoint-route-total')).toBeVisible();
      commandButton = page.getByTestId('movement-lock-in-btn');
      moved = true;
    } else if (own && phase === 'weapon_attack') {
      const aim = await aimWheelIfTarget(page);
      // An enemy behind the unit is out of reach; shoot in a later turn.
      commandButton = aim?.fire ?? button(page, 'Hold Fire');
      fired ||= aim !== null;
      shot = aim !== null;
    } else if (own) {
      await page.getByTestId('compact-orders').click();
      commandButton = button(page, 'Pass Activation');
    } else if (activeUnitId) {
      commandButton = button(page, 'Resolve Enemy Activation');
      kind = 'StepOpponent';
      opponent = true;
    } else {
      const advance = battleAdvance(page);
      const choose = button(page, 'Go first');
      const enemyChoice = button(page, 'Resolve enemy choice');
      await expect(advance.or(choose).or(enemyChoice)).toBeVisible();
      if (await enemyChoice.isVisible()) {
        commandButton = enemyChoice;
        kind = 'StepOpponent';
      } else commandButton = (await choose.isVisible()) ? choose : advance;
    }
    await expect(commandButton).toBeEnabled();
    const label = await commandButton.innerText();
    const { battle } = await after(page, kind, () => commandButton.click());
    expect(battle.expectedEvents).toBeGreaterThan(current.expectedEvents);
    if (label === 'Roll Initiative') {
      expect(
        battle.session.events.filter((e) => e.type === 'initiative_rolled'),
      ).toHaveLength(battle.session.currentState.turn);
      expect(battle.session.currentState).not.toHaveProperty('firstMover');
    }
    if (own && phase === 'movement') {
      await expect(
        board.locator(
          '[data-testid="movement-arrow"][data-state="locked"][data-mode="walk"]',
        ),
      ).toHaveCount(1);
    }
    if (label === 'Lock Movement')
      await expect(board.getByTestId('movement-arrow')).toHaveCount(0);
    if (shot) {
      const added = battle.session.events
        .slice(current.session.events.length)
        .map(({ type }) => type);
      expect(added).toContain('attack_declared');
      // Shots land together, once everyone has declared theirs.
      if (battle.activeUnitId && battle.session.currentState.phase === phase)
        expect(added).not.toContain('attack_resolved');
    }
    current = battle;
  }
  await page.setViewportSize(size);
  expect({ moved, opponent, fired }).toEqual({
    moved: true,
    opponent: true,
    fired: true,
  });
  return current;
}

export async function reviewReplay(page: Page, battle: IBattle): Promise<void> {
  const cursor = page.getByTestId('solo-review-event-cursor');
  await expect(
    page.getByRole('heading', { name: 'Battle Complete' }),
  ).toBeVisible();
  const length = battle.session.events.length;
  await expect(cursor).toContainText('Event 1 of ' + length);
  await button(page, 'Next Event').click();
  await expect(cursor).toContainText('Event 2 of ' + length);
  await button(page, 'Last Event').click();
  await expect(cursor).toContainText('Event ' + length + ' of ' + length);
  await expect(button(page, 'Last Event')).toBeDisabled();
  await expect(page.getByTestId('solo-review-rules')).toContainText(
    battle.session.config.houseRules.values.hullDownCover === 'stack'
      ? 'Stack'
      : 'Using defaults',
  );
}

export async function finish(page: Page): Promise<IBattle> {
  await openBattleDetails(page, 'Campaign');
  await button(page, 'Finish with AI').click();
  const { battle } = await command(page, 'Simulate', 'Confirm Finish with AI');
  await reviewReplay(page, battle);
  return battle;
}

export async function checkNarrowReview(page: Page): Promise<void> {
  const size = page.viewportSize()!;
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBe(390);
    // Every figure is in sight: nothing has to scroll sideways.
    for (const name of ['Unit Results', 'Recorded Unit State']) {
      const table = page.getByRole('table', { name, exact: true });
      await expect(table).toBeVisible();
      expect(
        await table.evaluate(
          ({ parentElement: box }) => box!.scrollWidth - box!.clientWidth,
        ),
      ).toBe(0);
    }
  } finally {
    await page.setViewportSize(size);
  }
}

export function checkOpening(
  desk: IDesk,
  unitId: string,
  battle: IBattle,
): void {
  const { unit, condition } = desk.units.find(
    (row) => row.unit.unitId === unitId,
  )!;
  const pilot = desk.pilots.find((p) => p.pilotId === unit.pilotId)!;
  const deployed = battle.session.units.find(
    (row) => row.pilotRef === unit.pilotId,
  )!;
  expect(deployed.campaignCondition?.pilotWounds).toBe(pilot.wounds);
  if (condition)
    expect(deployed.campaignCondition).toMatchObject({
      armor: condition.currentArmorPerLocation,
      structure: condition.currentStructurePerLocation,
      ammo: condition.ammoRemaining,
      heat: condition.heatEnd,
    });
}

export async function resetRules(page: Page): Promise<IDesk> {
  await button(page, 'Edit Battle Rules').click();
  await button(page, 'Reset All Choices').click();
  await button(page, 'Reset All').click();
  await expect(
    page
      .getByTestId('battle-rules-editor')
      .getByRole('heading', { name: 'Battle Rules', exact: true }),
  ).toBeFocused();
  await button(page, 'Review Rule Changes').click();
  const { desk } = await command(page, 'SetHouseRules', 'Save Battle Rules');
  expect(desk.rules.recorded.values).toMatchObject({
    rangedPenaltyPerWound: 1,
    hullDownCover: 'replace',
  });
  await expect(summary(page, 'Saved Rules for Future Battles')).toContainText(
    'Using defaults',
  );
  return desk;
}
