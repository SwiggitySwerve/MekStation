/** @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md */
import type { IDemoWeaponSpec } from '@/components/gameplay/battleDemo/scenario.cast';
export { GuidedBattlePage as default } from '@/pages-modules/gameplay/GuidedBattlePage';

export async function getStaticProps(): Promise<{
  props: { catalog: readonly IDemoWeaponSpec[] };
}> {
  const { guidedBattleCatalog } =
    await import('@/pages-modules/gameplay/guidedBattleCatalog');
  return { props: { catalog: guidedBattleCatalog() } };
}
