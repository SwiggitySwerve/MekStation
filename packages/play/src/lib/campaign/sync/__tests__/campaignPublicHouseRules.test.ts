/**
 * Committed battle rules in every participant's public campaign view.
 *
 * A shared SetHouseRules commit is a full-state `campaign` snapshot. The
 * baseline law withholds that snapshot from a player once anything before it
 * was withheld, so these rows pin that the validated rules still reach the
 * player's state while the snapshot's other material does not.
 * @spec openspec/specs/coop-campaign-sync/spec.md
 */

import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { CampaignHouseRules } from '@/types/gameplay/HouseRules';

import {
  campaignViewerProjectionDigest,
  campaignViewerStateDigest,
  campaignViewerFactsDigest,
  projectCampaignForViewer,
} from '@/lib/campaign/sync/campaignViewerProjection';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

import { replayCampaignEvents } from '../applyCampaignEvent';

const CAMPAIGN_ID = 'campaign-public-rules';
const GM_ID = 'gm-player';
const P1_ID = 'player-one';

const admitsAll = () => true;
const admitsPlayerOne = (scope: ICampaignEvent['scope']) =>
  scope === 'campaign' || scope === `player:${P1_ID}`;

const RULES_ONE: CampaignHouseRules = {
  baseId: 'mekstation',
  baseVersion: 1,
  revision: 1,
  overrides: { rangedPenaltyPerWound: 0 },
};
const RULES_TWO: CampaignHouseRules = {
  baseId: 'mekstation',
  baseVersion: 1,
  revision: 2,
  overrides: { hullDownCover: 'stack' },
};

/** An uncommitted draft: the committed shape without its revision. */
const { revision: _draftRevision, ...DRAFT } = RULES_ONE;

function snapshot(
  sequence: number,
  state: ICampaignAuthoritativeState,
  scope: ICampaignEvent['scope'] = 'campaign',
): ICampaignEvent {
  return {
    type: 'CampaignSnapshotPublished',
    sequence,
    campaignId: CAMPAIGN_ID,
    ts: '2026-01-01T00:00:00.000Z',
    authorPlayerId: GM_ID,
    scope,
    payload: { state, revision: sequence },
  };
}

function hire(
  sequence: number,
  scope: ICampaignEvent['scope'],
  pilotId: string,
): ICampaignEvent {
  return {
    type: 'PilotHired',
    sequence,
    campaignId: CAMPAIGN_ID,
    ts: '2026-01-01T00:00:01.000Z',
    authorPlayerId: GM_ID,
    scope,
    payload: { pilot: { pilotId, name: 'Ghost' }, cost: 1 },
  };
}

const genesis = () =>
  snapshot(0, { ...createEmptyCampaignState(CAMPAIGN_ID), balance: 500_000 });

/** The GM's whole state after a hidden hire, as the rules command folds it. */
function gmStateWith(houseRules?: unknown): ICampaignAuthoritativeState {
  const state = replayCampaignEvents(CAMPAIGN_ID, [
    genesis(),
    hire(1, 'gm', 'pilot-gm'),
  ]);
  return houseRules === undefined
    ? state
    : ({ ...state, houseRules } as ICampaignAuthoritativeState);
}

/** The pure fold of the visible set, which every other surface relies on. */
function visibleFold(visible: readonly ICampaignEvent[]) {
  return replayCampaignEvents(CAMPAIGN_ID, visible);
}

