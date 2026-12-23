export interface ZipEntry {
  readonly name: string;
  /** Bit 0: the member is encrypted. */
  readonly flags: number;
  readonly mode: number;
  readonly size: number;
  /** Inflates the member and checks its name, length and CRC. */
  read(): Buffer;
}

export function readZip(archive: Buffer): ZipEntry[];
