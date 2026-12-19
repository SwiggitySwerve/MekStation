/**
 * Tactical pre-serialization privacy browser acceptance (privacy pack).
 *
 * Two isolated player browser contexts on the TACTICAL match channel,
 * with a raw-wire tap on each page that records EVERY server -> client
 * frame. Matches run turn sequence version 4 (see SEALED UNDER VERSION 4
 * below): the sealed choice in E2E-20/21/22/26/27 is a real weapon
 * attack declared through the shooter's own Target control. Every
 * negative assertion is absence-safe.
 *
 * PROVEN HERE (letters quoted from
 * openspec/changes/harden-gm-two-player-campaign-sessions/specs/e2e-testing/spec.md):
 *
 * E2E-20: "WHEN Player 1 submits a sealed choice THEN Player 1 and the
 *   GM MAY see it while Player 2 artifacts SHALL contain neither the
 *   choice nor an inferable sequence gap."
 * E2E-21: "WHEN Player 2 submits a sealed choice THEN Player 2 and the
 *   GM MAY see it while Player 1 artifacts SHALL contain neither the
 *   choice nor an inferable sequence gap."
 * E2E-23: "WHEN a normal public movement, attack, damage, or phase fact
 *   commits THEN eligible contexts SHALL render it without another GM
 *   approval step."
 * E2E-24: "WHEN one authoritative event has different visibility for
 *   Player 1 and Player 2 THEN the captured projector objects, frames,
 *   DOM, and projection digests SHALL prove distinct valid player
 *   views."
 * E2E-27: "WHEN the harness scans player projector objects, frames,
 *   recovery payloads, history, DOM, and export THEN no forbidden
 *   GM-private field, private identifier, authority sequence, or
 *   inferable hidden-event gap SHALL appear."
 *
 * E2E-22: "WHEN the authority finalizes the sealed phase THEN eligible
 *   contexts SHALL receive the authorized reveal from committed viewer
 *   delivery streams."
 * E2E-26: "WHEN a player reconnects and replays events previously
 *   delivered live THEN replay and live payload fields plus projection
 *   digests SHALL be equivalent for that player."
 *
 * THE DEFECT THOSE TWO MEASURED, AND THE FIX THEY NOW PIN: the sealed
 * reveal used to republish the SESSION's copy of the declaration rather
 * than the COMMITTED one. `ServerMatchHostIntent` stamps `intentId` into
 * the first event of an accepted batch via `stampIntentIdOnNewEvents`
 * and hands that STAMPED copy to `commitThenPublish`, which persists AND
 * live-broadcasts it; the stamp is a copy, so the engine's in-memory
 * event log keeps the pre-stamp original. `broadcastEventInMode` sourced
 * the reveal from `ctx.session.getSession().events`, so the
 * late-delivered frame was the unstamped one: measured live in Chromium,
 * the reveal Player 1 received for Player 2's declaration differed from
 * the copy Player 2 was delivered live by exactly `intentId`, and after
 * a Player 2 reconnect the REPLAYED copy carried `intentId` while the
 * live reveal had not - live and replay payloads were not equivalent for
 * that viewer, which is precisely what E2E-26 forbids.
 * `ServerMatchHostEvents.committedDeclarations` now resolves every
 * selected declaration to its committed store row before publishing it,
 * and fails closed (no reveal) on a row it cannot read rather than
 * revealing a payload no surface committed.
 *
 * NAMED, NOT CLAIMED - WHETHER A NON-ACTOR SHOULD SEE `intentId` AT ALL:
 * the two rows below assert that the reveal, the actor's live frame and
 * the viewer's replay all carry the SAME payload, which is the letter of
 * E2E-22/E2E-26. They deliberately do not assert what that payload may
 * contain. `intentId` is the actor's client-generated command id, echoed
 * so the ACTOR's client can settle its pending intent
 * (`src/lib/multiplayer/client.ts` `settlePendingIntent`), and today it
 * rides EVERY live frame to EVERY attached viewer - not just reveals -
 * because `commitThenPublish` broadcasts one stamped copy to all
 * sockets. Withholding it from non-issuers is therefore a systemic
 * projector rule, not a reveal-path rule, and `ViewerFrameProjector`
 * has no issuer identity to key it on today
 * (`AUTHORITY_ONLY_EVENT_FIELDS` is a top-level-field list; `intentId`
 * lives inside `payload`). Reported as its own finding rather than
 * half-implemented here.
 *
 * E2E-19 requires a lobby rewind preview, its GM-only draft readback,
 *   a recursively payload-free player read, audited access attempts,
 *   and no draft text in the player's timeline, export, board or wire.
 * E2E-25 requires the lobby's typed private reason, preview and approve,
 *   the committed status, the player's restored Initiative phase and
 *   activated history branch, and private reason persistence with no
 *   reason in player views. The commit returns no ref: the read-only
 *   SQLite evidence reader discovers its gm-reason row in mekstation.db,
 *   then the same private-preview route re-authorizes the read.
 * Both rows require the ladder's journal fixture arm - the runner arms
 *   `privacy-pack` the way it arms `authority-recovery`. Neither row
 *   establishes production cutover, fog support or a non-playing GM
 *   seat.
 *
 * WHAT E2E-19 PROVES, measured green under the arm on 2026-09-22: the
 *   lobby's rewind preview answers 200 and the draft it stores is
 *   readable ONLY as the GM. The GM read of the returned opaque ref
 *   returns exactly one `gm-draft` record whose payload carries the
 *   derived summary; the seated player's read of the SAME ref returns
 *   the record with no `payload` key at any depth; `private_access_
 *   audit` holds a `granted` row for the GM and a `denied` row for the
 *   player on that ref; the player's DOM, wire frames, timeline and
 *   export contain neither the draft summary nor the ref; and the
 *   match's durable counts are unchanged across the whole row. That is
 *   the draft-privacy letter on this channel, end to end.
 *
 * OTHER COVERAGE LIMITS:
 * E2E-29 and E2E-30 have MOVED, not vanished: proposals, vetoes and GM
 *   review items are CAMPAIGN-channel frames (`CampaignProposal` /
 *   `CampaignDecision` in `@/types/multiplayer/Protocol`); no tactical
 *   frame carries a proposal, and this pack's fixture mints no GM
 *   context (see ROLE HONESTY below). Both rows run live, as plain rows
 *   with no expected-failure mark, on the campaign-channel rig in
 *   `e2e/gm-two-player-proposals.pack.spec.ts` (runner group
 *   `proposal-pack`): E2E-30 at line 49 and E2E-29 at line 177 of that
 *   file, both measured passing on 2026-09-25. That file's header states
 *   what each row proves.
 * E2E-28 ("unauthorized access fails before fan-out"): this row is the
 *   HTTP API + export slice of the letter — seated GET /export and
 *   /timeline agree on timelineDigest, and the same URLs refuse a
 *   missing bearer (401 {error}) and a stranger (403 {error}) without
 *   writing a new outbox or domain-event row. Unauthorized GM commands
 *   and WS-unauthorized are not this row.
 *
 * ROLE HONESTY (bounds every letter above): the tactical channel mints
 * NO `role: 'gm'` viewer. `MatchSeatMembershipSource.lookupMembership`
 * returns `role: 'player'` for every seat it can produce, spectator
 * seats included, so "the GM MAY see it" in E2E-20/21 has no tactical
 * counterpart to assert. The host is separately authorized as GM on
 * the rewind and private-preview HTTP routes used by E2E-19/25.
 * The live-wire assertions cover the half this channel owns: the
 * authority `sequence`, `visibility` and `privateRecordRef` fields that
 * `ViewerFrameProjector` strips before serialization, and the
 * no-inferable-gap law that `ViewerDeliveryCursors` enforces.
 *
 * SEALED UNDER VERSION 4 (`sequencedTurns`): a unit's movement lock
 * commits its move, so a `MovementDeclared` is PUBLIC to an entitled
 * viewer from that lock on (`createSealedChoiceReveal` in
 * `src/lib/gameplay/sealedChoices.ts`). A move is therefore no longer a
 * secret, and E2E-20 asserts the opposite of the old sealed-Move clause:
 * the mover's declaration reaches the opponent with its lock and BOTH
 * boards render the token at the destination. A weapon attack stays
 * sealed: `AttackDeclared` is delivered to its shooter only, while the
 * public `AttackLocked` names the unit and nothing else, until the last
 * active unit's lock appends `AttacksRevealed`; shots resolve when the
 * phase closes. The rows below let the initiative winner put one seat
 * first (`advanceToMovement(first, second)`), have that seat declare a
 * real attack through its own Target control, then prove the opponent
 * holds neither the declaration, its weapons, its target nor a delivery
 * gap until that opponent passes its own activation.
 *
 * WHY THE MOVE IS A WIRE-LEVEL INTENT: declaring through the UI needs a
 * unit selection AND a hex selection, and those hex cells carry no
 * stable per-hex click locator, so the E2E-20 move is a real `Intent`
 * envelope through the mover's own socket - the server path under test
 * (ownership, engine dispatch, audience catalog, delivery numbering) is
 * identical. The attack needs no such route: the shooter's Target
 * select and `declare-attack-button` are what a player uses, and the
 * server expands "all available shots" into concrete weapon ids that
 * the shooter's own declaration names.
 *
 * WHY E2E-20 OPENS A RADIUS-6 MAP: on radius 4 the deploy rows sit off
 * the grid and the engine prices every step off them as blocked
 * (`movement_invalid / TerrainBlocked`). On radius 6 the host's unit
 * walks one hex straight ahead (`-2,5 -> -2,4`). The row first proves
 * the engine accepted the `Move` as sent and that `to` differs from the
 * public deploy hex, so the board clause cannot pass on an unmoved
 * token. Every other row keeps radius 4, where the hosted packs already
 * measure both units in weapon range.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 *
 * @tags @privacy-pack @tactical @E2E-19 @E2E-20 @E2E-21 @E2E-22 @E2E-23
 * @tags @E2E-24 @E2E-25 @E2E-26 @E2E-27 @E2E-28
 */

