import {
  getEquipmentCritEntries,
  isSuperHeavy,
} from './constructionRules/tonnage';

/** Count one mount per complete set of retained cells. Callers use a shared
 * location only for distributed equipment. MegaMek 48fcb2f64,
 * Mek.java:3484-3492 and MtfFile.java:1151-1166. */
export class RetainedMountCounts {
  private readonly superheavy: boolean;
  private readonly counts = new Map<string, number>();

  constructor(tonnage: number) {
    this.superheavy = isSuperHeavy(tonnage);
  }

  complete(location: string, id: string, slots: number): boolean {
    const key = location + ':' + id;
    const count = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, count);
    return count % getEquipmentCritEntries(slots, this.superheavy) === 0;
  }
}
