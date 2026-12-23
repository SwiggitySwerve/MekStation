/**
 * Sequential ids for float32 points, in first-seen order. Two points share an
 * id exactly when `pointKey` gives them one text: the same float32 values,
 * with -0 and NaN read as 0.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
const value = new Float32Array(3);
const word = new Int32Array(value.buffer);
const imul = Math.imul;

/** Where the search for a point's bits starts, before it is cut to the size
 * of the table. */
function firstSlot(a: number, b: number, c: number): number {
  let h = imul(a, 0x9e3779b1) ^ imul(b, 0x85ebca6b) ^ imul(c, 0xc2b2ae35);
  h = imul(h ^ (h >>> 16), 0x2c1b3c6d);
  return h ^ (h >>> 15);
}

/** One number for the directed edge between two ids of one weld, which stay
 * far below 2 ** 26. */
export const edgeKey = (from: number, to: number): number =>
  from * 0x4000000 + to;

export class PointWeld {
  size = 0;
  private mask: number;
  /** Slot to id + 1; 0 is empty. */
  private slots: Int32Array;
  /** Three float32 bit patterns per id. */
  private words: Int32Array;

  constructor(expected: number) {
    let capacity = 16;
    while (capacity < expected * 2) capacity *= 2;
    this.mask = capacity - 1;
    this.slots = new Int32Array(capacity);
    this.words = new Int32Array((capacity / 2) * 3);
  }

  /** The id of this point, adding it when it is new. */
  add(x: number, y: number, z: number): number {
    value[0] = x;
    value[1] = y;
    value[2] = z;
    if (!(value[0] > 0 || value[0] < 0)) value[0] = 0;
    if (!(value[1] > 0 || value[1] < 0)) value[1] = 0;
    if (!(value[2] > 0 || value[2] < 0)) value[2] = 0;
    const a = word[0],
      b = word[1],
      c = word[2];
    const { slots, words, mask } = this;
    let slot = firstSlot(a, b, c) & mask;
    for (;;) {
      const id = slots[slot] - 1;
      if (id < 0) break;
      if (
        words[3 * id] === a &&
        words[3 * id + 1] === b &&
        words[3 * id + 2] === c
      )
        return id;
      slot = (slot + 1) & mask;
    }
    const id = this.size++;
    slots[slot] = id + 1;
    words[3 * id] = a;
    words[3 * id + 1] = b;
    words[3 * id + 2] = c;
    if (this.size * 2 > mask) this.grow();
    return id;
  }

  private grow(): void {
    const capacity = (this.mask + 1) * 2;
    const mask = capacity - 1;
    const slots = new Int32Array(capacity);
    const words = new Int32Array((capacity / 2) * 3);
    words.set(this.words.subarray(0, 3 * this.size));
    for (let id = 0; id < this.size; id++) {
      let slot =
        firstSlot(words[3 * id], words[3 * id + 1], words[3 * id + 2]) & mask;
      while (slots[slot]) slot = (slot + 1) & mask;
      slots[slot] = id + 1;
    }
    this.mask = mask;
    this.slots = slots;
    this.words = words;
  }
}