import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type Locator,
  type Page,
  type WebSocketRoute,
} from '@playwright/test';
import path from 'node:path';

import { AXIAL_DIRECTION_DELTAS } from '@/types/gameplay/HexGridInterfaces';

import { openSqliteEvidenceReader } from './fixtures/sqliteEvidenceReader';
import {
  advancePhase,
  advanceToMovement,
  deleteIdentities,
  e2eRunId,
  markReady,
  openContextPage,
  pass,
  passActivation,
  passActivations,
  seedIdentity,
} from './helpers/gmTwoPlayerMatchFlow';
import {
  aimWheelAtFirstTarget,
  battleAdvance,
  battleMenu,
  battlePanel,
  closeBattlePanel,
  openBattleDetails,
  reviewShots,
} from './helpers/sharedBattle';

const HOST_PASSWORD = 'HostPassword123!';
const GUEST_PASSWORD = 'GuestPassword123!';
const MOVEMENT_DECLARED = 'movement_declared';
const MOVEMENT_LOCKED = 'movement_locked';
const PHASE_CHANGED = 'phase_changed';
const ATTACK_DECLARED = 'attack_declared';
const ATTACK_LOCKED = 'attack_locked';
const ATTACK_RESOLVED = 'attack_resolved';
const ATTACKS_REVEALED = 'attacks_revealed';
/** The UI selection the host expands into concrete weapon ids. */
const ALL_AVAILABLE_WEAPONS = 'all-weapons';
/** How the battle history renders one `AttackDeclared` row. */
const ATTACK_HISTORY_TEXT = 'Attack declared';
/** Fields `ViewerFrameProjector` removes before a player frame serializes. */
const AUTHORITY_ONLY_EVENT_FIELDS = [
  'sequence',
  'visibility',
  'privateRecordRef',
] as const;
/** Replay envelope members that are GM/authority projections only. */
const AUTHORITY_ONLY_REPLAY_FIELDS = ['fromSeq', 'toSeq'] as const;
/** A hold long enough for a leaked frame to have arrived if one existed. */
const WITHHOLD_HOLD_MS = 2_500;
/** The map radius every row's lobby is created with unless it says otherwise. */
const DEFAULT_MAP_RADIUS = 4;
/**
 * The map radius of the public-Move row (E2E-20): the smallest that
 * gives a deploy hex a one-step on-grid destination straight ahead.
 */
const MOVE_MAP_RADIUS = 6;

type WireFrame = Record<string, unknown>;
type Token = { readonly token: string; readonly playerId: string };
type Match = { readonly matchId: string; readonly roomCode: string };
type Side = 'player' | 'opponent';
/** Which seat the initiative winner puts first. */
type Seat = 'host' | 'guest';
type Hex = { readonly q: number; readonly r: number };

interface IWireTap {
  /** Every server -> client frame this page received, in arrival order. */
  readonly frames: readonly WireFrame[];
  /** Envelope identity harvested from the page's own outbound frames. */
  readonly identity: {
    readonly matchId: string;
    readonly playerId: string;
  } | null;
  /** Sends one envelope to the server through this page's own socket. */
  send(envelope: Record<string, unknown>): void;
}

/** One seat's page, wire and own unit. */
interface ISeatView {
  readonly page: Page;
  readonly tap: IWireTap;
  readonly unitId: string;
}

/** A committed sealed shot, read off its shooter's own delivery. */
interface IShot {
  readonly declaration: WireFrame;
  readonly id: string;
  readonly attackerId: string;
  readonly targetId: string;
  readonly weapons: readonly string[];
}

interface IFixture {
  readonly hostPage: Page;
  readonly guestPage: Page;
  readonly hostTap: IWireTap;
  readonly guestTap: IWireTap;
  readonly matchId: string;
  readonly mapRadius: number;
  /** The seat that acts first in movement and shooting. */
  readonly first: Seat;
  readonly hostToken: Token;
  readonly guestToken: Token;
  readonly cleanup: () => Promise<void>;
}

