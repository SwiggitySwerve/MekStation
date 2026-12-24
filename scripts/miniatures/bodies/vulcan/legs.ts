import { type AddPart, add, lerp } from '../mesh';
import { xdrum, ball, slab, beam } from '../shapes';
import { hull } from '../solids';

// The right knee leads and the left foot trails. The greaves follow the ankle axes.
export function legs(part: AddPart): void {
  for (const { side, s, hip, knee, ankle, heel, toe } of [
    {
      side: 'right',
      s: 1,
      hip: [9.4, 1, 54],
      knee: [11.8, 10.6, 33],
      ankle: [13, 10.2, 9],
      heel: 4.6,
      toe: 24.4,
    },
    {
      side: 'left',
      s: -1,
      hip: [-9.4, 1, 54],
      knee: [-11.8, 2.6, 33],
      ankle: [-11, -5, 9],
      heel: -13.4,
      toe: 8.6,
    },
  ] as const) {
    const addLeg: AddPart = (name, mesh) => part(name + '-' + side, mesh),
      x = ankle[0],
      fy = 3.6;
    addLeg('hip-drum', xdrum([7.4 * s, 1, 54], 3.5, 6.8, s, 20));
    addLeg('hip-ball', ball(hip, 3.5, 16));
    // Centre the actuator below the hip cut so a lost leg takes it.
    // The top still sits inside the hip ball.
    addLeg(
      'thigh-actuator',
      beam(lerp(hip, knee, 0.14), lerp(hip, knee, 0.74), [5.4, 6], [5.4, 6]),
    );
    addLeg(
      'thigh',
      beam(
        lerp(hip, knee, 0.37),
        lerp(hip, knee, 0.9),
        [7, 7.8],
        [5.8, 6.6],
        1.2,
      ),
    );
    addLeg(
      'thigh-plate',
      beam(
        add(lerp(hip, knee, 0.42), [0, fy, 0]),
        add(lerp(hip, knee, 0.78), [0, fy - 0.3, 0]),
        [5.2, 2.2],
        [4.2, 2],
        0.6,
      ),
    );
    addLeg(
      'thigh-flank',
      beam(
        add(lerp(hip, knee, 0.4), [3.3 * s, -0.4, 0]),
        add(lerp(hip, knee, 0.7), [3 * s, -0.4, 0]),
        [1.6, 4.6],
        [1.4, 3.6],
        0.4,
      ),
    );
    addLeg('knee', xdrum(knee, 3.3, 7.6, s, 20));
    addLeg(
      'knee-cap',
      hull(
        [
          [-3.2, 1.6, -4.4],
          [3.2, 1.6, -4.4],
          [-3.7, 1.6, 3.4],
          [3.7, 1.6, 3.4],
          [-2.4, 4.6, -3.6],
          [2.4, 4.6, -3.6],
          [-2.8, 5.8, 2.2],
          [2.8, 5.8, 2.2],
          [0, 5, 6],
          [0, 2.4, 6.2],
        ].map(([x, y, z]) => add(knee, [x, y, z])),
      ),
    );
    addLeg(
      'shin',
      beam(
        lerp(knee, ankle, 0.06),
        lerp(knee, ankle, 0.94),
        [5, 5.6],
        [5.8, 6.6],
        1.1,
      ),
    );
    addLeg(
      'greave',
      beam(
        add(lerp(knee, ankle, 0.24), [0, 3.1, 0]),
        add(lerp(knee, ankle, 0.82), [0, 3.8, 0]),
        [5.2, 2.4],
        [7, 2.8],
        0.7,
      ),
    );
    addLeg(
      'greave-ridge',
      beam(
        add(lerp(knee, ankle, 0.28), [0, 4.3, 0]),
        add(lerp(knee, ankle, 0.74), [0, 5.1, 0]),
        [1.8, 1.4],
        [2.2, 1.6],
        0.4,
      ),
    );
    addLeg(
      'calf',
      beam(
        add(lerp(knee, ankle, 0.3), [0, -3, 0]),
        add(lerp(knee, ankle, 0.7), [0, -3.6, 0]),
        [4.4, 3.4],
        [3.6, 3],
        0.8,
      ),
    );
    addLeg(
      'achilles',
      beam(
        add(lerp(knee, ankle, 0.66), [0, -3.6, 0]),
        add(ankle, [0, -3.2, -0.4]),
        [1.8, 1.8],
        [1.8, 1.8],
        0.5,
      ),
    );
    addLeg(
      'shin-flank',
      beam(
        add(lerp(knee, ankle, 0.3), [3 * s, 0, 0]),
        add(lerp(knee, ankle, 0.62), [3.2 * s, 0, 0]),
        [1.5, 4],
        [1.5, 4.4],
        0.4,
      ),
    );
    addLeg('ankle', xdrum(ankle, 2.6, 8.4, s, 20));
    addLeg(
      'ankle-cuff',
      slab(
        [
          [10.4, x - 4.1, x + 4.1, ankle[1] - 3.8, ankle[1] + 4.6],
          [13.4, x - 3.4, x + 3.4, ankle[1] - 3.2, ankle[1] + 4],
        ],
        1,
      ),
    );
    addLeg(
      'instep',
      slab(
        [
          [3, x - 3.6, x + 3.6, ankle[1] - 3.6, ankle[1] + 5.4],
          [8.8, x - 2.6, x + 2.6, ankle[1] - 2.6, ankle[1] + 3],
        ],
        0.9,
      ),
    );
    addLeg(
      'sole',
      slab(
        [
          [0, x - 4.6, x + 4.6, heel + 1.2, toe - 6.2],
          [2, x - 5, x + 5, heel + 0.6, toe - 5.6],
          [4.4, x - 3.9, x + 3.9, heel + 2.4, toe - 7.4],
        ],
        1.4,
      ),
    );
    addLeg(
      'heel',
      slab(
        [
          [0, x - 2.6, x + 2.6, heel, heel + 4],
          [3.4, x - 2, x + 2, heel + 0.8, heel + 4],
        ],
        0.7,
      ),
    );
    for (const t of [-1, 1]) {
      const tx = x + 2.7 * t;
      addLeg(
        'toe' + (t > 0 ? '-outer' : '-inner'),
        hull([
          [tx - 2.2, toe - 7.4, 0],
          [tx + 2.2, toe - 7.4, 0],
          [tx - 1.6, toe, 0],
          [tx + 1.6, toe, 0],
          [tx - 2.2, toe - 7.4, 3.6],
          [tx + 2.2, toe - 7.4, 3.6],
          [tx - 1.2, toe - 0.4, 1.7],
          [tx + 1.2, toe - 0.4, 1.7],
          [tx - 1.8, toe - 3.6, 3],
          [tx + 1.8, toe - 3.6, 3],
        ]),
      );
    }
  }
}
