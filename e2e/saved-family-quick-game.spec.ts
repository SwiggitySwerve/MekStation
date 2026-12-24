/**
 * A saved vehicle and a saved fighter, picked from the library in Quick Game,
 * fight as saved: the battle records their own references and armor, and each
 * can move and fire.
 *
 * @tags @customizer @game
 */
import { expect, test } from '@playwright/test';

import stuka from '../public/data/units/aerospace/Stuka STU-K5.json';
import manticore from '../public/data/units/vehicles/Manticore Heavy Tank.json';

test.use({ serviceWorkers: 'block' });
test.setTimeout(90_000);

test('a saved vehicle and fighter start a Quick Game battle @customizer @game', async ({
  page,
  request,
}, testInfo) => {
  const variant = `Proof ${Date.now()}-${testInfo.workerIndex}`;
  const front = manticore.armor.byLocation.FRONT + 3;
  const rear = manticore.armor.byLocation.REAR - 3;
  // The customizer writes the family; a catalog file leaves it to its folder.
  const designs = [
    {
      chassis: 'Manticore',
      variant,
      data: {
        ...manticore,
        family: 'vehicles',
        variant,
        armor: {
          ...manticore.armor,
          byLocation: {
            ...manticore.armor.byLocation,
            FRONT: front,
            REAR: rear,
          },
        },
      },
    },
    {
      chassis: 'Stuka',
      variant,
      data: { ...stuka, family: 'aerospace', variant },
    },
  ];
  const ids: string[] = [];
  try {
    for (const data of designs) {
      const response = await request.post('/api/units/custom', { data });
      expect(response.status()).toBe(201);
      ids.push((await response.json()).data.id);
    }
    const refs = [`vehicles:${ids[0]}`, `aerospace:${ids[1]}`];

    await page.goto('/gameplay/quick');
    await page.getByTestId('start-quick-game-btn').click();
    for (const { chassis } of designs) {
      const name = `${chassis} ${variant}`;
      await page
        .getByRole('button', { name: `Add saved design ${name}`, exact: true })
        .click();
      await expect(
        page.getByLabel(`Pilot skill for ${name}`, { exact: true }),
      ).toBeVisible();
    }
    await page.getByTestId('next-step-btn').click();
    await page.getByTestId('generate-scenario-btn').click();
    await page.getByTestId('interactive-skirmish-btn').click();
    await expect(page).toHaveURL(/\/gameplay\/games\/[^/?]+$/);
    await expect(page.getByTestId('game-session')).toBeVisible({
      timeout: 20_000,
    });

    const fielded = await page.evaluate((wanted) => {
      const state = window.__ZUSTAND_STORES__?.gameplay.getState();
      const live = state?.interactiveSession;
      return wanted.map((ref) => {
        const unit = state?.session?.units.find((item) => item.unitRef === ref);
        if (!unit || !live) return null;
        return {
          armor: state?.session?.currentState.units[unit.id]?.armor,
          canMove: live.getMovementCapability(unit.id) !== null,
          weapons: live.getUnitWeapons(unit.id).length,
        };
      });
    }, refs);
    expect(fielded[0]).toMatchObject({
      armor: { Front: front, Rear: rear },
      canMove: true,
    });
    expect(fielded[1]).toMatchObject({
      armor: { nose: stuka.armor.byArc.NOSE },
      canMove: true,
    });
    for (const unit of fielded) expect(unit!.weapons).toBeGreaterThan(0);
  } finally {
    for (const id of ids)
      expect((await request.delete(`/api/units/custom/${id}`)).ok()).toBe(true);
  }
});

test('a published platoon and squad fight in a Quick Game and survive a reload @game', async ({
  page,
}) => {
  await page.goto('/gameplay/quick');
  await page.getByTestId('start-quick-game-btn').click();
  for (const name of [/Foot Platoon \(Rifle\)/, /Elemental Battle Armor/]) {
    await page.getByRole('button', { name }).click();
    await expect(
      page.getByLabel(/^Pilot skill for/).filter({ visible: true }),
    ).toHaveCount(name.source.startsWith('Foot') ? 1 : 2);
  }
  await page.getByTestId('next-step-btn').click();
  await page.getByTestId('generate-scenario-btn').click();
  await page.getByTestId('interactive-skirmish-btn').click();
  await expect(page.getByTestId('game-session')).toBeVisible({
    timeout: 20_000,
  });

  const own = () =>
    page.evaluate(() => {
      const { session } = window.__ZUSTAND_STORES__!.gameplay.getState();
      return ['infantry:foot-platoon-rifle', 'battlearmor:'].map((ref) => {
        const unit = session!.units.find((item) =>
          item.unitRef.startsWith(ref),
        )!;
        const { combatState, structure } = session!.currentState.units[unit.id];
        return { kind: combatState?.kind, structure };
      });
    });
  const fielded = await own();
  expect(fielded).toMatchObject([
    { kind: 'platoon', structure: { platoon: 28 } },
    { kind: 'squad', structure: { trooper_1: 1, trooper_5: 1 } },
  ]);

  await page.reload();
  await expect(page.getByTestId('game-session')).toBeVisible({
    timeout: 20_000,
  });
  expect(await own()).toEqual(fielded);
});

test('a lone published platoon reaches a result with a replay @game', async ({
  page,
}) => {
  await page.goto('/gameplay/quick');
  await page.getByTestId('start-quick-game-btn').click();
  await page.getByRole('button', { name: /Foot Platoon \(Rifle\)/ }).click();
  await expect(page.getByLabel(/^Pilot skill for/)).toHaveCount(1);
  await page.getByTestId('next-step-btn').click();
  await page.getByTestId('generate-scenario-btn').click();
  await page.getByTestId('start-game-btn').click();
  await expect(page.getByRole('tab', { name: /summary/i })).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole('tab', { name: /replay/i }).click();
  await expect(page.getByTestId('quickgame-replay-panel')).toBeVisible();
});
