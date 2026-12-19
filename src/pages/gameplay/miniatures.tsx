import dynamic from 'next/dynamic';

/** @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md */
import type { WorkshopEntry } from '@/components/gameplay/miniatureWorkshop/catalog';

export default dynamic(
  () => import('@/pages-modules/gameplay/MiniatureWorkshopPage'),
  {
    ssr: false,
    loading: () => (
      <div className="text-text-theme-secondary p-6" role="status">
        Preparing the miniatures…
      </div>
    ),
  },
);

export async function getStaticProps(): Promise<{
  props: { entries: readonly WorkshopEntry[] };
}> {
  const { workshopEntries } =
    await import('@/pages-modules/gameplay/miniatureWorkshopCatalog');
  return { props: { entries: workshopEntries() } };
}
