/**
 * Range-hex contacts come only from hexes the viewer knows a unit by
 * (`viewerKnownTokenPosition`): the live hex of an own or visible unit and
 * the recorded hex of a last-known contact. A hidden contact, or a
 * last-known one with no recorded hex, adds nothing at its live hex, so no
 * projection caller (map, command preview, layout target ids) can locate it.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { GameSide } from '@/types/gameplay';

import { targetIdsAtHex } from '../combatProjection.targeting';
import { makeToken } from './combatProjectionShared/fixtures';

const LIVE = { q: 2, r: 0 } as const;
const RECORDED = { q: 1, r: 1 } as const;

const attacker = makeToken({ unitId: 'attacker', fogStatus: 'visible' });

function enemy(overrides: Parameters<typeof makeToken>[0]) {
  return makeToken({ side: GameSide.Opponent, position: LIVE, ...overrides });
}

describe('targetIdsAtHex reads only viewer-known hexes', () => {
  it('lists a visible contact at its live hex', () => {
    const visible = enemy({ unitId: 'visible', fogStatus: 'visible' });
    expect(targetIdsAtHex(LIVE, attacker, [attacker, visible])).toEqual([
      { unitId: 'visible', visibility: 'visible', attackable: true },
    ]);
  });

  it('never lists a hidden contact at its live hex', () => {
    const hidden = enemy({ unitId: 'hidden', fogStatus: 'hidden' });
    expect(targetIdsAtHex(LIVE, attacker, [attacker, hidden])).toEqual([]);
  });

  it('lists a hidden contact nowhere, even with a stale recorded hex', () => {
    const hidden = enemy({
      unitId: 'hidden',
      fogStatus: 'hidden',
      lastKnownPosition: RECORDED,
    });
    expect(targetIdsAtHex(LIVE, attacker, [attacker, hidden])).toEqual([]);
    expect(targetIdsAtHex(RECORDED, attacker, [attacker, hidden])).toEqual([]);
  });

  it('never lists a last-known contact without a recorded hex at its live hex', () => {
    const stale = enemy({ unitId: 'stale', fogStatus: 'lastKnown' });
    expect(targetIdsAtHex(LIVE, attacker, [attacker, stale])).toEqual([]);
  });

  it('lists a last-known contact at its recorded hex only', () => {
    const ghost = enemy({
      unitId: 'ghost',
      fogStatus: 'lastKnown',
      lastKnownPosition: RECORDED,
    });
    expect(targetIdsAtHex(LIVE, attacker, [attacker, ghost])).toEqual([]);
    expect(targetIdsAtHex(RECORDED, attacker, [attacker, ghost])).toEqual([
      { unitId: 'ghost', visibility: 'lastKnown', attackable: false },
    ]);
  });
});