test.describe('tactical pre-serialization privacy', () => {
  test('E2E-19 unfinalized GM draft has only a private payload @E2E-19', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const fixture = await openPrivacyFixture(browser, request, 'Privacy Draft');
    try {
      const before = matchDurableCounts(fixture.matchId);
      const preview = await previewCorrection(fixture);
      expect(preview.status(), await preview.text()).toBe(200);
      const body = await preview.json();
      expect(body.kind).toBe('preview');
      expect(body.privateRefs.preview).toEqual(expect.any(String));
      const ref = body.privateRefs.preview as string;
      const leaf = `private-preview?ref=${encodeURIComponent(ref)}`;
      const gm = await privateView(request, fixture, fixture.hostToken, leaf);
      expect(gm.privateRecords).toHaveLength(1);
      expect(gm.privateRecords[0]).toMatchObject({
        opaqueRef: ref,
        recordKind: 'gm-draft',
        payload: expect.any(String),
      });
      const draft = JSON.parse(gm.privateRecords[0].payload).derivedSummary;
      expect(draft).toMatch(/^GM rewind preview to revision \d+$/);
      const player = await privateView(
        request,
        fixture,
        fixture.guestToken,
        leaf,
      );
      expect(player.privateRecords).toHaveLength(1);
      expect(player.privateRecords[0].opaqueRef).toBe(ref);
      expect(jsonKeys(player)).not.toContain('payload');
      const accesses = privateEvidence<{
        actor_principal_id: string;
        result: string;
      }>(
        'SELECT actor_principal_id, result FROM private_access_audit WHERE opaque_ref = ? AND purpose = ?',
        [ref, 'export-attempt'],
      );
      expect(accesses).toEqual(
        expect.arrayContaining([
          { actor_principal_id: fixture.hostToken.playerId, result: 'granted' },
          { actor_principal_id: fixture.guestToken.playerId, result: 'denied' },
        ]),
      );
      for (const view of await playerViews(request, fixture)) {
        expect(view).not.toContain(draft);
        expect(view).not.toContain(ref);
      }
      expect(matchDurableCounts(fixture.matchId)).toEqual(before);
    } finally {
      await fixture.cleanup();
    }
  });

  test('E2E-25 approved correction keeps its reason private @E2E-25', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const fixture = await openPrivacyFixture(
      browser,
      request,
      'Privacy Reason',
    );
    try {
      const reason = `Private correction ${crypto.randomUUID()}`;
      await openBattleDetails(fixture.hostPage, 'Match details');
      await fixture.hostPage
        .getByTestId('networked-gm-private-reason')
        .fill(reason);
      const preview = await previewCorrection(fixture);
      // Hard: the lobby now names the journal head this preview needs, so a
      // refused preview is a product blocker and there is nothing further
      // down this row worth measuring past it.
      expect(preview.status(), await preview.text()).toBe(200);
      const committedResponse = fixture.hostPage.waitForResponse(
        (response) =>
          response
            .url()
            .endsWith(`/api/matches/${fixture.matchId}/rewind-commit`) &&
          response.request().method() === 'POST',
      );
      await fixture.hostPage.getByTestId('networked-gm-approve-btn').click();
      const committed = await committedResponse;
      expect(committed.request().postDataJSON().reason).toBe(reason);
      expect(committed.status(), await committed.text()).toBe(200);
      const result = await committed.json();
      expect(result.kind).toBe('committed');
      expect(result.activatedBranchId).toEqual(expect.any(String));
      expect(result.activatedBranchId).not.toBe(result.priorBranchId);
      await expect(
        fixture.hostPage.getByTestId('networked-gm-correction-status'),
      ).toContainText('Rewind committed.');
      await expect(fixture.guestPage.getByTestId('phase-name')).toContainText(
        /Initiative/i,
        { timeout: 30_000 },
      );
      for (const leaf of ['timeline', 'export?streamType=match']) {
        const view = await privateView(
          request,
          fixture,
          fixture.guestToken,
          leaf,
        );
        expect(view.lineage.effectiveHead.branchId).toBe(
          result.activatedBranchId,
        );
        expect(view.lineage.transitions).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              fromBranchId: result.priorBranchId,
              toBranchId: result.activatedBranchId,
            }),
          ]),
        );
      }
      for (const view of await playerViews(request, fixture)) {
        expect(view).not.toContain(reason);
      }
      // The commit intentionally returns no private ref or list endpoint.
      const records = privateEvidence<{ opaque_ref: string; payload: string }>(
        'SELECT opaque_ref, payload FROM private_record WHERE campaign_session_id = ? AND record_kind = ?',
        [fixture.matchId, 'gm-reason'],
      );
      expect(records).toHaveLength(1);
      expect(records[0].payload).toBe(reason);
      const leaf = `private-preview?ref=${encodeURIComponent(records[0].opaque_ref)}`;
      const gm = await privateView(request, fixture, fixture.hostToken, leaf);
      expect(gm.privateRecords).toEqual([
        expect.objectContaining({ payload: reason }),
      ]);
      const player = await privateView(
        request,
        fixture,
        fixture.guestToken,
        leaf,
      );
      expect(JSON.stringify(player)).not.toContain(reason);
      expect(jsonKeys(player.privateRecords)).not.toContain('payload');
    } finally {
      await fixture.cleanup();
    }
  });

  test('E2E-20 Player 1 sealed choice reaches neither Player 2 wire nor board @E2E-20 @E2E-23 @E2E-24', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const fixture = await openPrivacyFixture(
      browser,
      request,
      'Privacy A',
      MOVE_MAP_RADIUS,
      'host',
    );
    try {
      const { first, second } = await seatsInOrder(fixture);

      // E2E-23, the movement half: under version 4 the mover's lock
      // commits its move, so the PUBLIC declaration reaches the opponent
      // with that lock and both boards show the token where it went -
      // with no approval step, and no GM control on the opponent.
      const movesLockedBefore = frameCountOfType(second.tap, MOVEMENT_LOCKED);
      const plan = await planMove(
        first.page,
        second.page,
        first.unitId,
        fixture.mapRadius,
      );
      declareMove(first.tap, first.unitId, plan);
      const move = await awaitDeclarationOf(
        first.tap,
        MOVEMENT_DECLARED,
        first.unitId,
      );
      expectMoveAsPlanned(move, first.unitId, plan);
      await expect
        .poll(() => countEventId(second.tap.frames, eventId(move)), {
          timeout: 15_000,
        })
        .toBe(1);
      expect(payloadOfEventId(second.tap.frames, eventId(move))).toEqual(
        payloadOfEvent(move),
      );
      expect(frameCountOfType(second.tap, MOVEMENT_LOCKED)).toBeGreaterThan(
        movesLockedBefore,
      );
      for (const page of [first.page, second.page]) {
        const token = page.getByTestId(`unit-token-${first.unitId}`);
        await expect(token).toHaveCount(1);
        await expect(token).toHaveAttribute(
          'data-token-map-position',
          hexText(plan.to),
          { timeout: 15_000 },
        );
      }
      // Open the guest's Match details so the absence below is a real
      // check of the panel the host's controls live in, not a closed menu.
      await openBattleDetails(second.page, 'Match details');
      await expect(
        second.page.getByTestId('networked-surface-side'),
      ).toBeVisible();
      await expect(
        second.page.getByTestId('networked-host-gm-controls'),
      ).toHaveCount(0);
      await expect(
        second.page.getByTestId('networked-gm-approve-btn'),
      ).toHaveCount(0);
      await closeBattlePanel(second.page);
      await advanceToShooting(fixture);

      const shot = await proveShotSealedUntilPass(
        first,
        second,
        async (sealed) => {
          // E2E-23, the attack half: the PUBLIC lock of the very same
          // command reaches the opponent at once, carrying the unit only.
          const lock = lastEventOfType(second.tap, ATTACK_LOCKED);
          expect(lock).not.toBeNull();
          expect(payloadOfEvent(lock as WireFrame)).toEqual({
            unitId: sealed.attackerId,
          });

          // E2E-24: one authoritative event, two valid views. The
          // shooter's stream carries it and the opponent's does not, both
          // streams are gapless and non-empty, the harness digests differ,
          // and the shooter's own battle history shows the shot the
          // opponent's history does not.
          expect(first.tap.frames.length).toBeGreaterThan(0);
          expect(second.tap.frames.length).toBeGreaterThan(0);
          expectGaplessDelivery(first.tap);
          expect(eventIds(first.tap.frames)).toContain(sealed.id);
          expect(viewerDigest(first.tap)).not.toEqual(viewerDigest(second.tap));
          await expectHistoryHas(first.page, ATTACK_HISTORY_TEXT);
        },
      );

      // E2E-23, the phase half, asserted last so it cannot disturb the
      // sealed-window evidence above: a committed public phase fact
      // renders on the opponent with no approval interaction anywhere,
      // and the revealed shot resolves on both seats as the phase closes.
      const phasesBefore = frameCountOfType(second.tap, PHASE_CHANGED);
      await closeShooting(fixture, [shot]);
      expect(frameCountOfType(second.tap, PHASE_CHANGED)).toBeGreaterThan(
        phasesBefore,
      );
    } finally {
      await fixture.cleanup();
    }
  });

  test('E2E-21 Player 2 sealed choice reaches neither Player 1 wire nor board @E2E-21', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    // The initiative winner puts the GUEST first, so Player 2 shoots
    // while Player 1's own activation is still pending.
    const fixture = await openPrivacyFixture(
      browser,
      request,
      'Privacy B',
      DEFAULT_MAP_RADIUS,
      'guest',
    );
    try {
      const { first, second } = await seatsInOrder(fixture);
      expect(first.page).toBe(fixture.guestPage);
      await advanceToShooting(fixture);
      await proveShotSealedUntilPass(first, second, async (shot) => {
        // Player 2's OWN artifacts do carry it, so the withholding is an
        // audience decision and not a lost frame.
        expect(eventIds(first.tap.frames)).toContain(shot.id);
        expectGaplessDelivery(first.tap);
        await expectHistoryHas(first.page, ATTACK_HISTORY_TEXT);
      });
    } finally {
      await fixture.cleanup();
    }
  });

  test('E2E-27 no player surface carries an authority identifier or an inferable gap @E2E-27', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const fixture = await openPrivacyFixture(browser, request, 'Privacy D');
    try {
      const { first, second } = await seatsInOrder(fixture);
      await advanceToShooting(fixture);
      // Both seats fire, so each surface holds a sealed declaration of its
      // own, the other side's reveal and the phase-close results.
      const firstShot = await declareShot(first, second);
      const secondShot = await declareShot(second, first);
      for (const [viewer, shot] of [
        [second, firstShot],
        [first, secondShot],
      ] as const) {
        await expect
          .poll(() => countEventId(viewer.tap.frames, shot.id), {
            timeout: 30_000,
          })
          .toBe(1);
      }
      await closeShooting(fixture, [firstShot, secondShot]);

      for (const tap of [fixture.hostTap, fixture.guestTap]) {
        expect(tap.frames.length).toBeGreaterThan(0);
        expectNoAuthorityFields(tap);
        expectGaplessDelivery(tap);
      }

      // Rendered DOM and browser history state are scanned for the same
      // forbidden names. `page.content()` is the serialized surface a
      // viewer could read out of their own browser.
      for (const page of [fixture.hostPage, fixture.guestPage]) {
        const rendered = await page.content();
        for (const field of AUTHORITY_ONLY_EVENT_FIELDS) {
          expect(rendered).not.toContain(`"${field}"`);
        }
        const historyState = await page.evaluate(() =>
          JSON.stringify(window.history.state ?? null),
        );
        for (const field of AUTHORITY_ONLY_EVENT_FIELDS) {
          expect(historyState).not.toContain(field);
        }
      }
    } finally {
      await fixture.cleanup();
    }
  });

  test('E2E-22 finalization reveals the COMMITTED declaration on the opponent delivery stream @E2E-22', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const fixture = await openPrivacyFixture(browser, request, 'Privacy E');
    try {
      const { first, second } = await seatsInOrder(fixture);
      await advanceToShooting(fixture);
      // Withheld before the reveal, then (a) delivered exactly once,
      // (b) byte-identical to the shooter's committed copy, and (c) on
      // the opponent's own gapless delivery stream.
      const shot = await proveShotSealedUntilPass(first, second);

      // Shots resolve when the phase closes, not at the reveal: neither
      // seat holds a result yet, and the close resolves the revealed
      // shot on both.
      await closeShooting(fixture, [shot]);
      expectGaplessDelivery(second.tap);
    } finally {
      await fixture.cleanup();
    }
  });

  test('E2E-26 a reconnecting player replays exactly what it was delivered live @E2E-26', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const fixture = await openPrivacyFixture(browser, request, 'Privacy F');
    try {
      const { first, second } = await seatsInOrder(fixture);
      await advanceToShooting(fixture);
      const shot = await declareShot(first, second);
      await passActivation(second.page);
      await expect
        .poll(() => countEventId(second.tap.frames, shot.id), {
          timeout: 30_000,
        })
        .toBe(1);
      await closeShooting(fixture, [shot]);

      const liveReview = await reviewShots(second.page);
      const liveShot = await liveReview.locator('p').first().innerText();
      const liveOutcome = await liveReview
        .getByTestId('shot-outcome')
        .innerText();
      expect(liveShot).toMatch(/rolled \d+, needed \d+\+/);
      expect(liveOutcome.trim()).not.toBe('');

      // Everything this viewer HELD from live delivery, captured before
      // the reconnect so the two windows cannot contaminate each other.
      const livePayloads = payloadsByEventId(second.tap.frames);
      const liveFrameCount = second.tap.frames.length;

      // A hard reload is a real reconnect: the client keeps no lastSeq
      // across it, so the authority answers SessionJoin with a full
      // replay of what this viewer may hold. MEASURED: the active match
      // route recovers by durable session identity without a second
      // vault unlock (E2E-17's letter), so this waits for the surface
      // itself rather than driving the unlock form - a re-introduced
      // unlock step would fail this wait loudly instead of being
      // papered over by a conditional.
      await second.page.reload({ waitUntil: 'domcontentloaded' });
      await expect(
        second.page.getByTestId('networked-game-surface'),
      ).toBeVisible({ timeout: 60_000 });
      await expect
        .poll(
          () => countEventId(second.tap.frames.slice(liveFrameCount), shot.id),
          { timeout: 60_000 },
        )
        .toBeGreaterThan(0);
      await second.page.waitForTimeout(WITHHOLD_HOLD_MS);

      const replayPayloads = payloadsByEventId(
        second.tap.frames.slice(liveFrameCount),
      );
      // The revealed shot and its resolution are in BOTH windows, so the
      // comparison below is not vacuously true over an empty intersection.
      const resolved = resolutionIdsOf(second.tap.frames, shot);
      expect(resolved.length).toBeGreaterThan(0);
      for (const id of [shot.id, ...resolved]) {
        expect(Object.keys(livePayloads)).toContain(id);
        expect(Object.keys(replayPayloads)).toContain(id);
      }

      // "replay and live payload fields ... SHALL be equivalent": every
      // event this viewer holds twice carries identical payload fields.
      const shared = Object.keys(livePayloads).filter((id) =>
        Object.hasOwn(replayPayloads, id),
      );
      expect(shared.length).toBeGreaterThan(1);
      for (const id of shared) {
        expect(replayPayloads[id]).toEqual(livePayloads[id]);
      }

      // "... plus projection digests": one digest over the whole shared
      // slice, so a single differing field anywhere fails the row even
      // if the per-event loop above were ever narrowed.
      expect(payloadDigest(replayPayloads, shared)).toEqual(
        payloadDigest(livePayloads, shared),
      );

      // Reload closes the review. Reopen it and compare the visible roll
      // and outcome as well as the recorded payloads.
      const recovered = await reviewShots(second.page);
      await expect(recovered.locator('p').first()).toHaveText(liveShot);
      await expect(recovered.getByTestId('shot-outcome')).toHaveText(
        liveOutcome,
      );
      await closeBattlePanel(second.page);
      await expectHistoryHas(second.page, ATTACK_HISTORY_TEXT);
    } finally {
      await fixture.cleanup();
    }
  });

  test('E2E-28 seated export and timeline agree; strangers fail before fan-out @E2E-28', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const fixture = await openPrivacyFixture(browser, request, 'Privacy G');
    const strangerIds: string[] = [];
    try {
      const before = matchDurableCounts(fixture.matchId);
      const seated = {
        Authorization: `Bearer ${fixture.hostToken.token}`,
      };
      const exportUrl = `/api/matches/${fixture.matchId}/export?streamType=match`;
      const timelineUrl = `/api/matches/${fixture.matchId}/timeline`;

      const seatedExport = await request.get(exportUrl, { headers: seated });
      const seatedTimeline = await request.get(timelineUrl, {
        headers: seated,
      });
      expect(seatedExport.status()).toBe(200);
      expect(seatedTimeline.status()).toBe(200);
      const exportBody = (await seatedExport.json()) as {
        readonly timelineDigest?: unknown;
      };
      const timelineBody = (await seatedTimeline.json()) as {
        readonly timelineDigest?: unknown;
      };
      expect(typeof exportBody.timelineDigest).toBe('string');
      expect(exportBody.timelineDigest).toBe(timelineBody.timelineDigest);

      const anonExport = await request.get(exportUrl);
      const anonTimeline = await request.get(timelineUrl);
      expect(anonExport.status()).toBe(401);
      expect(anonTimeline.status()).toBe(401);
      expect(errorOnly(await anonExport.json())).toBe(true);
      expect(errorOnly(await anonTimeline.json())).toBe(true);

      const strangerName = `Privacy G Stranger`;
      const strangerPassword = 'StrangerPassword123!';
      const stranger = await seedIdentity(
        request,
        strangerName,
        strangerPassword,
      );
      strangerIds.push(stranger.id);
      const strangerToken = await request.post('/api/multiplayer/auth/token', {
        data: { displayName: strangerName, password: strangerPassword },
      });
      expect(strangerToken.status(), await strangerToken.text()).toBe(200);
      const strangerBody = (await strangerToken.json()) as {
        readonly token?: unknown;
      };
      if (typeof strangerBody.token !== 'string') {
        throw new Error('Stranger token response lacked a bearer');
      }
      const strangerAuth = {
        Authorization: `Bearer ${strangerBody.token}`,
      };
      const strangerExport = await request.get(exportUrl, {
        headers: strangerAuth,
      });
      const strangerTimeline = await request.get(timelineUrl, {
        headers: strangerAuth,
      });
      expect(strangerExport.status()).toBe(403);
      expect(strangerTimeline.status()).toBe(403);
      const strangerExportJson = await strangerExport.json();
      const strangerTimelineJson = await strangerTimeline.json();
      expect(errorOnly(strangerExportJson)).toBe(true);
      expect(errorOnly(strangerTimelineJson)).toBe(true);
      expect(JSON.stringify(strangerExportJson)).not.toContain(fixture.matchId);
      expect(JSON.stringify(strangerTimelineJson)).not.toContain(
        fixture.matchId,
      );

      expect(matchDurableCounts(fixture.matchId)).toEqual(before);
    } finally {
      await deleteIdentities(request, strangerIds);
      await fixture.cleanup();
    }
  });
});

