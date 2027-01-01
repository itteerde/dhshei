# Daggerheart Trade (`dhshei`)

Vaults, chests and rewards for the Foundryborne Daggerheart system on Foundry VTT 14. Shops and bargaining follow in later phases.

## What phase 1 does

- **Vault or chest**: a party actor marked by a flag; create it with **New vault or chest** under **$** in the left controls. Set its owners with Foundry's ownership dialog.
- **Transfer** (under **$** in the left controls): items and gold between characters, parties and vaults. The GM can also grant rewards, take items away (theft) or discard them.
- **Ledger** (GM): every transfer, each reversible.
- Gold follows the system's currency settings; paying breaks larger units and returns change.

## Shops (GM, under **$** in the left controls)

- Create, rename, copy and delete shops. Each is a journal entry that players have no permission on.
- **Search and add items** opens its own window: filters with counts, saved searches, select or add all matches.
- Stock: edit quantity and price per row or for a selection. An empty quantity is unlimited; an empty price uses the default.
- Set your own price table under **Default prices and quantities**. It ships empty.
- After editing a compendium, use the search window's rebuild button.

## Prices

The shop sells at the base price and buys at half. The base price is the first of: your own price for the item, that of its compendium original, one with the same name and type, the tier average (weapons, armor), the type default (consumables, loot). Edit them under **Item prices** or with **Edit prices** in the item search; export and import as JSON. New rules go into `src/domain/pricing.ts`.

The **$** controls, like all left controls in Foundry, need an open scene.

## Tiers and random prices

Weapons and armor have their own tier. Consumables and loot take one from the roll table that lists them (by default in quarters of the table; change under **Table tiers**), or the one you set in the item search. **Randomize prices** in a shop rolls new shop prices within a range per tier. The books' ranges are the default.

## Tags

Tick **Edit prices and tags** in the item search, select items and add or remove tags. **Manage tags** renames, merges and deletes them and marks which ones players see at the trading table (new tags are private). Tags live in world data, not on the items, and are part of the price export.

## Trading table

The GM opens it from a shop, picks the participants and the face. It opens for their owners. Players drag or add items to buy and to sell, both sides send quotes, and only the other side can accept. A cart change voids the open quote. One table at a time.

After agreement, the face's owner (or the GM) presses a button to pay with, or receive into, the face or the active party. Items bought go to the chosen recipients; sold items join the stock. A merchant starts with 10 chests.

Not yet: reversing shop deals from the ledger, shop multipliers, dispositions.

## Develop and test locally

```powershell
npm ci
Copy-Item .env.example .env   # then edit the two paths
npm run deploy:local          # build and copy into Data/modules/dhshei
npm run dev                   # redeploy on every change
npm run check                 # typecheck, lint, tests, build
```

Restart Foundry after the first deploy or a `module.json` change; otherwise reload the world.

## Release

```powershell
npm run verify:install
git tag v0.1.0
git push origin v0.1.0
```

## First test in Foundry (not yet verified)

1. Use **New vault or chest** and give a player ownership. Check that it did not become the active party.
2. As GM, grant a weapon and 1 bag to the vault.
3. As the player, withdraw the weapon and 5 handfuls to a character.
4. As GM, reverse both entries in the ledger.
5. Try the player step with no GM connected.
6. Disable the module and reload: vaults open as party sheets, and the console shows no errors. Enable it again.

## Disabling or uninstalling

No own document types. Vaults remain as party actors with their items and gold. Shops remain as journal entries without pages; their stock stays in flags. Settings and user flags stay unused. Keep it this way for new features.

## Design notes

- `src/domain` is pure and unit tested. Only `src/adapters` touches `system.*`.
- The active GM is the only writer. Players request through a flag on their own User.
- Item and gold changes go in one `modifyBatch`; the ledger is written afterwards.
- Linked actors only; unlinked tokens are not offered.
- Deviation from the guidelines: hand-written Foundry types instead of `fvtt-types` (see `src/types/foundry.d.ts`).
- Not yet built: public API, migrations (no stored schema to migrate), Quench tests.