describe('committed house rules in the public viewer projection', () => {
  it('gives a player the committed rules from a withheld rules snapshot', () => {
    const events = [
      genesis(),
      hire(1, 'gm', 'pilot-gm'),
      snapshot(2, gmStateWith(RULES_ONE)),
      hire(3, 'campaign', 'pilot-shared'),
    ];
    const projection = projectCampaignForViewer(
      CAMPAIGN_ID,
      events,
      admitsPlayerOne,
    );
    // The snapshot itself and its private material stay withheld.
    expect(projection.visible.map((event) => event.sequence)).toEqual([0, 3]);
    expect(projection.state.pilots).not.toHaveProperty('pilot-gm');
    expect(projection.state.pilots).toHaveProperty('pilot-shared');
    // Only the committed rules cross.
    expect(projection.state.houseRules).toEqual(RULES_ONE);
    expect(projection.state).toEqual({
      ...visibleFold(projection.visible),
      houseRules: RULES_ONE,
    });
    expect(projection.stateDigest).toBe(
      campaignViewerStateDigest(projection.state),
    );
    expect(projection.factsDigest).toBe(
      campaignViewerFactsDigest(projection.visible),
    );
    expect(projection.digest).toBe(
      campaignViewerProjectionDigest(
        projection.factsDigest,
        projection.stateDigest,
      ),
    );
  });

  it('follows the latest committed rules, including a later change', () => {
    const events = [
      genesis(),
      hire(1, 'gm', 'pilot-gm'),
      snapshot(2, gmStateWith(RULES_ONE)),
      snapshot(3, gmStateWith(RULES_TWO)),
    ];
    expect(
      projectCampaignForViewer(CAMPAIGN_ID, events, admitsPlayerOne).state
        .houseRules,
    ).toEqual(RULES_TWO);
  });

  it('keeps the visible rules object when the player already folded it', () => {
    const rulesSnapshot = snapshot(1, {
      ...createEmptyCampaignState(CAMPAIGN_ID),
      houseRules: RULES_ONE,
    });
    const events = [genesis(), rulesSnapshot];
    const projection = projectCampaignForViewer(
      CAMPAIGN_ID,
      events,
      admitsPlayerOne,
    );
    expect(projection.visible).toHaveLength(2);
    expect(projection.state).toBe(
      (rulesSnapshot as ICampaignEvent<'CampaignSnapshotPublished'>).payload
        .state,
    );
  });

  it('never reads rules from a snapshot the player may not see by scope', () => {
    const events = [
      genesis(),
      hire(1, 'gm', 'pilot-gm'),
      snapshot(2, gmStateWith(RULES_ONE), 'gm'),
    ];
    const projection = projectCampaignForViewer(
      CAMPAIGN_ID,
      events,
      admitsPlayerOne,
    );
    expect(projection.state).not.toHaveProperty('houseRules');
  });

  it('clears rules a later committed snapshot no longer carries', () => {
    const events = [
      genesis(),
      snapshot(1, {
        ...createEmptyCampaignState(CAMPAIGN_ID),
        houseRules: RULES_ONE,
      }),
      hire(2, 'gm', 'pilot-gm'),
      snapshot(3, gmStateWith()),
    ];
    const projection = projectCampaignForViewer(
      CAMPAIGN_ID,
      events,
      admitsPlayerOne,
    );
    expect(projection.state).not.toHaveProperty('houseRules');
    expect(
      projectCampaignForViewer(CAMPAIGN_ID, events, admitsAll).state,
    ).not.toHaveProperty('houseRules');
  });

  it.each([
    ['a personal preset name', { ...RULES_ONE, presetName: 'My table' }],
    ['a draft without a revision', DRAFT],
    ['an unknown rule', { ...RULES_ONE, overrides: { secret: 1 } }],
  ])('withholds committed rules carrying %s', (_label, invalid) => {
    const events = [
      genesis(),
      hire(1, 'gm', 'pilot-gm'),
      snapshot(2, gmStateWith(invalid)),
    ];
    const projection = projectCampaignForViewer(
      CAMPAIGN_ID,
      events,
      admitsPlayerOne,
    );
    expect(projection.state).not.toHaveProperty('houseRules');
    expect(JSON.stringify(projection.state)).not.toContain('My table');
    // The authority's own fold is the host state, untouched.
    expect(
      projectCampaignForViewer(CAMPAIGN_ID, events, admitsAll).state,
    ).toEqual(gmStateWith(invalid));
  });

  it('leaves the GM and rule-free projections byte-identical to the fold', () => {
    const withRules = [
      genesis(),
      hire(1, 'gm', 'pilot-gm'),
      snapshot(2, gmStateWith(RULES_ONE)),
    ];
    const gm = projectCampaignForViewer(CAMPAIGN_ID, withRules, admitsAll);
    expect(JSON.stringify(gm.state)).toBe(
      JSON.stringify(visibleFold(gm.visible)),
    );

    const withoutRules = [
      genesis(),
      hire(1, 'gm', 'pilot-gm'),
      snapshot(2, gmStateWith()),
      hire(3, 'campaign', 'pilot-shared'),
    ];
    for (const admits of [admitsAll, admitsPlayerOne]) {
      const projection = projectCampaignForViewer(
        CAMPAIGN_ID,
        withoutRules,
        admits,
      );
      expect(JSON.stringify(projection.state)).toBe(
        JSON.stringify(visibleFold(projection.visible)),
      );
      expect(projection.stateDigest).toBe(
        campaignViewerStateDigest(visibleFold(projection.visible)),
      );
    }
  });
});