// ---------------------------------------------------------------------------
// Assertions
// ---------------------------------------------------------------------------

async function previewCorrection(fixture: IFixture) {
  // Host GM controls live in the shared battle's Match details panel.
  await openBattleDetails(fixture.hostPage, 'Match details');
  const response = fixture.hostPage.waitForResponse(
    (candidate) =>
      candidate
        .url()
        .endsWith(`/api/matches/${fixture.matchId}/rewind-preview`) &&
      candidate.request().method() === 'POST',
  );
  await fixture.hostPage.getByTestId('networked-gm-preview-btn').click();
  return response;
}

async function privateView(
  request: APIRequestContext,
  fixture: IFixture,
  token: Token,
  leaf: string,
) {
  const response = await request.get(
    `/api/matches/${fixture.matchId}/${leaf}`,
    {
      headers: { Authorization: `Bearer ${token.token}` },
    },
  );
  expect(response.status(), await response.text()).toBe(200);
  return response.json();
}

async function playerViews(
  request: APIRequestContext,
  fixture: IFixture,
): Promise<string[]> {
  const views = [
    await fixture.guestPage.content(),
    JSON.stringify(fixture.guestTap.frames),
  ];
  for (const leaf of ['timeline', 'export?streamType=match']) {
    views.push(
      JSON.stringify(
        await privateView(request, fixture, fixture.guestToken, leaf),
      ),
    );
  }
  return views;
}

