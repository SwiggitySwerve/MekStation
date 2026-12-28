import { SeededRandom } from '../../core/SeededRandom';

/** Every die shows the same face. */
export class Loaded extends SeededRandom {
  constructor(public face: number) {
    super(1);
  }
  override next(): number {
    return (this.face - 0.5) / 6;
  }
}
