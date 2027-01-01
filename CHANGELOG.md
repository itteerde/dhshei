# Changelog

## 0.9.0

- Consumables and loot get tiers from the loot roll tables, or set by the GM; tier prices now apply to them.
- Randomize shop prices within a range per tier.
- Payment: the face picks its own actor or the party; replaces the payer list and payout step.
- Fix: the search cursor jumped to the start at the trading table.

## 0.8.1

- Fix: the Shops button did nothing, and shops opened when leaving the "$" group.

## 0.8.0

- All windows are behind a "$" control group on the left instead of buttons in the Actors tab.
- "No tier" is a value of the tier filter, replacing the checkbox. Saved searches that relied on it need that value ticked.
- No unit breakdown in the price editor.

## 0.7.1

- Amounts are typed in coins (handfuls if the coin unit is off) and shown from the largest unit down.

## 0.7.0

- Own item tags: bulk add and remove, filter by any or all, untagged filter, public tags for players, included in the export.

## 0.6.0

- Base prices: tier averages, type defaults, world overrides, price edit mode, import and export. Shops sell at base and buy at half.
- Search and filters at the trading table; clearer standing offer.
- Earlier per-tier entries in the old price dialog are no longer used.

## 0.5.0

- Payment and payout steps; agreed deals move items and gold, update stock and merchant gold, and are logged.

## 0.4.0

- Shared trading table: cart, live fair market price, quotes, agreement. Items and gold do not move yet.

## 0.3.0

- **Breaking:** vaults and chests are now flagged system party actors instead of an own actor type, so disabling or uninstalling the module causes no errors. Delete vaults made with an earlier version before updating.

## 0.2.0

- GM shop manager and a separate item search window with filters, saved searches and bulk add.

## 0.1.0

- Vaults and chests, transfers, rewards, ledger with reversal.
