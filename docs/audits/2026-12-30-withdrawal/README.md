# Choosing a withdrawal edge · 30 December 2026

A player needs to choose where a unit will leave the map and check the direction before giving a permanent order.

## Compact compass

W and E now sit 2 px apart. N and S line up with the gap. The window is 46 px narrower and each key still measures 44 × 44 px. The movement pad keeps its centre button.

| Before · 248 px                                  | After · 202 px                                                      |
| ------------------------------------------------ | ------------------------------------------------------------------- |
| ![The empty space between W and E](./spaced.png) | ![W and E together with N above the gap and S below](./compact.png) |

We checked 180 states across five screen sizes and six camera angles. The smallest clear share of the phone map rose from 70.9% to 74.5% while choosing an exit. It stayed at 72.3% or more after confirmation. No movement cost was cut in two.

Three reviewers scored 18 views. On the north-facing desktop map an enemy showed through W. Moving the menu onto open ground raised the median colour score from 8 to 10 and access from 8 to 9 in both affected views. The table groups views with identical final medians.

| State                          | Views | Purpose | Grouping | Buttons | Words | Type | Colour | Consistency | Access |
| ------------------------------ | ----: | ------: | -------: | ------: | ----: | ---: | -----: | ----------: | -----: |
| No edge selected               |     5 |       9 |       10 |       9 |     9 |    9 |     10 |          10 |      9 |
| Edge selected                  |    11 |      10 |       10 |      10 |    10 |    9 |     10 |          10 |      9 |
| Keyboard focus on confirmation |     2 |      10 |       10 |       9 |    10 |    9 |      9 |          10 |      9 |

## First compass design

The old menu started with North selected. The new compass starts empty. Its letters follow the camera, so East can be at the bottom of a turned map. Turning the view keeps the same exit. Only the red check issues the order.

| Before                                                               | After                                                                             |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| ![The old picker with East selected on a turned board](./before.png) | ![Atlas, the selected E and the full question above the two answers](./after.png) |

![Choosing North, West, South and East without giving the order](./choose.gif)

At five screen sizes and six camera angles, we checked the empty compass, all four choices and the accepted order. Both measures left at least 70.9% of the map clear on phones. The 375 × 548 view kept “Withdrawing south” between Eject and Concede without scrolling.

Three reviewers scored 16 screenshots. The larger selected letter and gold question raised the median colour score from 8 to 9 in all seven selected views. Every aspect reached a median of at least 9 out of 10.
