/**
 * One custom design from the customizer through two settled Solo Operations
 * missions. The design is built and saved in the editor, reopened from the
 * library on a clean browser profile, read from its record sheet, enrolled
 * through the creation wizard, fought, settled, deployed again and settled
 * again. Optional damage carries over. If a broken part prevents deployment,
 * use the quoted workshop service before redeploying.
 *
 * Battle outcomes are not seeded here; deterministic damage and casualty
 * cases are covered in Jest. This journey accepts whichever outcome the
 * first battle produced and checks the rules for that outcome: an intact
 * unit is Ready, a worn one Damaged, and an unfit pilot is replaced by the
 * reserve through the desk, which changes crew but not the unit.
 *
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-unit-combat-state/spec.md
 * @spec openspec/specs/record-sheet-export/spec.md
 */
import { test, expect } from '@playwright/test';

import {
  after,
  checkOpening,
  command,
  finish,
  launch,
  openCompany,
  pilotOf,
  playManually,
  stage,
  type IBattle,
} from './helpers/soloCampaign';
import {
  checkSettledDesk,
  designs,
  recordedCondition,
} from './helpers/soloCampaignSettlement';
import {
  CUSTOM_TOTAL,
  armorTotal,
  buildAndSave,
  createCustomCompany,
  expectAtlasEquipment,
  expectMissionHistory,
  expectWearVerdict,
  pinnedConstruction,
  reopenAndReadSheet,
  savedRevision,
  seatOf,
  seatReserve,
  wearOf,
} from './helpers/soloCustomJourney';

test.use({ serviceWorkers: 'block' });

function deployedFor(battle: IBattle, pilotId: string) {
  const unit = battle.session.units.find((row) => row.pilotRef === pilotId);
  expect(unit, 'deployed unit for pilot ' + pilotId).toBeDefined();
  return unit!;
}

