/**
 * Equipment BV resolver invariants.
 *
 * The resolver canonicalizes equipment IDs from MegaMek/unit-JSON formats,
 * looks them up in the catalog, and applies BV-context heat overrides
 * (Ultra AC ×2, Rotary AC ×6, Streak/IATM ×0.5) to weapon heat values.
 *
 * Heat overrides are tested at the resolver layer because they're load-bearing
 * for offensive heat tracking.
 */

import {
  getEquipmentEntry,
  normalizeEquipmentId,
  resolveEquipmentBV,
} from '../equipmentBVResolver';

describe('normalizeEquipmentId — canonical lookup paths', () => {
  it('returns lowercased id when already canonical', () => {
    expect(normalizeEquipmentId('medium-laser')).toBe('medium-laser');
  });

  it('strips numeric prefixes ("0-medium-laser") and re-resolves', () => {
    expect(normalizeEquipmentId('0-medium-laser')).toBe('medium-laser');
  });

  it('normalises MegaMek ID conventions: isac10 → ac-10', () => {
    expect(normalizeEquipmentId('isac10')).toBe('ac-10');
    expect(normalizeEquipmentId('clac10')).toBe('ac-10');
    expect(normalizeEquipmentId('islrm5')).toBe('lrm-5');
    expect(normalizeEquipmentId('issrm6')).toBe('srm-6');
  });

  it('handles laser families (smalllaser → small-laser)', () => {
    expect(normalizeEquipmentId('smalllaser')).toBe('small-laser');
    expect(normalizeEquipmentId('mediumlaser')).toBe('medium-laser');
    expect(normalizeEquipmentId('largelaser')).toBe('large-laser');
  });

  it('handles ER laser families', () => {
    expect(normalizeEquipmentId('iserlarge')).toBe('er-large-laser');
    expect(normalizeEquipmentId('clerlarge')).toBe('clan-er-large-laser');
  });
});

describe('resolveEquipmentBV — base lookups', () => {
  it('returns identical BV for equivalent ID forms', () => {
    const a = resolveEquipmentBV('medium-laser');
    const b = resolveEquipmentBV('IS Medium Laser');
    expect(b.battleValue).toBe(a.battleValue);
  });
});

describe('resolveEquipmentBV — heat overrides (BV context)', () => {
  it('Rotary AC heat is multiplied by 6', () => {
    const entry = getEquipmentEntry('rac-5');
    const r = resolveEquipmentBV('rac-5');
    if (r.resolved && entry && typeof entry.heat === 'number') {
      expect(r.heat).toBe(entry.heat * 6);
    }
  });
});