function jsonKeys(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(jsonKeys);
  if (!isRecord(value)) return [];
  return Object.entries(value).flatMap(([key, child]) => [
    key,
    ...jsonKeys(child),
  ]);
}

function privateEvidence<T>(
  sql: string,
  params: readonly unknown[],
): readonly T[] {
  const reader = openSqliteEvidenceReader(
    path.resolve('.sisyphus/e2e-runtime', e2eRunId(), 'mekstation.db'),
  );
  try {
    return reader.select<T>(sql, params);
  } finally {
    reader.close();
  }
}

/**
 * The no-inferable-gap law: this viewer's delivery numbers form one
 * contiguous run. Absence-safe by construction - an empty run would
 * pass, so callers that need frames assert the count separately.
 */
function expectGaplessDelivery(tap: IWireTap): void {
  const seen = deliveryNumbers(tap.frames);
  const numbers = seen
    .filter((value, index) => seen.indexOf(value) === index)
    .sort((left, right) => left - right);
  const contiguous = numbers.map((_value, index) => (numbers[0] ?? 0) + index);
  expect(numbers).toEqual(contiguous);
}

/**
 * No player frame carries an authority-only event field or an
 * authority-only replay bound. `privateRecordRef` is searched over the
 * whole serialized frame because the projector strips it recursively.
 */
function expectNoAuthorityFields(tap: IWireTap): void {
  for (const frame of tap.frames) {
    for (const event of eventsOfFrame(frame)) {
      for (const field of AUTHORITY_ONLY_EVENT_FIELDS) {
        expect(
          Object.hasOwn(event, field),
          `frame ${frameKind(frame)} event carried ${field}`,
        ).toBe(false);
      }
    }
    const kind = frameKind(frame);
    if (kind !== 'ReplayStart' && kind !== 'ReplayEnd') continue;
    for (const field of AUTHORITY_ONLY_REPLAY_FIELDS) {
      expect(Object.hasOwn(frame, field), `${kind} carried ${field}`).toBe(
        false,
      );
    }
  }
  expect(JSON.stringify(tap.frames)).not.toContain('privateRecordRef');
}

// ---------------------------------------------------------------------------
// Wire reading
// ---------------------------------------------------------------------------

/**
 * A stable harness-side digest of one viewer's projection: the ordered
 * list of (delivery number, event id, event type). The wire carries no
 * server-computed projection digest, so this is computed from the
 * captured frames and is only ever compared against another viewer's.
 */
function viewerDigest(tap: IWireTap): string {
  const rows: string[] = [];
  for (const frame of tap.frames) {
    if (frameKind(frame) !== 'Event') continue;
    const event = objectField(frame, 'event');
    if (event === null) continue;
    rows.push(
      [
        numberField(frame, 'deliverySequence') ?? -1,
        stringField(event, 'id') ?? '',
        stringField(event, 'type') ?? '',
      ].join('|'),
    );
  }
  return rows.join('\n');
}

/**
 * A stable digest over one viewer's payloads for a fixed id list.
 * Ordered by id so two capture windows that saw the same events in a
 * different frame order still compare equal - the claim is about
 * payload equivalence, not about arrival order.
 */
function payloadDigest(
  payloads: Readonly<Record<string, unknown>>,
  ids: readonly string[],
): string {
  return [...ids]
    .sort()
    .map((id) => `${id}|${JSON.stringify(payloads[id] ?? null)}`)
    .join('\n');
}

function deliveryNumbers(frames: readonly WireFrame[]): number[] {
  const numbers: number[] = [];
  for (const frame of frames) {
    if (frameKind(frame) === 'Event') {
      const value = numberField(frame, 'deliverySequence');
      if (value !== null) numbers.push(value);
      continue;
    }
    if (frameKind(frame) !== 'ReplayChunk') continue;
    const chunk = frame['deliverySequences'];
    if (!Array.isArray(chunk)) continue;
    for (const value of chunk) {
      if (typeof value === 'number') numbers.push(value);
    }
  }
  return numbers;
}

/** Every event object a frame carries, live or replayed. */
function eventsOfFrame(frame: WireFrame): readonly WireFrame[] {
  if (frameKind(frame) === 'Event') {
    const event = objectField(frame, 'event');
    return event === null ? [] : [event];
  }
  if (frameKind(frame) !== 'ReplayChunk') return [];
  const events = frame['events'];
  if (!Array.isArray(events)) return [];
  return events.filter(isRecord);
}

function eventIds(frames: readonly WireFrame[]): readonly string[] {
  const ids: string[] = [];
  for (const frame of frames) {
    for (const event of eventsOfFrame(frame)) {
      const id = stringField(event, 'id');
      if (id !== null) ids.push(id);
    }
  }
  return ids;
}

function countEventId(frames: readonly WireFrame[], id: string): number {
  return eventIds(frames).filter((candidate) => candidate === id).length;
}

function payloadsByEventId(
  frames: readonly WireFrame[],
): Readonly<Record<string, unknown>> {
  const payloads: Record<string, unknown> = {};
  for (const frame of frames) {
    for (const event of eventsOfFrame(frame)) {
      const id = stringField(event, 'id');
      if (id === null || Object.hasOwn(payloads, id)) continue;
      payloads[id] = event['payload'];
    }
  }
  return payloads;
}

function payloadOfEventId(frames: readonly WireFrame[], id: string): unknown {
  return payloadsByEventId(frames)[id];
}

function payloadOfEvent(event: WireFrame): unknown {
  return event['payload'];
}

function eventId(event: WireFrame): string {
  const id = stringField(event, 'id');
  if (id === null) throw new Error('Captured event carried no id');
  return id;
}

/** The destination hex a movement declaration commits to. */
function declaredHex(declaration: WireFrame): Hex {
  const payload = objectField(declaration, 'payload');
  const to = payload === null ? null : objectField(payload, 'to');
  const q = to === null ? null : numberField(to, 'q');
  const r = to === null ? null : numberField(to, 'r');
  if (q === null || r === null) {
    throw new Error('Sealed declaration carried no destination hex');
  }
  return { q, r };
}

/** The `data-token-map-position` spelling of a hex. */
function hexText(hex: Hex): string {
  return `${hex.q},${hex.r}`;
}

function frameCountOfType(tap: IWireTap, type: string): number {
  let count = 0;
  for (const frame of tap.frames) {
    for (const event of eventsOfFrame(frame)) {
      if (stringField(event, 'type') === type) count += 1;
    }
  }
  return count;
}

/** Compact description of everything one tap has seen, for failures. */
function wireSummary(tap: IWireTap): string {
  const types: string[] = [];
  const refusals: string[] = [];
  for (const frame of tap.frames) {
    if (frameKind(frame) === 'Error') {
      refusals.push(
        `${stringField(frame, 'code')}/${stringField(frame, 'reason')}`,
      );
    }
    for (const event of eventsOfFrame(frame)) {
      const eventType = stringField(event, 'type');
      if (eventType === null) continue;
      types.push(
        eventType === 'movement_invalid' || eventType === 'attack_invalid'
          ? `${eventType}${JSON.stringify(event['payload'])}`
          : eventType,
      );
    }
  }
  return `events=[${types.join(',')}] errors=[${refusals.join(',')}]`;
}

