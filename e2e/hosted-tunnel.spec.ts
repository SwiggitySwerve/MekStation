/**
 * Two people fight a battle in which a platoon goes through a tunnel. Its
 * player always sees where and when it comes up; the other one reads at most
 * that it went in, and with Hidden Information not even that.
 */
import {
  expect,
  request as apiRequest,
  test,
  type Browser,
  type Page,
  type ViewportSize,
} from '@playwright/test';
import { execFileSync, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { measurePage } from '../scripts/qc/ui-score/measurePage';
import {
  advanceToMovement,
  completePhase,
  connectLobby,
  seedIdentity,
} from './helpers/gmTwoPlayerMatchFlow';
import { OWN_SERVER, startOwnServer } from './helpers/ownServer';
import { battleMenu } from './helpers/sharedBattle';

const PASSWORD = 'TunnelPassword123!';
const MOLE = 'platoon';
/** Entrance 2, on the other side and in sight of Cal's 'Mech. */
const EXIT = { q: 0, r: -4 };

/** The shared helpers pass the other units' turns only on a wide screen. */
const WIDE = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

interface IPlayer {
  readonly page: Page;
  /** Everything the match socket sent this browser. */
  readonly received: string[];
}

async function openPlayer(browser: Browser, baseURL: string): Promise<IPlayer> {
  const page = await (
    await browser.newContext({ baseURL, viewport: WIDE })
  ).newPage();
  const received: string[] = [];
  page.on('websocket', (socket) =>
    socket.on('framereceived', ({ payload }) =>
      received.push(payload.toString()),
    ),
  );
  return { page, received };
}

const CASES = [
  [false, WIDE],
  [false, PHONE],
  [true, WIDE],
  [true, PHONE],
] as const;

for (const [hidden, size] of CASES)
  test(`a platoon goes through a tunnel, ${hidden ? 'with Hidden Information' : 'in an open battle'}, ${size.width} px wide`, async ({
    browser,
  }, info) => {
    test.skip(
      !existsSync(OWN_SERVER),
      'Needs a production build to start twice.',
    );
    test.setTimeout(240_000);
    const dataDir = mkdtempSync(path.join(tmpdir(), 'hosted-tunnel-'));
    let server: ChildProcess | undefined;
    try {
      const first = await startOwnServer(dataDir);
      server = first.server;
      const { url } = first;
      const request = await apiRequest.newContext({ baseURL: url });
      const dana = await openPlayer(browser, url);
      const cal = await openPlayer(browser, url);
      const resize = async (size: ViewportSize) => {
        for (const { page } of [dana, cal]) await page.setViewportSize(size);
      };
      /** Both screens at the same moment. */
      const show = async (moment: string) => {
        for (const [who, { page }] of Object.entries({ dana, cal })) {
          const name = `${moment}-${who}-${size.width}`;
          await info.attach(`${name}-measurements`, {
            body: JSON.stringify(await page.evaluate(measurePage)),
            contentType: 'application/json',
          });
          await page.screenshot({
            animations: 'disabled',
            path: info.outputPath(`${name}.png`),
          });
        }
      };
      let match = { matchId: '', roomCode: '' };
      for (const [page, name, slotId] of [
        [dana.page, 'Dana', 'alpha-1'],
        [cal.page, 'Cal', 'bravo-1'],
      ] as const) {
        await seedIdentity(request, name, PASSWORD);
        if (!match.matchId) {
          const auth = await request.post('/api/multiplayer/auth/token', {
            data: { password: PASSWORD },
          });
          const { token } = (await auth.json()) as { token: string };
          const created = await request.post('/api/multiplayer/matches', {
            headers: { Authorization: `Bearer ${token}` },
            data: {
              displayName: 'Dana',
              layout: '1v1',
              // Such a lobby holds no battle yet, so the script can open one.
              config: { mapRadius: 8, turnLimit: 8, fogOfWar: true },
            },
          });
          expect(created.status(), await created.text()).toBe(201);
          match = (await created.json()) as typeof match;
        }
        await page.goto(`/multiplayer/lobby/${match.roomCode}`);
        await connectLobby(page, PASSWORD);
        await expect(
          page.locator(`[data-slot-id="${slotId}"]`).getByText(name),
        ).toBeVisible({ timeout: 20_000 });
      }

      const stopped = once(server, 'exit');
      server.kill();
      await stopped;
      execFileSync(process.execPath, [
        '--import',
        'tsx',
        'scripts/e2e/openTunnelBattle.ts',
        dataDir,
        match.matchId,
        hidden ? 'hidden' : 'open',
      ]);
      server = (await startOwnServer(dataDir, Number(new URL(url).port)))
        .server;
      for (const { page } of [dana, cal])
        await expect(page.getByTestId('networked-game-surface')).toBeVisible({
          timeout: 60_000,
        });
      const told = (player: IPlayer) => player.received.join('\n');

      // Dana goes first, and the platoon is the first of her side.
      await advanceToMovement(dana.page, cal.page);
      await resize(size);
      // A phone keeps the order in the battle menu, behind the gear.
      if (size === PHONE) {
        await battleMenu(dana.page).click();
        await dana.page.getByTestId('battle-equipment').click();
      }
      const enter = dana.page.getByRole('button', { name: 'Enter Tunnel' });
      await enter.click();
      await dana.page.getByTestId('tunnel-exit-2').click();
      await expect(dana.page.getByTestId('tunnel-due')).toHaveText(
        'Up at the End of Round 2',
      );
      await show('1-going-in');
      await enter.click();
      await expect.poll(() => told(dana)).toContain('"tunnel_exit_chosen"');
      if (hidden) expect(told(cal)).not.toContain(`"${MOLE}"`);
      else await expect.poll(() => told(cal)).toContain('"unit_went_below"');
      await show('2-below');
      await resize(WIDE);

      // Everybody else passes until the unit is up, where Cal can see it.
      const up = `"position":${JSON.stringify(EXIT)}`;
      for (let phases = 0; !told(cal).includes(up); phases += 1) {
        expect(phases).toBeLessThan(20);
        if (hidden) expect(told(cal)).not.toContain(`"${MOLE}"`);
        await completePhase(dana.page, cal.page);
      }
      expect(told(dana)).toContain(up);
      expect(told(cal)).toContain(`"${MOLE}"`);
      expect(told(cal)).not.toMatch(/tunnel_exit_chosen|"comesUp"/);
      await resize(size);
      await show('3-up');
    } finally {
      for (const context of browser.contexts()) await context.close();
      server?.kill();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
