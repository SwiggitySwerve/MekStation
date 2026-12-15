/**
 * @spec openspec/specs/campaign-persistence/spec.md
 * Page-side entry bundled inline into the disposable Chromium page. It only
 * re-exports the existing cutover owners; the adapter loads it in a scope
 * where browser globals are shadowed, so only the explicit handles it is
 * given can reach storage.
 */
export { stageBrowserStores } from '@/services/persistence/cutover/browser/stageBrowserStores';
export {
  countSnapshotRecords,
  reconcileBrowserStores,
} from '@/services/persistence/cutover/browser/reconcileBrowserStores';
