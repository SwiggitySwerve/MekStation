/** What can be bought, and with what: experience or a campaign's money. */
import { IMPLANT_PRICES } from '../catalog/implantPrices';
import {
  getAllSPAs,
  getSPADefinition,
  isOfferedSPA,
  spaCreationRefusal,
} from '../index';

it('sells every offered Edge trigger for 10 experience', () => {
  const edge = getAllSPAs().filter(
    (spa) =>
      spa.category === 'edge' &&
      spa.xpCost !== null &&
      !spa.isFlaw &&
      isOfferedSPA(spa),
  );
  expect(edge.length).toBeGreaterThan(0);
  expect(edge.map((spa) => spa.xpCost)).toEqual(edge.map(() => 10));
});

it('keeps an ability without an experience price for pilot creation', () => {
  const unpriced = {
    ...getSPADefinition('maneuvering_ace')!,
    xpCost: null,
  };
  expect(spaCreationRefusal(unpriced, false)).toMatch(/at pilot creation/);
  expect(spaCreationRefusal(unpriced, true)).toBeNull();
});

it('prices every offered implant MekHQ sells on its own, and nothing else', () => {
  const offered = getAllSPAs()
    .filter((spa) => spa.category === 'bioware' && isOfferedSPA(spa))
    // MekHQ sells the first only together with a buffered VDNI, and its MASC
    // leg grants no ability.
    // MekHQ sells no filtration implant either.
    .filter(
      (spa) =>
        !['triple_core_processor', 'pl_masc', 'filtration_implants'].includes(
          spa.id,
        ),
    )
    .map((spa) => spa.id);
  expect(Object.keys(IMPLANT_PRICES).sort()).toEqual(offered.sort());
});