/**
 * Waits for THIS unit's declaration of `type` (`MovementDeclared` keyed
 * on `unitId`, `AttackDeclared` on `attackerId`) and returns it. Keyed on
 * the unit, not on arrival order, so a leaked declaration of another
 * unit can never stand in for the one under test. On timeout the poll
 * reports what the wire DID carry, so a refused intent names its own
 * typed refusal instead of a bare boolean.
 */
async function awaitDeclarationOf(
  tap: IWireTap,
  type: string,
  unitId: string,
): Promise<WireFrame> {
  await expect
    .poll(
      () =>
        firstDeclarationOf(tap, type, unitId) === null
          ? wireSummary(tap)
          : type,
      { timeout: 30_000 },
    )
    .toBe(type);
  const event = firstDeclarationOf(tap, type, unitId);
  if (event === null) throw new Error(`No ${type} of ${unitId} arrived`);
  return event;
}

function firstDeclarationOf(
  tap: IWireTap,
  type: string,
  unitId: string,
): WireFrame | null {
  for (const frame of tap.frames) {
    for (const event of eventsOfFrame(frame)) {
      if (stringField(event, 'type') !== type) continue;
      const payload = objectField(event, 'payload');
      if (payload === null) continue;
      const actor =
        stringField(payload, 'unitId') ?? stringField(payload, 'attackerId');
      if (actor === unitId) return event;
    }
  }
  return null;
}

function lastEventOfType(tap: IWireTap, type: string): WireFrame | null {
  let last: WireFrame | null = null;
  for (const frame of tap.frames) {
    for (const event of eventsOfFrame(frame)) {
      if (stringField(event, 'type') === type) last = event;
    }
  }
  return last;
}

/** Ids of the `AttackResolved` events this wire holds for one shooter. */
function resolutionIdsOf(
  frames: readonly WireFrame[],
  shot: IShot,
): readonly string[] {
  const ids: string[] = [];
  for (const frame of frames) {
    for (const event of eventsOfFrame(frame)) {
      if (stringField(event, 'type') !== ATTACK_RESOLVED) continue;
      const payload = objectField(event, 'payload');
      const id = stringField(event, 'id');
      if (
        payload !== null &&
        id !== null &&
        stringField(payload, 'attackerId') === shot.attackerId
      ) {
        ids.push(id);
      }
    }
  }
  return ids;
}

/**
 * Every place a wire names the sealed shot's identity: its shooter as an
 * `attackerId`, its target as a `targetId`, or its exact weapon list.
 * Structural, so an unrelated public string cannot match by accident.
 */
function shotTraces(frames: readonly WireFrame[], shot: IShot): string[] {
  const traces: string[] = [];
  const weapons = JSON.stringify(shot.weapons);
  const visit = (value: unknown, at: string): void => {
    if (Array.isArray(value)) {
      value.forEach((child, index) => visit(child, `${at}[${index}]`));
      return;
    }
    if (!isRecord(value)) return;
    if (value['attackerId'] === shot.attackerId)
      traces.push(`${at}.attackerId`);
    if (value['targetId'] === shot.targetId) traces.push(`${at}.targetId`);
    if (
      Array.isArray(value['weapons']) &&
      JSON.stringify(value['weapons']) === weapons
    ) {
      traces.push(`${at}.weapons`);
    }
    for (const [key, child] of Object.entries(value))
      visit(child, `${at}.${key}`);
  };
  frames.forEach((frame, index) => visit(frame, `frame[${index}]`));
  return traces;
}

// ---------------------------------------------------------------------------
// Driving the turn: a public move, a sealed shot and the phase close
// ---------------------------------------------------------------------------

/**
 * A move the opponent's board cannot already show: the unit's PUBLIC
 * start hex and facing, and a destination that differs from it.
 */
interface IMovePlan {
  readonly from: Hex;
  readonly to: Hex;
  readonly facing: number;
}

/**
 * Plans the move for `unitId`. The start hex is read off the opponent's
 * board and must match the actor's own; the destination is the first hex
 * straight ahead of the unit along its rendered facing that lies on a
 * `mapRadius` map (walking straight ahead needs no facing change). It
 * never returns a destination equal to the public start hex, so the
 * board clause cannot pass on a token that never moved.
 */
async function planMove(
  actorPage: Page,
  opponentPage: Page,
  unitId: string,
  mapRadius: number,
): Promise<IMovePlan> {
  const actorToken = actorPage.getByTestId(`unit-token-${unitId}`);
  const opponentToken = opponentPage.getByTestId(`unit-token-${unitId}`);
  await expect(actorToken).toHaveCount(1);
  await expect(opponentToken).toHaveCount(1);
  const from = parseHex(
    await opponentToken.getAttribute('data-token-map-position'),
  );
  await expect(actorToken).toHaveAttribute(
    'data-token-map-position',
    hexText(from),
  );
  const facing = Number(await actorToken.getAttribute('data-token-facing'));
  const step = AXIAL_DIRECTION_DELTAS[facing];
  if (!Number.isInteger(facing) || step === undefined) {
    throw new Error(`Token ${unitId} rendered no usable facing`);
  }
  for (let distance = 1; distance <= 2 * mapRadius + 2; distance++) {
    const to = { q: from.q + step.q * distance, r: from.r + step.r * distance };
    if (hexDistance(to, { q: 0, r: 0 }) <= mapRadius) {
      return { from, to, facing };
    }
  }
  throw new Error(`No on-map hex ahead of ${unitId} at ${hexText(from)}`);
}

/**
 * Issues one real `Move` intent through the actor page's own socket, in
 * the shape pinned by `src/types/multiplayer/__tests__/Protocol.test.ts`.
 * The engine answers it with `MovementDeclared` plus `MovementLocked`;
 * under version 4 that lock commits the move for every entitled viewer.
 */
function declareMove(tap: IWireTap, unitId: string, plan: IMovePlan): void {
  const identity = tap.identity;
  if (identity === null) {
    throw new Error('No envelope identity was observed on this page socket');
  }
  tap.send({
    kind: 'Intent',
    matchId: identity.matchId,
    ts: new Date().toISOString(),
    playerId: identity.playerId,
    intentId: `privacy-pack-${crypto.randomUUID()}`,
    intent: {
      kind: 'Move',
      unitId,
      to: plan.to,
      facing: plan.facing,
      movementType: 'walk',
    },
  });
}

/**
 * The engine accepted the Move AS SENT: the declaration is this unit's,
 * it starts at the public hex, and its destination is the requested
 * hex, which is not the public one.
 */
function expectMoveAsPlanned(
  declaration: WireFrame,
  unitId: string,
  plan: IMovePlan,
): void {
  const payload = objectField(declaration, 'payload');
  expect(payload === null ? null : stringField(payload, 'unitId')).toBe(unitId);
  const from = payload === null ? null : objectField(payload, 'from');
  expect(from).toMatchObject(plan.from);
  expect(declaredHex(declaration)).toEqual(plan.to);
  expect(hexText(plan.to)).not.toBe(hexText(plan.from));
}

function parseHex(text: string | null): Hex {
  const match = /^(-?\d+),(-?\d+)$/.exec(text ?? '');
  if (match === null) throw new Error(`Unparseable map position ${text}`);
  return { q: Number(match[1]), r: Number(match[2]) };
}

function hexDistance(a: Hex, b: Hex): number {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr));
}

/** Both seats with their own units, in the order initiative set. */
async function seatsInOrder(
  fixture: IFixture,
): Promise<{ readonly first: ISeatView; readonly second: ISeatView }> {
  // Token sides are absolute: the host's unit is `side player` and the
  // guest's `side opponent` on every page.
  const host: ISeatView = {
    page: fixture.hostPage,
    tap: fixture.hostTap,
    unitId: await unitIdOnSide(fixture.hostPage, 'player'),
  };
  const guest: ISeatView = {
    page: fixture.guestPage,
    tap: fixture.guestTap,
    unitId: await unitIdOnSide(fixture.guestPage, 'opponent'),
  };
  return fixture.first === 'host'
    ? { first: host, second: guest }
    : { first: guest, second: host };
}

/**
 * Pass every remaining movement activation, lock movement, and wait for
 * Shooting on both seats with the first seat's activation live.
 */
async function advanceToShooting(fixture: IFixture): Promise<void> {
  await passActivations(fixture.hostPage, fixture.guestPage);
  await advancePhase(fixture.hostPage, fixture.guestPage);
  for (const page of [fixture.hostPage, fixture.guestPage]) {
    await expect(page.getByTestId('phase-name')).toHaveText('Shooting', {
      timeout: 30_000,
    });
  }
  const firstPage =
    fixture.first === 'host' ? fixture.hostPage : fixture.guestPage;
  await expect(pass(firstPage)).toBeEnabled({ timeout: 20_000 });
}

