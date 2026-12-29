/**
 * Attack Intent Composer journey E2E (change `attack-phase-intent-composer`,
 * phase 6.3).
 *
 * Proves the full weapon-attack loop on a real interactive quick skirmish
 * through the one battle surface every width shares: the menu lists the enemies
 * in reach, choosing one there or on the map orders every weapon that reaches
 * it, + moves a weapon to a second target, and only the explicit Fire commits
 * (attack_declared + attack_locked appended, composition reset). No dialog
 * opens at any point. Also pins Single Attack Authority in the live DOM: the
 * composer is on the board, and the legacy fire/clear dock verbs, weapon
 * planning panel and desktop-only controls are gone.
 *
 * @tags @game @command-screen @combat
 */

import { test, expect, type Page } from '@playwright/test';

import {
  holdAllForShooting,
  readBattleDraft,
  startInteractiveQuickSkirmish,
} from './helpers/interactiveQuickSkirmish';
import { confirmFacing, compareTargets } from './helpers/mobileBattle';
import {
  aimWheelAtFirstTarget,
  expectBattleRoot,
} from './helpers/sharedBattle';

interface AttackJourneySetup {
  readonly eventCount: number;
  readonly attackerId: string;
  readonly enemyIds: readonly string[];
}

interface VolleyCommitProof {
  readonly declaredTargetIds: readonly (string | undefined)[];
  readonly assignmentsAfter: number;
  readonly focusedTargetAfter: string | null;
}

test.setTimeout(120_000);

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

/**
 * Advance to the player's attack turn. Both target groups must use the
 * original positions and facing, including after the first group's events
 * have been folded back into the session.
 */
async function preparePlayerWeaponAttack(
  page: Page,
): Promise<AttackJourneySetup> {
  await holdAllForShooting(page);
  return page.evaluate(() => {
    const host =
      window.__ZUSTAND_STORES__?.gameplay.getState().interactiveSession;
    const session = host?.getSession();
    const attackerId = host?.getActiveUnitId();
    if (
      !session ||
      !attackerId ||
      session.currentState.units[attackerId].side !== 'player'
    )
      throw new Error('Expected player to declare first');
    const enemyIds = session.units
      .filter((unit) => unit.side === 'opponent')
      .map((unit) => unit.id);
    if (enemyIds.length < 2) throw new Error('Expected two opponents');
    return { eventCount: session.events.length, attackerId, enemyIds };
  });
}

