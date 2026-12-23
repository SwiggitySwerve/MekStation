import { BlkParserService } from '@/services/conversion/BlkParserService';
import fixtures from '@/services/units/handlers/__tests__/fixtures/ba-harjel-parity.json';
import { BattleArmorUnitHandler } from '@/services/units/handlers/BattleArmorUnitHandler';
import { harjel } from '@/services/units/unitLoaderService/__tests__/battleArmorDefinitionProjection.test-helpers';
import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { createBattleArmorStore } from '@/stores/useBattleArmorStore';
import { TechBase } from '@/types/enums';
import {
  buildBattleArmorBVInput,
  buildBattleArmorBVInputFromUnit,
} from '@/utils/construction/battlearmor/battleArmorBVAdapter';

// BattleArmor.java:953-987,1360-1387; pin 48fcb2f64.
it.each(fixtures)(
  'preserves canonical chassis eligibility and native BV for $path',
  ({ sourceText, expected }) => {
    const parsed = new BlkParserService().parse(sourceText);
    if (!parsed.success) throw Error('Expected source');
    const loaded = new BattleArmorUnitHandler().parse(parsed.data.document);
    if (!loaded.success) throw Error('Expected BA');
    const state = mapBattleArmorDefinitionToState(
      harjel(loaded.data.unit.squadSize),
    );
    expect(state.techBase).toBe(TechBase.CLAN);
    expect(buildBattleArmorBVInput(state)).toEqual(
      buildBattleArmorBVInputFromUnit(loaded.data.unit),
    );
    expect(createBattleArmorStore(state).getState().bvBreakdown?.final).toBe(
      expected.total,
    );
  },
);