/**
 * The shooter aims one ready mount from its weapon wheel at `target`'s
 * unit (the 1v1's only reachable target) and fires, as a player does.
 * Returns the committed declaration from the shooter's own delivery after
 * proving it names this shooter, this target and the chosen mount as
 * concrete weapon ids, never the "all available shots" token.
 */
async function declareShot(
  shooter: ISeatView,
  target: ISeatView,
): Promise<IShot> {
  await expect(pass(shooter.page)).toBeEnabled({ timeout: 20_000 });
  const aim = await aimWheelAtFirstTarget(shooter.page);
  expect(aim.targetId).toBe(target.unitId);
  await aim.fire.click();
  const declaration = await awaitDeclarationOf(
    shooter.tap,
    ATTACK_DECLARED,
    shooter.unitId,
  );
  const payload = objectField(declaration, 'payload');
  if (payload === null) throw new Error('Attack declaration had no payload');
  expect(stringField(payload, 'attackerId')).toBe(shooter.unitId);
  expect(stringField(payload, 'targetId')).toBe(target.unitId);
  const weapons = payload['weapons'];
  if (
    !Array.isArray(weapons) ||
    !weapons.every((weapon): weapon is string => typeof weapon === 'string')
  ) {
    throw new Error('Attack declaration named no weapon ids');
  }
  expect(weapons.length).toBeGreaterThan(0);
  expect(weapons).toContain(aim.id);
  expect(weapons).not.toContain(ALL_AVAILABLE_WEAPONS);
  return {
    declaration,
    id: eventId(declaration),
    attackerId: shooter.unitId,
    targetId: target.unitId,
    weapons,
  };
}

/**
 * The first seat fires a real shot at the second seat's unit; the second
 * seat holds nothing of it while its own activation is pending, then
 * receives the committed declaration once it passes - the last lock of
 * the phase, which appends `AttacksRevealed`. `whileSealed` runs inside
 * the sealed window for row-specific evidence. Returns the shot.
 */
async function proveShotSealedUntilPass(
  shooter: ISeatView,
  viewer: ISeatView,
  whileSealed?: (shot: IShot) => Promise<void>,
): Promise<IShot> {
  const locksBefore = frameCountOfType(viewer.tap, ATTACK_LOCKED);
  const shot = await declareShot(shooter, viewer);
  // The shooter's public lock is what hands the viewer its activation.
  await expect
    .poll(() => frameCountOfType(viewer.tap, ATTACK_LOCKED), {
      timeout: 15_000,
    })
    .toBeGreaterThan(locksBefore);
  await expectShotWithheld(viewer, shot);
  if (whileSealed) await whileSealed(shot);
  // Still sealed after the row's own evidence: only the viewer's pass
  // closes the volley.
  expect(countEventId(viewer.tap.frames, shot.id)).toBe(0);
  expect(shotTraces(viewer.tap.frames, shot)).toEqual([]);
  await passActivation(viewer.page);
  await expectShotRevealed(viewer, shot);
  return shot;
}

/**
 * After the hold, the viewer's wire carries neither the declaration (by
 * id or by type) nor its shooter, target or weapons; its delivery is one
 * contiguous run; its rendered board shows no shot result and its battle
 * history no declared attack; and it still holds its own activation.
 */
async function expectShotWithheld(
  viewer: ISeatView,
  shot: IShot,
): Promise<void> {
  await viewer.page.waitForTimeout(WITHHOLD_HOLD_MS);
  expect(countEventId(viewer.tap.frames, shot.id)).toBe(0);
  expect(frameCountOfType(viewer.tap, ATTACK_DECLARED)).toBe(0);
  expect(shotTraces(viewer.tap.frames, shot)).toEqual([]);
  expectGaplessDelivery(viewer.tap);
  await expect(
    viewer.page.getByLabel('Shooting results', { exact: true }),
  ).toHaveCount(0);
  await expectHistoryLacks(viewer.page, ATTACK_HISTORY_TEXT);
  await expect(pass(viewer.page)).toBeEnabled();
}

/**
 * The authorized reveal: (a) the viewer receives the declaration exactly
 * once; (b) it is the COMMITTED event, byte-identical to the shooter's
 * live copy; (c) it rides the viewer's own gapless delivery stream; and
 * the viewer's history now shows it, while no shot has resolved yet.
 */
async function expectShotRevealed(
  viewer: ISeatView,
  shot: IShot,
): Promise<void> {
  await expect
    .poll(() => countEventId(viewer.tap.frames, shot.id), { timeout: 30_000 })
    .toBe(1);
  // `expect.poll` stops at its first success, so the exactly-once half
  // is a real wait followed by a re-read.
  await viewer.page.waitForTimeout(WITHHOLD_HOLD_MS);
  expect(countEventId(viewer.tap.frames, shot.id)).toBe(1);
  expect(payloadOfEventId(viewer.tap.frames, shot.id)).toEqual(
    payloadOfEvent(shot.declaration),
  );
  expect(frameCountOfType(viewer.tap, ATTACKS_REVEALED)).toBeGreaterThan(0);
  expectGaplessDelivery(viewer.tap);
  await expectHistoryHas(viewer.page, ATTACK_HISTORY_TEXT);
  expect(resolutionIdsOf(viewer.tap.frames, shot)).toEqual([]);
}

/**
 * Lock shooting. Before the close neither seat holds a result; after it
 * every given shot has resolved on both wires and both boards show the
 * shooting results, outside the Shooting phase.
 */
async function closeShooting(
  fixture: IFixture,
  shots: readonly IShot[],
): Promise<void> {
  const seats = [
    { page: fixture.hostPage, tap: fixture.hostTap },
    { page: fixture.guestPage, tap: fixture.guestTap },
  ];
  for (const { page, tap } of seats) {
    await expect(battleAdvance(page)).toContainText('Lock shooting');
    await expect(
      page.getByLabel('Shooting results', { exact: true }),
    ).toHaveCount(0);
    expect(frameCountOfType(tap, ATTACK_RESOLVED)).toBe(0);
  }
  await advancePhase(fixture.hostPage, fixture.guestPage);
  for (const { page, tap } of seats) {
    await expect(page.getByTestId('phase-name')).not.toHaveText('Shooting', {
      timeout: 30_000,
    });
    await reviewShots(page);
    for (const shot of shots) {
      await expect
        .poll(() => resolutionIdsOf(tap.frames, shot).length, {
          timeout: 30_000,
        })
        .toBeGreaterThan(0);
    }
  }
}

/** The battle history finds at least one row containing `text`. */
async function expectHistoryHas(page: Page, text: string): Promise<void> {
  await searchHistory(page, text, (count) =>
    expect(count).toHaveText(/^(1 Match|\d+ Matches|\d+ of \d+)$/),
  );
}

/** The battle history finds no row containing `text` anywhere. */
async function expectHistoryLacks(page: Page, text: string): Promise<void> {
  await searchHistory(page, text, (count) =>
    expect(count).toHaveText('No Matches'),
  );
}

/**
 * Search the whole battle history (the search counts rows the windowed
 * list has not mounted), check the count, then leave the log as found.
 * The shared battle keeps the history button in its battle menu, so the
 * menu opens first when the button is folded away.
 */
async function searchHistory(
  page: Page,
  text: string,
  check: (count: Locator) => Promise<void>,
): Promise<void> {
  const toggle = page.getByTestId('event-log-toggle');
  const search = page.getByTestId('event-log-search');
  const opened = !(await search.isVisible());
  if (opened) {
    if (!(await toggle.isVisible())) await battleMenu(page).click();
    await toggle.click();
  }
  await expect(search).toBeVisible();
  await search.fill(text);
  await check(page.getByTestId('event-log-search-count'));
  await search.fill('');
  if (!opened) return;
  await search.press('Escape');
  await expect(search).toBeHidden();
  if (await battlePanel(page).isVisible()) await closeBattlePanel(page);
}

