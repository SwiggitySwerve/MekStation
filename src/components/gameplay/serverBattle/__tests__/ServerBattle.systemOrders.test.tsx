/**
 * Clear Turret Jam and Stealth Armor beside the unit in a campaign battle and
 * in an online one: shown only while allowed, asked about, then proposed.
 */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import type { ICampaignBattle } from '@/lib/campaign/battle/campaignBattle';

import { NetworkedGameSurface } from '@/components/multiplayer/NetworkedGameSurface';
import {
  toMoveOf,
  tunnelBattle,
} from '@/engine/__tests__/tunnelBattle.test-helpers';
import {
  opponentId,
  playerId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import {
  ammunitionBattle,
  blindTankBattle,
  boosterBattle,
  enemyStealthBattle,
  flyingSquadBattle,
  jammedGunBattle,
  jammedTankBattle,
  meleeAmmunitionBattle,
  quadVeeBattle,
  shootingAmmunitionBattle,
  stealthBattle,
  tankBattle,
  vtolBattle,
} from '@/lib/campaign/battle/__tests__/systemOrders.test-helpers';
import { campaignActivation } from '@/lib/campaign/battle/campaignAction';
import { resolveCampaignAction } from '@/lib/campaign/battle/campaignBattle';
import { soloPlayerView } from '@/lib/campaign/battle/soloPlayerView';
import { GameSide } from '@/types/gameplay';

import { SoloBattleBoard } from '../../soloBattle/SoloBattleBoard';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const JAM = { name: 'Clear Turret Jam' };
const STEALTH = { name: /^Stealth Armor/ };
const clear = { kind: 'ClearTurretJam', unitId: playerId };
const off = { kind: 'SwitchStealthArmor', unitId: playerId, on: false };

const BOOST = { name: 'Activate Supercharger' };
const boost = {
  kind: 'ActivateMovementEnhancement',
  unitId: playerId,
  enhancement: 'Supercharger',
} as const;

const NO_SIGHT = 'No line of sight to that target.';

const onAction = jest.fn();
const Campaign = ({
  battle,
  busy = false,
}: {
  readonly battle: ICampaignBattle;
  readonly busy?: boolean;
}) => (
  <SoloBattleBoard
    {...soloPlayerView(battle)}
    busy={busy}
    onAction={onAction}
    onSimulate={jest.fn()}
    onOpponent={jest.fn()}
  />
);
const corner = () => within(screen.getByTestId('compact-unit-controls'));

/** Press the button, read the question, and confirm it; `meanwhile` runs
 * while the question is open. */
async function give(
  label: string,
  detail: string,
  meanwhile?: () => Promise<void>,
) {
  await userEvent.click(corner().getByRole('button', { name: label }));
  const question = corner().getByRole('group', { name: `${label}?` });
  expect(question).toBeVisible();
  expect(question).toHaveTextContent(detail);
  expect(onAction).not.toHaveBeenCalled();
  await meanwhile?.();
  await userEvent.click(
    within(question).getByRole('button', { name: `Confirm ${label}` }),
  );
}

beforeEach(() => onAction.mockClear());

describe('a campaign battle', () => {
  it('proposes clearing a jammed turret, and then takes the button away', async () => {
    const battle = await jammedTankBattle();
    const view = render(<Campaign battle={battle} />);
    await give('Clear Turret Jam', 'This unit fires no weapons this round.');
    expect(onAction.mock.calls).toEqual([[clear]]);
    view.rerender(<Campaign battle={resolveCampaignAction(battle, clear)} />);
    expect(screen.queryByRole('button', JAM)).toBeNull();
  });

  it('proposes clearing a jammed gun, and then takes the button away', async () => {
    const [battle, weaponId] = await jammedGunBattle();
    const gun = battle.session.units
      .flatMap(({ vehicleInit }) =>
        Object.values(
          vehicleInit?.criticalAvailability?.weaponsByLocation ?? {},
        ).flatMap((guns) => guns ?? []),
      )
      .find(({ id }) => id === weaponId);
    const label = `Clear ${gun?.name} Jam`;
    const clearGun = { kind: 'ClearWeaponJam', unitId: playerId, weaponId };
    const view = render(<Campaign battle={battle} />);
    await give(label, 'This unit fires no weapons this round.');
    expect(onAction.mock.calls).toEqual([[clearGun]]);
    view.rerender(
      <Campaign battle={resolveCampaignAction(battle, clearGun)} />,
    );
    expect(screen.queryByRole('button', { name: label })).toBeNull();
  });

  it('proposes landing a flying squad, and then offers to take off', async () => {
    const battle = flyingSquadBattle();
    const descend = {
      kind: 'ChangeAltitude',
      unitId: playerId,
      direction: 'down',
    } as const;
    const view = render(<Campaign battle={battle} />);
    expect(screen.queryByRole('button', { name: 'Climb' })).toBeNull();
    await userEvent.click(corner().getByRole('button', { name: 'Descend' }));
    expect(onAction.mock.calls).toEqual([[descend]]);
    view.rerender(<Campaign battle={resolveCampaignAction(battle, descend)} />);
    expect(corner().getByRole('button', { name: 'Climb' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Descend' })).toBeNull();
  });

  it('proposes switching stealth armor off, keeping the question open over the map, and then offers it on', async () => {
    const battle = stealthBattle();
    const view = render(<Campaign battle={battle} />);
    await give('Stealth Armor Off', 'Takes effect next round.', async () => {
      await userEvent.hover(screen.getByTestId('hex-1-0'));
      await userEvent.hover(screen.getByTestId('hex-1-1'));
      expect(
        corner().getByRole('group', { name: 'Stealth Armor Off?' }),
      ).toBeVisible();
    });
    expect(onAction.mock.calls).toEqual([[off]]);
    view.rerender(<Campaign battle={resolveCampaignAction(battle, off)} />);
    expect(corner().getByRole('button', STEALTH)).toHaveTextContent(
      'Stealth Armor On',
    );
    view.rerender(<Campaign battle={battle} busy />);
    expect(corner().getByRole('button', STEALTH)).toBeDisabled();
  });

  it('proposes the other mode of a QuadVee, and then offers the way back', async () => {
    const battle = quadVeeBattle();
    const order = {
      kind: 'UnitOrder',
      unitId: playerId,
      order: 'vehicle-mode',
    };
    const view = render(<Campaign battle={battle} />);
    expect(corner().queryByRole('button', { name: 'Mek Mode' })).toBeNull();
    await userEvent.click(
      corner().getByRole('button', { name: 'Vehicle Mode' }),
    );
    expect(onAction.mock.calls).toEqual([[order]]);
    view.rerender(<Campaign battle={resolveCampaignAction(battle, order)} />);
    expect(corner().getByRole('button', { name: 'Mek Mode' })).toBeVisible();
    expect(corner().queryByRole('button', { name: 'Vehicle Mode' })).toBeNull();
  });

  it('proposes a supercharger, and then takes the button away', async () => {
    const battle = boosterBattle();
    const view = render(<Campaign battle={battle} />);
    await userEvent.click(corner().getByRole('button', BOOST));
    expect(onAction.mock.calls).toEqual([[boost]]);
    view.rerender(<Campaign battle={resolveCampaignAction(battle, boost)} />);
    expect(screen.queryByRole('button', BOOST)).toBeNull();
  });

  it('offers a tank whose turret turns freely no system order, and proposes spotting the chosen enemy', async () => {
    const battle = tankBattle();
    const spot = { name: 'Request Spot' };
    const view = render(<Campaign battle={battle} />);
    expect(screen.getByTestId('compact-unit-controls')).toBeVisible();
    expect(screen.queryByRole('button', JAM)).toBeNull();
    expect(screen.queryByRole('button', STEALTH)).toBeNull();
    expect(corner().queryByRole('button', spot)).toBeNull();
    // An enemy is chosen once the turret is locked.
    await userEvent.click(screen.getByTestId('lock-facing'));
    await userEvent.click(screen.getByTestId(`unit-token-${opponentId}`));
    await userEvent.click(corner().getByRole('button', spot));
    const order = {
      kind: 'RequestSpot',
      unitId: playerId,
      targetId: opponentId,
    } as const;
    expect(onAction.mock.calls).toEqual([[order]]);
    const spotted = resolveCampaignAction(battle, order);
    expect(campaignActivation(spotted.session)).toBe(playerId);
    view.rerender(<Campaign battle={spotted} />);
    expect(corner().queryByRole('button', spot)).toBeNull();
  });

  it('says at the unit why the chosen enemy cannot be spotted', async () => {
    const battle = blindTankBattle();
    const spot = { name: 'Request Spot' };
    render(<Campaign battle={battle} />);
    expect(corner().queryByRole('button', spot)).toBeNull();
    await userEvent.click(screen.getByTestId('lock-facing'));
    await userEvent.click(screen.getByTestId(`unit-token-${opponentId}`));
    expect(corner().getByRole('button', spot)).toBeDisabled();
    // A picture, without its words.
    expect(corner().getByRole('button', spot).textContent).toBe('');
    expect(corner().getByText(NO_SIGHT)).not.toHaveClass('sr-only');
    const order = {
      kind: 'RequestSpot',
      unitId: playerId,
      targetId: opponentId,
    };
    expect(() => resolveCampaignAction(battle, order)).toThrow(NO_SIGHT);
  });

  it('opens the ammunition of a moving Atlas from one button, and asks there', async () => {
    render(<Campaign battle={ammunitionBattle()} />);
    const label = 'Dump Ammunition (AC/20, Right Torso, 5 rounds)';
    const bins = () => corner().getAllByRole('button', { name: /^Dump/ });
    expect(bins().length).toBeGreaterThan(1);
    for (const bin of bins()) expect(bin).not.toBeVisible();
    // The bins stand only there, not in the panel of the speeds as well.
    expect(screen.getAllByRole('button', { name: /^Dump/ })).toEqual(bins());
    await userEvent.click(corner().getByTitle('Dump Ammunition'));
    for (const bin of bins()) expect(bin).toBeVisible();
    await userEvent.click(corner().getAllByRole('button', { name: label })[0]);
    const question = corner().getByRole('group', { name: `${label}?` });
    await userEvent.hover(screen.getByTestId('hex-1-1'));
    await userEvent.click(
      within(question).getByRole('button', { name: `Confirm ${label}` }),
    );
    expect(onAction.mock.calls).toEqual([
      [
        {
          kind: 'SwitchEquipment',
          unitId: playerId,
          on: true,
          weaponId: expect.stringMatching(/^dump-ammo:.*ac-20/),
        },
      ],
    ]);
  });

  it.each([
    ['chooses shots', shootingAmmunitionBattle],
    ['fights hand to hand', meleeAmmunitionBattle],
  ])(
    'opens the ammunition from one button while the unit %s',
    async (_, battle) => {
      render(<Campaign battle={battle()} />);
      const bins = corner().getAllByRole('button', { name: /^Dump/ });
      expect(bins.length).toBeGreaterThan(1);
      expect(screen.getAllByRole('button', { name: /^Dump/ })).toEqual(bins);
      const label = 'Dump Ammunition (AC/20, Right Torso, 5 rounds)';
      const dump = () => corner().getAllByRole('button', { name: label })[0];
      expect(dump()).not.toBeVisible();
      await userEvent.click(corner().getByTitle('Dump Ammunition'));
      await userEvent.click(dump());
      await userEvent.click(
        corner().getByRole('button', { name: `Confirm ${label}` }),
      );
      expect(onAction.mock.calls).toMatchObject([
        [{ kind: 'SwitchEquipment', unitId: playerId, on: true }],
      ]);
    },
  );

  describe.each([
    ['wide', 1440, 900],
    ['phone', 390, 844],
  ])('while a unit moves on a %s board', (screenKind, width, height) => {
    const original = { width: window.innerWidth, height: window.innerHeight };
    const size = (w: number, h: number) =>
      Object.defineProperties(window, {
        innerWidth: { configurable: true, writable: true, value: w },
        innerHeight: { configurable: true, writable: true, value: h },
      });
    beforeEach(() => size(width, height));
    afterEach(() => size(original.width, original.height));

    it.each([
      ['a supercharger', boosterBattle, ['Activate Supercharger', 'Shut Down']],
      ['a change of mode', quadVeeBattle, ['Vehicle Mode', 'Shut Down']],
      ['flight', vtolBattle, ['Climb', 'Shut Down']],
      ['ammunition', ammunitionBattle, ['Shut Down']],
    ])(
      'keeps the orders of a unit with %s beside it',
      async (kind, battle, names) => {
        const fight = battle();
        render(<Campaign battle={fight} />);
        const host = screen.getByTestId('compact-system-orders');
        const orders = within(host);
        if (screenKind === 'phone') {
          expect(host).not.toBeVisible();
          await userEvent.click(screen.getByTestId('compact-menu'));
          await userEvent.click(screen.getByTestId('battle-equipment'));
        }
        for (const name of names)
          expect(orders.getByRole('button', { name })).toBeVisible();
        if (kind === 'ammunition') {
          await userEvent.click(orders.getByTitle('Dump Ammunition'));
          expect(
            orders.getAllByRole('button', { name: /^Dump Ammunition \(/ })[0],
          ).toBeVisible();
        }
        // Each stands once on the screen.
        for (const name of names)
          expect(screen.getAllByRole('button', { name })).toHaveLength(1);

        // The question stands beside the unit too, and Cancel sends nothing.
        await userEvent.click(
          orders.getByRole('button', { name: 'Shut Down' }),
        );
        const question = orders.getByRole('group', { name: 'Shut Down?' });
        expect(question).toBeVisible();
        await userEvent.click(
          within(question).getByRole('button', { name: 'Cancel' }),
        );
        expect(onAction).not.toHaveBeenCalled();
        await userEvent.click(
          orders.getByRole('button', { name: 'Shut Down' }),
        );
        await userEvent.click(
          orders.getByRole('button', { name: 'Confirm Shut Down' }),
        );
        expect(onAction.mock.calls).toEqual([
          [{ kind: 'UnitOrder', unitId: playerId, order: 'shut-down' }],
        ]);
      },
    );
  });

  it("offers neither for the opponent's stealth unit", () => {
    render(<Campaign battle={enemyStealthBattle()} />);
    expect(screen.getByTestId('compact-unit-controls')).toBeVisible();
    expect(screen.queryByRole('button', JAM)).toBeNull();
    expect(screen.queryByRole('button', STEALTH)).toBeNull();
  });
});

it('sends the supercharger order from the board of an online battle', async () => {
  const { session, deployment } = boosterBattle();
  const onSendGameIntent = jest.fn(() => true);
  render(
    <NetworkedGameSurface
      fitViewport
      mirrorSession={session}
      mirrorEvents={session.events}
      verifiedLocalSide={GameSide.Player}
      playerId="seat"
      seats={[]}
      status="ready"
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={onSendGameIntent}
      playerAdapted={deployment.playerAdapted}
    />,
  );
  await userEvent.click(corner().getByRole('button', BOOST));
  expect(onSendGameIntent).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'activateMovementEnhancement',
      payload: { unitId: playerId, enhancement: 'Supercharger' },
    }),
  );
});

it('sends the exit of a tunnel from the board of an online battle', async () => {
  const { battle, exits, units } = tunnelBattle();
  toMoveOf(battle);
  const session = battle.getSession();
  const onSendGameIntent = jest.fn(() => true);
  render(
    <NetworkedGameSurface
      fitViewport
      mirrorSession={session}
      mirrorEvents={session.events}
      verifiedLocalSide={GameSide.Player}
      playerId="seat"
      seats={[]}
      status="ready"
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={onSendGameIntent}
      playerAdapted={units}
    />,
  );
  const enter = { name: 'Enter Tunnel' };
  await userEvent.click(screen.getByRole('button', enter));
  // The only exit is chosen; nothing is sent before the player confirms it.
  expect(screen.getByRole('radio')).toBeChecked();
  expect(onSendGameIntent).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', enter));
  expect(onSendGameIntent).toHaveBeenCalledTimes(1);
  expect(onSendGameIntent).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'enterTunnel',
      payload: { unitId: 'mole', exit: exits[0] },
    }),
  );
});

it('sends the same order from the board of an online battle', async () => {
  const { session, deployment } = stealthBattle();
  const onSendGameIntent = jest.fn(() => true);
  render(
    <NetworkedGameSurface
      fitViewport
      mirrorSession={session}
      mirrorEvents={session.events}
      verifiedLocalSide={GameSide.Player}
      playerId="seat"
      seats={[]}
      status="ready"
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={onSendGameIntent}
      playerAdapted={deployment.playerAdapted}
    />,
  );
  await give('Stealth Armor Off', 'Takes effect next round.');
  expect(onSendGameIntent).toHaveBeenCalledTimes(1);
  expect(onSendGameIntent).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'switchStealthArmor',
      payload: { unitId: playerId, on: false },
    }),
  );
});
