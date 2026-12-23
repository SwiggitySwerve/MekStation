/**
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import React from 'react';
import { renderToString } from 'react-dom/server.node';

import { DemoWeapon } from '@/components/gameplay/battleDemo/scenario.cast';
import { getWeaponData } from '@/engine/adapters/CompendiumAdapter.weaponData';
import GuidedBattlePage, { getStaticProps } from '@/pages/gameplay/demo';
import { normalizeWeaponKey } from '@/utils/effects/weaponEffectMap';

it('sends just the demo catalog as plain page data and leaves projection to the browser', async () => {
  const { props } = await getStaticProps();
  expect(Object.keys(props)).toEqual(['catalog']);
  expect(JSON.parse(JSON.stringify(props))).toEqual(props);
  expect(props.catalog.map((item) => item.name)).toEqual(
    Object.values(DemoWeapon),
  );
  for (const item of props.catalog) {
    expect(Object.keys(item)).toEqual(
      expect.arrayContaining(['name', 'damage', 'heat', 'usesAmmo']),
    );
    expect(item.damage).toBeGreaterThan(0);
    expect(item.heat).toBeGreaterThanOrEqual(0);
    const data = getWeaponData(normalizeWeaponKey(item.name))!;
    expect(item.range).toEqual({
      minimum: data.minRange ?? 0,
      short: data.shortRange,
      medium: data.mediumRange,
      long: data.longRange,
    });
  }
  const markup = renderToString(<GuidedBattlePage {...props} />);
  expect(markup).toContain('Switchback Pass');
  expect(markup).not.toContain('tabletop-mech');
  expect(markup).not.toContain('demo-board');
});