test.describe('attack intent composer journey @game @command-screen @combat', () => {
  test('composes and fires a volley through the composer with event-log proof', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    const nativeDialogs: string[] = [];
    page.on('dialog', async (dialog) => {
      nativeDialogs.push(dialog.type());
      await dialog.dismiss();
    });
    // Four units guarantee at least two opponents. The Marauder has two
    // long-range weapons. No battle modifiers: at night the second target
    // is out of reach once it also counts as a secondary target.
    await startInteractiveQuickSkirmish(
      page,
      [
        /Marauder MAD-3R/i,
        /Atlas AS7-D/i,
        /Wolverine WVR-6R/i,
        /Hunchback HBK-4G/i,
      ],
      undefined,
      undefined,
      0,
    );
    const setup = await preparePlayerWeaponAttack(page);
    await expectBattleRoot(page);

    // The shooter selects itself for its activation. No click is needed and
    // a click on its own miniature would only clear the selection.
    await page.waitForFunction(
      (unitId) =>
        window.__ZUSTAND_STORES__?.gameplay.getState().ui.selectedUnitId ===
        unitId,
      setup.attackerId,
      { timeout: 10_000 },
    );

    // Single Attack Authority in the live DOM: one composer on the board,
    // with the legacy dock verbs, weapon planning panel and wide-only weapon
    // band gone. Shooting needs no Orders panel.
    const composer = page.getByTestId('attack-intent-composer');
    const wheel = page.getByTestId('attack-weapon-palette');
    const panel = page.getByTestId('compact-panel');
    await expect(composer).toHaveCount(1);
    await expect(composer).toBeVisible({ timeout: 10_000 });
    // The torso comes first; an enemy waits until it is locked.
    await expect(wheel).toHaveCount(0);
    await confirmFacing(page);
    await expect(wheel).toHaveAttribute('data-wheel-side', 'enemies');
    for (const legacy of [
      'command-btn-weapon.fire-volley',
      'command-btn-weapon.clear-attacks',
      'command-btn-facing.torso-twist',
      'weapon-selector',
      'attack-weapons-section',
    ])
      await expect(page.getByTestId(legacy), legacy).toHaveCount(0);
    await expect(page.getByTestId('compact-orders')).toBeHidden();
    await expect(panel).toBeHidden();

    const miniature = (id: string) =>
      page.getByTestId('unit-token-' + id).getByTestId('tabletop-mech-model');
    const fire = page.getByTestId('volley-fire-button');
    const focused = page.getByTestId('attack-focused-target');
    const reticle = page.getByTestId('compact-target-reticle');
    await expect(fire).toBeDisabled();
    await expect(page.getByTestId('volley-fire-hint')).toHaveText(
      'Assign at least one weapon to fire.',
    );
    await expect(reticle).toHaveCount(0);

    // Choose from the shooter's real odds. Intervening woods can block some
    // of the generated opponents despite identical range, and those never
    // reach the ranked list.
    const ranked = (await compareTargets(page)).locator('[data-target-unit]');
    for (const row of [ranked.nth(0), ranked.nth(1)])
      await expect(row).toHaveAccessibleName(
        /^(?!Target \d+, ).+, \d+ hex(es)?, \d+ weapons? can reach \d+\+ \d+%$/,
      );
    const [enemyId, secondEnemyId] = await ranked.evaluateAll((rows) =>
      rows.map((row) => row.getAttribute('data-target-unit') ?? ''),
    );
    expect(setup.enemyIds).toEqual(
      expect.arrayContaining([enemyId, secondEnemyId]),
    );
    const start = await readBattleDraft(page);
    expect(start.actor).toBe(setup.attackerId);
    expect(start.attack.assignments).toEqual([]);
    expect(start.events).toBe(setup.eventCount);

    // The enemy gets every weapon that reaches it. The shared helper proves
    // that Fire stays disabled until then.
    const first = await aimWheelAtFirstTarget(page);
    expect(first.targetId).toBe(enemyId);
    expect(first.ids.length).toBeGreaterThan(1);
    await expect(reticle).toHaveCount(1);
    await expect(focused).toHaveAttribute('data-volley-primary', 'true');
    expect((await readBattleDraft(page)).attack.assignments).toMatchObject(
      first.ids.map((weaponId) => ({ weaponId, targetId: enemyId })),
    );

    // One row for each weapon type: its count and its chance on one line, and
    // every button a full touch target.
    const types = page.getByTestId('weapon-types').getByRole('group');
    for (const row of await types.all()) {
      const lines = await row
        .locator(
          '[data-testid^="weapon-count-"], [data-testid^="weapon-chance-"]',
        )
        .evaluateAll((nodes) =>
          nodes.map((node) => {
            const { left, right, top, height } = node.getBoundingClientRect();
            return { left, right, center: top + height / 2 };
          }),
        );
      expect(lines).toHaveLength(2);
      expect(Math.abs(lines[0].center - lines[1].center)).toBeLessThan(2);
      expect(lines[1].left - lines[0].right).toBeGreaterThanOrEqual(5);
      for (const button of await row.getByRole('button').all()) {
        const box = (await button.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      }
    }

    // A click on another enemy miniature moves the working target without
    // clearing the first group or committing anything (D6).
    await miniature(secondEnemyId).click();
    await expect(focused).toHaveAttribute('data-target-id', secondEnemyId);
    await expect(focused).not.toHaveAttribute('data-volley-primary');
    await expect(reticle).toHaveCount(1);
    expect((await readBattleDraft(page)).attack.assignments).toMatchObject(
      first.ids.map((weaponId) => ({ weaponId, targetId: enemyId })),
    );

    // + moves a weapon here from the first enemy, with the penalty of a
    // second target in its chance.
    const more = page.locator('[data-wheel-part="more"]:not([aria-disabled])');
    const row = types.filter({ has: more }).first();
    const chance = await row
      .locator('[data-testid^="weapon-chance-"]')
      .innerText();
    expect(chance).toMatch(/^\d+(–\d+)?%$/);
    await expect(row.locator('[data-elsewhere]')).toHaveCount(1);
    await more.first().click();
    const secondaryId = (await row.getAttribute('data-aimed-weapons'))!;
    expect(first.ids).toContain(secondaryId);
    await expect(
      focused.locator('[data-shot-symbol="secondary_target"]'),
    ).toHaveText(/^\+[12]$/);
    const total = String(first.ids.length);
    await expect(fire).toHaveText(total);

    // Back to the first enemy through the list: it stays the primary group.
    await focused.click();
    for (const [id, aimed] of [
      [enemyId, first.ids.length - 1],
      [secondEnemyId, 1],
    ] as const)
      await expect(page.locator(`[data-target-unit="${id}"]`)).toHaveAttribute(
        'data-aimed',
        String(aimed),
      );
    await page.locator(`[data-target-unit="${enemyId}"]`).click();
    await expect(focused).toHaveAttribute('data-target-id', enemyId);
    await expect(focused).toHaveAttribute('data-volley-primary', 'true');
    const draft = await readBattleDraft(page);
    expect(draft.events).toBe(setup.eventCount);
    expect(draft.attack.assignments).toMatchObject([
      ...first.ids
        .filter((id) => id !== secondaryId)
        .map((weaponId) => ({ weaponId, targetId: enemyId })),
      { weaponId: secondaryId, targetId: secondEnemyId },
    ]);
    await expect(fire).toBeEnabled();
    await expect(fire).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // On desktop the sheet replaces the wheel. Check that the firing
    // controls still take clicks without changing or committing the draft.
    const inspect = page.getByTestId('compact-unit');
    await inspect.click();
    await expect(panel).toHaveAttribute('data-battle-panel', 'unit');
    await expect(page.getByTestId('record-sheet-panel')).toBeVisible();
    await expect(composer).toBeVisible();
    await expect(wheel).toBeHidden();
    await expect(page.getByTestId('attack-heat-ledger')).toBeVisible();
    await expect(fire).toHaveText(total);
    for (const action of [
      composer.getByRole('button', { name: 'Edit facing' }),
      page.getByTestId('volley-undo-button'),
      fire,
    ]) {
      await expect(action).toBeInViewport({ ratio: 1 });
      await action.click({ trial: true });
    }
    expect(await readBattleDraft(page)).toEqual(draft);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(inspect).toBeFocused();
    await expect(page.getByTestId('record-sheet-panel')).toHaveCount(0);
    await expect(composer).toBeVisible();
    await expect(wheel).toBeVisible();
    await expect(focused).toHaveAttribute('data-target-id', enemyId);
    await expect(fire).toHaveText(total);
    await expect(fire).toBeEnabled();
    expect(await readBattleDraft(page)).toEqual(draft);

    // Fire commits the whole volley atomically.
    await fire.click();
    const proof: VolleyCommitProof = await page
      .waitForFunction(
        ({ eventCountBefore, attackerId }) => {
          const gameplay = window.__ZUSTAND_STORES__?.gameplay as
            | {
                getState: () => {
                  session: {
                    events: readonly {
                      type: string;
                      payload?: { targetId?: string; attackerId?: string };
                    }[];
                  } | null;
                  attackIntent: {
                    assignments: readonly unknown[];
                    focusedTargetId: string | null;
                  };
                };
              }
            | undefined;
          const state = gameplay?.getState();
          if (!state?.session) return false;
          const appended = state.session.events.slice(eventCountBefore);
          const appendedEventTypes = appended.map((event) => event.type);
          if (
            !appendedEventTypes.includes('attack_declared') ||
            !appendedEventTypes.includes('attack_locked')
          ) {
            return false;
          }
          const declared = appended.filter(
            (event) =>
              event.type === 'attack_declared' &&
              event.payload?.attackerId === attackerId,
          );
          return {
            declaredTargetIds: declared.map((event) => event.payload?.targetId),
            assignmentsAfter: state.attackIntent.assignments.length,
            focusedTargetAfter: state.attackIntent.focusedTargetId,
          };
        },
        { eventCountBefore: setup.eventCount, attackerId: setup.attackerId },
        { timeout: 20_000 },
      )
      .then((handle) => handle.jsonValue() as Promise<VolleyCommitProof>);

    expect(proof.declaredTargetIds).toEqual([enemyId, secondEnemyId]);
    // Composition resets after the atomic commit (zero-commit guarantee held
    // until Fire; nothing lingers after it).
    expect(proof.assignmentsAfter).toBe(0);
    expect(proof.focusedTargetAfter).toBeNull();
    await expect(reticle).toHaveCount(0);

    // The next allied shooter becomes the selection, matching the live
    // actor. Opponent activations may resolve in between.
    await page.waitForFunction(
      (attackerId) => {
        const state = window.__ZUSTAND_STORES__?.gameplay.getState();
        const host = state?.interactiveSession;
        const activeUnitId = host?.getActiveUnitId() ?? null;
        if (!state || !host || !activeUnitId || activeUnitId === attackerId)
          return false;
        const activeSide =
          host.getSession().currentState.units[activeUnitId]?.side ?? null;
        if (activeSide !== 'player') return false;
        const selectedUnitId = state.ui.selectedUnitId;
        return selectedUnitId === activeUnitId;
      },
      setup.attackerId,
      { timeout: 20_000 },
    );

    // The next shooter starts clean on the same surface, with no sheet left
    // open from the previous activation and no dialog raised along the way.
    await expect(panel).toBeHidden();
    await expect(page.getByTestId('record-sheet-panel')).toHaveCount(0);
    await expect(page.getByTestId('lock-facing')).toBeVisible();
    await confirmFacing(page);
    await expect(fire).toBeDisabled();
    await expect(fire).toHaveText('');
    await expectBattleRoot(page);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(nativeDialogs).toEqual([]);
  });
});