test.describe('Solo custom design journey @campaign @customizer', () => {
  test.setTimeout(420_000);

  test('build, save, reopen, enroll, fight, settle, redeploy and settle one design again', async ({
    page,
    browser,
    request,
  }, testInfo) => {
    const variant = [
      'SOLO',
      testInfo.workerIndex,
      testInfo.retry,
      Date.now().toString(36),
    ]
      .join('-')
      .toUpperCase();
    // Build and save in the editor, then read the library's own copy.
    const saved = await buildAndSave(page, variant);
    const revision = await savedRevision(page, saved);
    expect(armorTotal(revision.armor.allocation)).toBe(CUSTOM_TOTAL);
    const catalog = await request.get('/api/units/custom/combat-catalog');
    expect(catalog.ok()).toBe(true);
    expect((await catalog.json()).customCombatRefs).toContain(saved.id);

    // Reopen on a profile with no drafts, so only the library can answer.
    const clean = await browser.newContext({
      baseURL: testInfo.project.use.baseURL,
      serviceWorkers: 'block',
    });
    try {
      await reopenAndReadSheet(await clean.newPage(), saved);
    } finally {
      await clean.close();
    }

    // Enroll the saved revision. The campaign pins that exact construction.
    const desk = await createCustomCompany(page, saved);
    expect(desk.units).toHaveLength(1);
    const enrolled = seatOf(desk, desk.units[0].unit.unitId);
    const { unitId, pilotId } = enrolled.unit;
    expect(enrolled.unit).toMatchObject({
      unitName: saved.name,
      unitRef: saved.id,
      unitSource: 'custom',
      sourceVersion: saved.version,
    });
    expect(enrolled.status).not.toBe('blocked');
    expect(enrolled.limits.designRevision).toEqual({
      unitRef: saved.id,
      version: saved.version,
    });
    expect(armorTotal(enrolled.limits.maxArmorPerLocation)).toBe(CUSTOM_TOTAL);
    const pinned = pinnedConstruction(desk.campaignId, unitId);
    expect(pinned).toMatchObject({
      unit_ref: saved.id,
      unit_source: 'custom',
      source_version: saved.version,
    });
    expect(JSON.parse(pinned!.data)).toMatchObject({
      armor: revision.armor,
      heatSinks: revision.heatSinks,
      equipment: revision.equipment,
    });
    const construction = designs(desk);

    // First deployment opens at the design's own maxima.
    await stage(page, desk, unitId);
    const first = await launch(page);
    checkOpening(desk, unitId, first);
    const opening = deployedFor(first, pilotId);
    expectAtlasEquipment(first, opening.id);
    expect(opening.unitRef).toBe(saved.id);
    expect(opening.customUnitDefinition).toMatchObject({
      id: saved.id,
      model: saved.variant,
    });
    expect(opening.campaignCondition).toEqual({
      pilotWounds: desk.pilots.find((p) => p.pilotId === pilotId)!.wounds,
      heat: 0,
      armor: enrolled.limits.maxArmorPerLocation,
      structure: enrolled.limits.maxStructurePerLocation,
      ammo: enrolled.limits.maxAmmoPerBin,
    });

    // The manual turn includes the first accepted move; then finish.
    await playManually(page, first);
    const final = await finish(page);
    expect(final.session.id).toBe(first.session.id);
    const checkFinal = await recordedCondition(page, final);
    const { receipt } = await command(page, 'Apply', 'Apply battle result');
    await expect(page.getByTestId('solo-review-receipt')).toBeVisible();
    const returned = await command(page, 'Desk', 'Return to campaign');
    checkFinal(returned.desk, receipt);
    await checkSettledDesk(page, desk, returned.desk, receipt);

    // Reload the campaign from the list in a new tab.
    const context = page.context();
    await page.close();
    const next = await context.newPage();
    const reloaded = await openCompany(next, desk.campaignId);
    expect(reloaded).toEqual(returned.desk);
    expect(designs(reloaded)).toBe(construction);
    expect(await savedRevision(next, saved)).toEqual(revision);

    const pinnedAfterFirst = pinnedConstruction(desk.campaignId, unitId);
    expect(pinnedAfterFirst).toEqual(pinned);

    // The saved condition belongs to the first battle and decides the verdict.
    let settled = seatOf(reloaded, unitId);
    const condition = settled.condition!;
    expect(condition).toBeDefined();
    expect(condition.lastCombatOutcomeId).toBe(first.session.id);
    expect(settled.unit).toMatchObject({
      unitRef: saved.id,
      sourceVersion: saved.version,
      pilotId,
    });
    const wear = wearOf(settled);
    testInfo.annotations.push({
      type: 'first battle wear',
      description: JSON.stringify(wear),
    });
    const unitBlockers = settled.reasons.filter(
      (r) => r.severity === 'blocker' && r.code !== 'pilot_unavailable',
    );
    expectWearVerdict(reloaded, settled);
    let available = reloaded;
    if (unitBlockers.length > 0) {
      expect(wear.hull).toBe(true);
      const service = reloaded.recovery?.find(
        (row) => row.kind === 'service' && row.unitId === unitId,
      );
      expect(
        service,
        unitBlockers.map((r) => r.message).join(' '),
      ).toBeDefined();
      expect(service!.blocked).toBeUndefined();
      await next.getByTestId('recovery-choice').selectOption(service!.id);
      const { desk: repaired } = await after(next, 'Recover', () =>
        next.getByTestId('confirm-recovery').click(),
      );
      expect(repaired.balance).toBe(reloaded.balance - service!.cost);
      expect(repaired.currentDate).toBe(service!.endsOn);
      expect(repaired.repairs).toHaveLength(0);
      available = repaired;
      settled = seatOf(available, unitId);
      expect(settled.condition).toMatchObject({
        currentArmorPerLocation: enrolled.limits.maxArmorPerLocation,
        currentStructurePerLocation: enrolled.limits.maxStructurePerLocation,
        ammoRemaining: enrolled.limits.maxAmmoPerBin,
        heatEnd: 0,
      });
    }
    const savedCondition = settled.condition!;

    // An unfit pilot gives the seat to the reserve. The unit is untouched.
    const veteran = pilotOf(available, pilotId);
    const reserve = reloaded.pilots.find((p) => p.pilotId !== pilotId)!;
    expect(pilotOf(reloaded, reserve.pilotId)).toEqual(
      pilotOf(desk, reserve.pilotId),
    );
    let ready = available;
    let crew = pilotId;
    if (veteran.status === 'active') {
      expect(settled.reasons.map((r) => r.code)).not.toContain(
        'pilot_unavailable',
      );
      testInfo.annotations.push({
        type: 'pilot',
        description: `fit with ${veteran.wounds} wounds`,
      });
    } else {
      expect(veteran.wounds).toBeGreaterThan(0);
      expect(
        settled.reasons
          .filter((r) => r.severity === 'blocker')
          .map((r) => r.code),
      ).toEqual(['pilot_unavailable']);
      ready = await seatReserve(next, unitId, reserve.pilotId);
      crew = reserve.pilotId;
      const reseated = seatOf(ready, unitId);
      expect(reseated.status).not.toBe('blocked');
      expect(reseated.condition).toEqual(savedCondition);
      expect(ready.repairs).toEqual(available.repairs);
      expect(ready.receipts).toEqual(reloaded.receipts);
      expect(ready.balance).toBe(available.balance);
      testInfo.annotations.push({
        type: 'pilot',
        description: `${veteran.status} after ${veteran.wounds} wounds; reserve seated`,
      });
    }
    const crewWounds = pilotOf(ready, crew).wounds;

    // The second deployment opens at the exact saved condition.
    await stage(next, ready, unitId);
    const second = await launch(next);
    expect(second.session.id).not.toBe(first.session.id);
    checkOpening(ready, unitId, second);
    const redeployed = deployedFor(second, crew);
    expectAtlasEquipment(second, redeployed.id);
    expect(redeployed.unitRef).toBe(saved.id);
    expect(redeployed.customUnitDefinition).toEqual(
      opening.customUnitDefinition,
    );
    expect(redeployed.campaignCondition).toEqual({
      pilotWounds: crewWounds,
      heat: savedCondition.heatEnd,
      armor: savedCondition.currentArmorPerLocation,
      structure: savedCondition.currentStructurePerLocation,
      ammo: savedCondition.ammoRemaining,
    });

    // Finish and settle the second mission in the browser.
    const last = await finish(next);
    expect(last.session.id).toBe(second.session.id);
    const checkLast = await recordedCondition(next, last);
    const applied = await command(next, 'Apply', 'Apply battle result');
    await expect(next.getByTestId('solo-review-receipt')).toBeVisible();
    const closed = await command(next, 'Desk', 'Return to campaign');
    checkLast(closed.desk, applied.receipt);
    await checkSettledDesk(next, ready, closed.desk, applied.receipt);
    expect(applied.receipt.pilotIds).toEqual([crew]);
    expect(seatOf(closed.desk, unitId).condition?.lastCombatOutcomeId).toBe(
      second.session.id,
    );

    // Both histories are kept and every earlier company row is unchanged.
    expect(closed.desk.receipts).toEqual([receipt, applied.receipt]);
    for (const battle of [first, second])
      expect(
        closed.desk.missions.filter(
          (m) => m.gameSessionId === battle.session.id,
        ),
      ).toHaveLength(1);
    expect(closed.desk.missions).toEqual(
      expect.arrayContaining(ready.missions),
    );
    expect(closed.desk.transactions).toEqual(
      expect.arrayContaining(ready.transactions),
    );
    expect(closed.desk.salvage[first.session.id]).toEqual(
      ready.salvage[first.session.id],
    );
    expect(designs(closed.desk)).toBe(construction);
    expect(pinnedConstruction(desk.campaignId, unitId)).toEqual(pinned);
    expect(await savedRevision(next, saved)).toEqual(revision);

    // A cold reopen shows the same desk and replays both recorded battles.
    await next.close();
    const review = await context.newPage();
    const reopened = await openCompany(review, desk.campaignId);
    expect(reopened).toEqual(closed.desk);
    await expectMissionHistory(review, [final, last], reopened);
    await review.close();
  });
});
