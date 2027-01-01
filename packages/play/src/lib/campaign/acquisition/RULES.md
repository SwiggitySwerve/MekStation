# Part orders

An order on the shopping list is paid for when it is placed. Its status says where its parts are, and only [`updateRequest`](shoppingList.ts) changes it, by one table:

| Status       | May become              | When                                                                                                                                  |
| ------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `pending`    | `pending`, `in_transit` | A search finds nothing, and the wait starts; or it finds the parts. Without the acquisition system every order ships on the next day. |
| `in_transit` | `delivered`             | The delivery day has come and the force is not traveling.                                                                             |
| `delivered`  | nothing                 | The parts are in stores, or belong to the refit that ordered them.                                                                    |
| `rolling`    | nothing                 | Never written.                                                                                                                        |
| `failed`     | nothing                 | Only in old saves; `normalizeShoppingList` reads it as `pending`.                                                                     |

- Any other move, a change that names no valid status (`status: undefined`), and any change to an order the list no longer holds, leaves the list as it is. So a delivered order cannot travel again and enter stores twice, and an order cancelled for its money cannot still be found.
- `takeFromRequest` splits off what was found. The part split off obeys the same table. Units and price come from the order in the list, not from the caller's copy, so the parts of an order always add up to what was paid for. Asking for no units, or for more than the order has left, leaves the list as it is.
- Cancelling is no status: the order leaves the list and its price comes back (`removeAcquisitionRequest`). A delivered order is only cleared from the list. A refit's order is cancelled with the refit ([refit rules](../refit/refitPipeline.RULES.md)).
- Setting a spare aside for a refit, and giving it back, changes no status.
- The day's save commits the moves with the money and stores of that day. A day that is rolled back takes all of them back.
