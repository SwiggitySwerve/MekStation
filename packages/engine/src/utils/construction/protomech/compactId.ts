/** An equipment id or BLK name in lowercase letters and digits only. */
export function compactId(id: string): string {
  return id.toLowerCase().replace(/[^a-z0-9]/g, '');
}
