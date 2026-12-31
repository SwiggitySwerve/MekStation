/**
 * Stock designs that share one workshop body, addressed by exact catalog id.
 * Pure: no loading and no equipment.
 */
import type { WorkshopEntry } from './catalog';

export interface IWorkshopVariant {
  readonly id: string;
  readonly name: string;
}

const byName = new Intl.Collator('en', { numeric: true });

/** A designation can be just a number, or absent on the base design. */
export function stockDesignName(chassis: string, designation: string): string {
  return designation ? chassis + ' ' + designation : chassis;
}

/** Every stock design of the body. Without aligned ids only the representative is addressable. */
export function workshopVariants(
  entry: WorkshopEntry,
): readonly IWorkshopVariant[] {
  const ids = entry.variantIds;
  if (!ids || ids.length !== entry.variants.length)
    return [{ id: entry.id, name: entry.variant }];
  return entry.variants
    .map((name, index) => ({ id: ids[index], name }))
    .sort(
      (a, b) => byName.compare(a.name, b.name) || byName.compare(a.id, b.id),
    );
}

const normal = (text: string) => text.trim().toLowerCase();

/** Whether the search text names the body or any of its designs. */
export function matchesWorkshopQuery(
  entry: WorkshopEntry,
  query: string,
): boolean {
  const text = normal(query);
  return (
    entry.id.includes(text) ||
    (entry.variantIds ?? []).some((id) => id.includes(text)) ||
    entry.variants.some((variant) =>
      stockDesignName(entry.chassis, variant).toLowerCase().includes(text),
    )
  );
}

/**
 * The design a search names, or undefined when it only names the chassis.
 * An exact id or designation wins over a partial designation.
 */
export function matchingVariant(
  entry: WorkshopEntry,
  query: string,
): IWorkshopVariant | undefined {
  const text = normal(query);
  if (!text) return undefined;
  const variants = workshopVariants(entry);
  const full = (v: IWorkshopVariant) =>
    v.name && stockDesignName(entry.chassis, v.name).toLowerCase();
  return (
    variants.find(
      (v) => v.id === text || normal(v.name) === text || full(v) === text,
    ) ??
    variants.find((v) => normal(v.name).includes(text)) ??
    // Ids and full names start with the chassis, which names every design.
    (entry.chassis.toLowerCase().includes(text)
      ? undefined
      : variants.find((v) => v.id.includes(text) || full(v).includes(text)))
  );
}