/** Reads the id of one rendered token on `side` from this page's board. */
async function unitIdOnSide(page: Page, side: Side): Promise<string> {
  const tokens = page.locator('[data-testid^="unit-token-"]');
  await expect
    .poll(() => tokens.count(), { timeout: 30_000 })
    .toBeGreaterThan(0);
  const total = await tokens.count();
  for (let index = 0; index < total; index += 1) {
    const token = tokens.nth(index);
    const label = (await token.getAttribute('aria-label')) ?? '';
    if (!label.includes(`side ${side}`)) continue;
    const testId = (await token.getAttribute('data-testid')) ?? '';
    if (!testId.startsWith('unit-token-')) continue;
    return testId.slice('unit-token-'.length);
  }
  throw new Error(`No rendered token on side ${side}`);
}

// ---------------------------------------------------------------------------
// Fixture (lobby and turn driving from ./helpers/gmTwoPlayerMatchFlow)
// ---------------------------------------------------------------------------

async function openPrivacyFixture(
  browser: Browser,
  request: APIRequestContext,
  label: string,
  mapRadius: number = DEFAULT_MAP_RADIUS,
  first: Seat = 'host',
): Promise<IFixture> {
  const identities: string[] = [];
  let match: Match | null = null;
  let hostToken: Token | null = null;
  const hostPage = await openContextPage(browser);
  const guestPage = await openContextPage(browser);
  const hostTap = await tapWire(hostPage);
  const guestTap = await tapWire(guestPage);
  try {
    const hostName = `${label} Host`;
    const guestName = `${label} Guest`;
    const host = await seedIdentity(request, hostName, HOST_PASSWORD);
    identities.push(host.id);
    await hostPage.goto('/multiplayer');
    await hostPage.getByPlaceholder('Vault password').fill(HOST_PASSWORD);
    await hostPage.getByLabel('Display name').fill(hostName);
    await hostPage.getByLabel('Map radius').fill(String(mapRadius));
    await hostPage.getByLabel('Turn limit').fill('5');
    const created = hostPage.waitForResponse(
      (response) =>
        response.url().endsWith('/api/multiplayer/matches') &&
        response.request().method() === 'POST' &&
        response.status() === 201,
      { timeout: 30_000 },
    );
    const token = hostPage.waitForResponse(
      (response) =>
        response.url().includes('/api/multiplayer/auth/token') &&
        response.request().method() === 'POST' &&
        response.status() === 200,
      { timeout: 30_000 },
    );
    await Promise.all([
      hostPage.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/, {
        timeout: 30_000,
      }),
      hostPage.getByRole('button', { name: 'Create match' }).click(),
    ]);
    hostToken = await readToken(token);
    match = await readMatch(created);
    await connectLobby(hostPage, HOST_PASSWORD);

    const guest = await seedIdentity(request, guestName, GUEST_PASSWORD);
    identities.push(guest.id);
    await guestPage.goto('/multiplayer');
    await guestPage.getByPlaceholder('Vault password').fill(GUEST_PASSWORD);
    await guestPage.getByLabel('Room code').fill(match.roomCode);
    await Promise.all([
      guestPage.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/, {
        timeout: 30_000,
      }),
      guestPage.getByRole('button', { name: 'Join match' }).click(),
    ]);
    const guestBearer = guestPage.waitForResponse(
      (response) =>
        response.url().includes('/api/multiplayer/auth/token') &&
        response.request().method() === 'POST' &&
        response.status() === 200,
    );
    await connectLobby(guestPage, GUEST_PASSWORD);
    const guestToken = await readToken(guestBearer);
    await markReady(hostPage, 'alpha-1');
    await markReady(guestPage, 'bravo-1');
    await hostPage.getByRole('button', { name: 'Launch match' }).click();
    await expect(hostPage.getByTestId('networked-game-surface')).toBeVisible({
      timeout: 60_000,
    });
    await expect(guestPage.getByTestId('networked-game-surface')).toBeVisible({
      timeout: 60_000,
    });
    // The initiative winner puts `first` first; the helper's first page
    // parameter is the seat it puts first.
    if (first === 'host') await advanceToMovement(hostPage, guestPage);
    else await advanceToMovement(guestPage, hostPage);
    if (!match || !hostToken) {
      throw new Error('Privacy fixture launched without a seated match token');
    }
    return {
      hostPage,
      guestPage,
      hostTap,
      guestTap,
      matchId: match.matchId,
      mapRadius,
      first,
      hostToken,
      guestToken,
      cleanup: async () => {
        if (match && hostToken) {
          await request.delete(`/api/multiplayer/matches/${match.matchId}`, {
            headers: { Authorization: `Bearer ${hostToken.token}` },
          });
        }
        await deleteIdentities(request, identities);
        await hostPage.context().close();
        await guestPage.context().close();
      },
    };
  } catch (error) {
    await hostPage.context().close();
    await guestPage.context().close();
    await deleteIdentities(request, identities);
    throw error;
  }
}

/**
 * Observer-and-injector tap: every frame in both directions is passed
 * through untouched and recorded. `send` reuses the live server-side
 * route so an injected envelope travels the page's own socket.
 */
async function tapWire(page: Page): Promise<IWireTap> {
  const frames: WireFrame[] = [];
  let upstream: WebSocketRoute | null = null;
  let identity: { readonly matchId: string; readonly playerId: string } | null =
    null;
  await page.routeWebSocket(
    (url) => url.pathname === '/api/multiplayer/socket',
    (route) => {
      const server = route.connectToServer();
      upstream = server;
      route.onMessage((message) => {
        const frame = parseFrame(message);
        if (frame !== null && identity === null) {
          const matchId = stringField(frame, 'matchId');
          const playerId = stringField(frame, 'playerId');
          if (matchId !== null && playerId !== null) {
            identity = { matchId, playerId };
          }
        }
        server.send(message);
      });
      server.onMessage((message) => {
        const frame = parseFrame(message);
        if (frame !== null) frames.push(frame);
        route.send(message);
      });
    },
  );
  return {
    frames,
    get identity() {
      return identity;
    },
    send: (envelope) => {
      if (upstream === null) throw new Error('Page socket is not connected');
      upstream.send(JSON.stringify(envelope));
    },
  };
}

async function connectLobby(page: Page, password: string): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Unlock vault' })).toBeVisible(
    {
      timeout: 20_000,
    },
  );
  await page.getByPlaceholder('Vault password').fill(password);
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().includes('/api/multiplayer/auth/token') &&
        response.request().method() === 'POST' &&
        response.status() === 200,
      { timeout: 30_000 },
    ),
    page.getByRole('button', { name: 'Connect to lobby' }).click(),
  ]);
}

async function readToken(
  response: Promise<import('@playwright/test').Response>,
): Promise<Token> {
  return (await (await response).json()) as Token;
}

async function readMatch(
  response: Promise<import('@playwright/test').Response>,
): Promise<Match> {
  const body = (await (await response).json()) as {
    readonly matchId: string;
    readonly roomCode?: string;
    readonly meta: { readonly roomCode?: string };
  };
  const roomCode = body.roomCode ?? body.meta.roomCode;
  if (!roomCode) throw new Error('Match response lacked a room code');
  return { matchId: body.matchId, roomCode };
}

function parseFrame(message: string | Buffer): WireFrame | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(message.toString());
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  return isRecord(parsed) ? parsed : null;
}

function frameKind(frame: WireFrame): string | null {
  return stringField(frame, 'kind');
}

function stringField(value: WireFrame, key: string): string | null {
  const field = value[key];
  return typeof field === 'string' ? field : null;
}

function numberField(value: WireFrame, key: string): number | null {
  const field = value[key];
  return typeof field === 'number' ? field : null;
}

function objectField(value: WireFrame, key: string): WireFrame | null {
  const field = value[key];
  return isRecord(field) ? field : null;
}

function isRecord(value: unknown): value is WireFrame {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** True when the body is the transport {error} shape and nothing else. */
function errorOnly(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return Object.keys(value).length === 1 && typeof value['error'] === 'string';
}

/**
 * Outbox and domain-event counts for one match. A GET that fans out
 * would increment these; the E2E-28 row requires they stay put.
 */
function matchDurableCounts(matchId: string): {
  readonly events: number;
  readonly outbox: number;
} {
  const reader = openSqliteEvidenceReader(
    path.resolve('.sisyphus/e2e-runtime', e2eRunId(), 'multiplayer-matches.db'),
  );
  try {
    const one = (table: string): number =>
      (
        reader.select<{ n: number }>(
          `SELECT COUNT(*) AS n FROM ${table} WHERE match_id = ?`,
          [matchId],
        )[0] ?? { n: 0 }
      ).n;
    return {
      events: one('mp_match_events'),
      outbox: one('mp_match_outbox'),
    };
  } finally {
    reader.close();
  }
}
