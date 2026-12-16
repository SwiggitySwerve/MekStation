/**
 * Attack Intent Composer journey E2E (change `attack-phase-intent-composer`,
 * phase 6.3).
 *
 * Proves the full weapon-attack loop through the composer on a real
 * interactive quick skirmish: enemy click focuses the working target →
 * weapon toggle assigns → Volley Resolver shows the primary group → Fire
 * commits atomically (attack_declared + attack_locked appended, composition
 * reset). Also pins Single Attack Authority in the live DOM: the composer
 * band is visible, the legacy fire/clear dock verbs are gone, and the
 * legacy weapon planning panel is not mounted.
 *
 * @spec openspec/specs/tactical-attack-intent/spec.md
 * @spec openspec/specs/tactical-map-interface/spec.md
 * @tags @game @command-screen @combat
 */

import { test, expect, type Page } from '@playwright/test';

import { startInteractiveQuickSkirmish } from './helpers/interactiveQuickSkirmish';

interface AttackJourneySetup {
  readonly eventCount: number;
  readonly attackerId: string;
  readonly enemyIds: readonly string[];
}

interface VolleyCommitProof {
  readonly appendedEventTypes: readonly string[];
  readonly declaredTargetIds: readonly (string | undefined)[];
  readonly assignmentsAfter: number;
  readonly selectedUnitId: string | null;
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
async function normalizeToPlayerWeaponAttackPhase(
  page: Page,
): Promise<AttackJourneySetup> {
  return page.evaluate(() => {
    const stores = window.__ZUSTAND_STORES__;
    const gameplay = stores?.gameplay as
      | {
          getState: () => {
            interactiveSession?: {
              advancePhase: () => void;
              getSession: () => {
                id: string;
                events: readonly unknown[];
                currentState: {
                  phase: string;
                  units: Record<
                    string,
                    {
                      id: string;
                      side: string;
                      destroyed?: boolean;
                    }
                  >;
                };
              };
            } | null;
            ui?: Record<string, unknown>;
          };
          setState: (state: Record<string, unknown>) => void;
        }
      | undefined;
    if (!gameplay) throw new Error('Gameplay store not exposed');
    const interactiveSession = gameplay.getState().interactiveSession;
    if (!interactiveSession) throw new Error('Interactive session missing');

    for (let i = 0; i < 8; i += 1) {
      if (
        interactiveSession.getSession().currentState.phase === 'weapon_attack'
      ) {
        break;
      }
      interactiveSession.advancePhase();
    }
    const session = interactiveSession.getSession();
    if (session.currentState.phase !== 'weapon_attack') {
      throw new Error(
        `Expected weapon_attack phase, found ${session.currentState.phase}`,
      );
    }

    const units = Object.values(session.currentState.units);
    const attacker = units.find(
      (unit) => unit.side === 'player' && unit.destroyed !== true,
    );
    const enemies = units.filter(
      (unit) => unit.side === 'opponent' && unit.destroyed !== true,
    );
    if (!attacker || enemies.length < 2)
      throw new Error('Expected one attacker and two opponents');

    const normalizedSession = {
      ...session,
      currentState: {
        ...session.currentState,
        firstMover: 'player',
        activationIndex: 0,
      },
    };
    (interactiveSession as { session?: typeof normalizedSession }).session =
      normalizedSession;

    const previousUi = gameplay.getState().ui ?? {};
    gameplay.setState({
      session: normalizedSession,
      interactivePhase: 'select_unit',
      validTargetIds: [],
      hitChance: null,
      ui: {
        ...previousUi,
        selectedUnitId: null,
        targetUnitId: null,
        queuedWeaponIds: [],
      },
    });

    return {
      eventCount: normalizedSession.events.length,
      attackerId: attacker.id,
      enemyIds: enemies.map((unit) => unit.id),
    };
  });
}

async function assignWithPreview(page: Page): Promise<string> {
  const toggle = page
    .locator('[data-testid^="weapon-toggle-"][aria-pressed="false"]:enabled')
    .first();
  await expect(toggle).toBeVisible({ timeout: 10_000 });
  const weaponId = (await toggle.getAttribute('data-testid'))!.slice(
    'weapon-toggle-'.length,
  );
  const stats = page.getByTestId('weapon-stats-' + weaponId);
  await expect(stats).toBeVisible();
  await expect(page.getByTestId('weapon-stat-heat-' + weaponId)).toHaveText(
    /Heat\s+\d+/i,
  );
  await expect(page.getByTestId('weapon-stat-damage-' + weaponId)).toHaveText(
    /Dmg\s+\d+/i,
  );
  await expect(page.getByTestId('weapon-stat-range-' + weaponId)).toHaveText(
    /Rng\s+\d+\/\d+\/\d+\s+hex/i,
  );
  expect(
    await stats.evaluate((line) => {
      const bounds = line.getBoundingClientRect();
      return Array.from(line.querySelectorAll('[data-testid^="weapon-stat-"]'))
        .filter((stat) => {
          const rect = stat.getBoundingClientRect();
          return (
            rect.left < bounds.left - 1 ||
            rect.right > bounds.right + 1 ||
            stat.scrollWidth > stat.clientWidth + 1
          );
        })
        .map((stat) => stat.textContent);
    }),
    'The listed weapon values should fit on the desktop card',
  ).toEqual([]);
  const preview = page.getByTestId('weapon-preview-' + weaponId);
  await expect(preview).toBeVisible();
  const reading = (await preview.innerText()).match(
    /TN\s+-?\d+\s*·\s*\d+%/,
  )?.[0];
  if (!reading) throw new Error('Missing preview for the selected target');
  await toggle.click();
  await expect(page.getByTestId('weapon-forecast-' + weaponId)).toHaveText(
    reading,
  );
  await expect(preview).toHaveCount(0);
  return weaponId;
}

test.describe('attack intent composer journey @game @command-screen @combat', () => {
  test('composes and fires a volley through the composer with event-log proof', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    // The scenario uses Date.now() as its seed. Four units guarantee at
    // least two opponents. The Marauder has two long-range weapons.
    await page.clock.setFixedTime(new Date('2026-12-16T12:00:00Z'));
    await startInteractiveQuickSkirmish(page, [
      /Marauder MAD-3R/i,
      /Atlas AS7-D/i,
      /Wolverine WVR-6R/i,
      /Hunchback HBK-4G/i,
    ]);
    const setup = await normalizeToPlayerWeaponAttackPhase(page);

    // Use the actual miniatures. A hidden or covered token must fail here.
    const miniature = (id: string) =>
      page.getByTestId('unit-token-' + id).getByTestId('tabletop-mech-model');
    await miniature(setup.attackerId).click();
    await page.waitForFunction(
      (unitId) => {
        const gameplay = window.__ZUSTAND_STORES__?.gameplay as
          | { getState: () => { ui: { selectedUnitId: string | null } } }
          | undefined;
        return gameplay?.getState().ui.selectedUnitId === unitId;
      },
      setup.attackerId,
      { timeout: 10_000 },
    );

    // Single Attack Authority in the live DOM: composer band present, the
    // legacy fire/clear dock verbs gone, legacy weapon planning panel gone.
    await expect(page.getByTestId('attack-intent-composer')).toBeVisible({
      timeout: 10_000,
    });
    await expect(
      page.getByTestId('command-btn-weapon.fire-volley'),
    ).toHaveCount(0);
    await expect(
      page.getByTestId('command-btn-weapon.clear-attacks'),
    ).toHaveCount(0);
    await expect(page.getByTestId('weapon-selector')).toHaveCount(0);
    await expect(
      page.getByTestId('command-btn-facing.torso-twist'),
    ).toHaveCount(0);

    // Select from this attacker's legal targets. Intervening woods can
    // block some of the generated opponents despite identical range.
    const validIds = await page.evaluate(
      () => window.__ZUSTAND_STORES__?.gameplay.getState().validTargetIds ?? [],
    );
    const targets = setup.enemyIds.filter((id) => validIds.includes(id));
    expect(targets.length).toBeGreaterThanOrEqual(2);
    const [enemyId, secondEnemyId] = targets;
    const marker = page.getByTestId('tabletop-label-target-marker');
    await expect(marker).toHaveCount(0);
    // Enemy click focuses the working target — no declaration (D6).
    await miniature(enemyId).click();
    await page.waitForFunction(
      (enemyId) => {
        const gameplay = window.__ZUSTAND_STORES__?.gameplay as
          | {
              getState: () => {
                attackIntent: { focusedTargetId: string | null };
              };
            }
          | undefined;
        return gameplay?.getState().attackIntent.focusedTargetId === enemyId;
      },
      enemyId,
      { timeout: 10_000 },
    );

    await expect(marker).toHaveCount(1);
    const chosen = page.locator(
      '[data-testid="tabletop-label"][data-chosen-target="true"]',
    );
    await expect(chosen).toHaveAttribute('data-unit-id', enemyId);
    await expect(
      chosen.getByTestId('tabletop-label-target-caption'),
    ).toHaveText('Target');

    const weaponId = await assignWithPreview(page);
    await expect(marker).toHaveCount(1);

    // The volley resolver shows the enemy as the PRIMARY group and Fire arms.
    await expect(page.getByTestId(`volley-group-${enemyId}`)).toBeVisible();
    await expect(page.getByTestId(`volley-group-${enemyId}`)).toHaveAttribute(
      'data-volley-primary',
      'true',
    );
    // Focus switches directly without clearing the first group or committing.
    await miniature(secondEnemyId).click();
    await expect(chosen).toHaveAttribute('data-unit-id', secondEnemyId);
    await expect(page.getByTestId('weapon-toggle-' + weaponId)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const secondaryId = await assignWithPreview(page);
    await expect(
      page.getByTestId('weapon-secondary-penalty-' + secondaryId),
    ).toBeVisible();
    await miniature(enemyId).click();
    await expect(chosen).toHaveAttribute('data-unit-id', enemyId);
    await expect(page.getByTestId('volley-group-' + enemyId)).toHaveAttribute(
      'data-volley-primary',
      'true',
    );
    await expect(
      page.getByTestId('volley-group-' + secondEnemyId),
    ).toBeVisible();
    const draft = await page.evaluate(() => {
      const state = window.__ZUSTAND_STORES__?.gameplay.getState();
      return {
        events: state?.session?.events.length,
        orders: state?.attackIntent.assignments,
      };
    });
    expect(draft.events).toBe(setup.eventCount);
    expect(draft.orders).toMatchObject([
      { weaponId, targetId: enemyId },
      { weaponId: secondaryId, targetId: secondEnemyId },
    ]);
    const fireButton = page.getByTestId('volley-fire-button');
    await expect(fireButton).toBeEnabled();

    // Fire commits the whole volley atomically.
    await fireButton.click();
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
                  attackIntent: { assignments: readonly unknown[] };
                  ui: { selectedUnitId: string | null };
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
            appendedEventTypes,
            declaredTargetIds: declared.map((event) => event.payload?.targetId),
            assignmentsAfter: state.attackIntent.assignments.length,
            selectedUnitId: state.ui.selectedUnitId,
          };
        },
        { eventCountBefore: setup.eventCount, attackerId: setup.attackerId },
        { timeout: 20_000 },
      )
      .then((handle) => handle.jsonValue() as Promise<VolleyCommitProof>);

    expect(proof.appendedEventTypes).toEqual(
      expect.arrayContaining(['attack_declared', 'attack_locked']),
    );
    expect(proof.declaredTargetIds).toEqual([enemyId, secondEnemyId]);
    // Composition resets after the atomic commit (zero-commit guarantee held
    // until Fire; nothing lingers after it).
    expect(proof.assignmentsAfter).toBe(0);
    expect(proof.selectedUnitId).toBeNull();
  });
});
