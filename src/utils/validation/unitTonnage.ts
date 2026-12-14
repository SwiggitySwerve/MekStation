/** True when tonnage is a finite positive number. */
export function isPositiveTonnage(tonnage: number): boolean {
  return Number.isFinite(tonnage) && tonnage > 0;
}

/** A unit must have positive tonnage (the handlers' common rule). */
export function nonPositiveTonnageErrors(tonnage: number): string[] {
  return isPositiveTonnage(tonnage) ? [] : ['Tonnage must be greater than 0'];
}

interface TonnageRangeOptions {
  readonly label: string;
  readonly min?: number;
  readonly max?: number;
  readonly minText?: string;
  readonly maxText?: string;
}

export function pushTonnageRangeErrors(
  errors: string[],
  tonnage: number,
  {
    label,
    min,
    max,
    minText = String(min),
    maxText = String(max),
  }: TonnageRangeOptions,
): void {
  if (!Number.isFinite(tonnage)) {
    if (min !== undefined && max !== undefined) {
      errors.push(
        `${label} tonnage must be a finite number between ${minText} and ${maxText} tons`,
      );
    } else if (min !== undefined) {
      errors.push(
        `${label} tonnage must be a finite number of at least ${minText} tons`,
      );
    } else if (max !== undefined) {
      errors.push(
        `${label} tonnage must be a finite number not exceeding ${maxText} tons`,
      );
    } else {
      errors.push(`${label} tonnage must be a finite number`);
    }
    return;
  }
  if (min === undefined && tonnage <= 0) {
    errors.push(`${label} tonnage must be greater than 0`);
    return;
  }
  if (min !== undefined && tonnage < min) {
    errors.push(`${label} tonnage must be at least ${minText} tons`);
  }
  if (max !== undefined && tonnage > max) {
    errors.push(`${label} tonnage cannot exceed ${maxText} tons`);
  }
}
