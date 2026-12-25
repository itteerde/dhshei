# Daggerheart Trade (`dhshei`)

Vaults, chests and rewards for the Foundryborne Daggerheart system on Foundry VTT 14. Shops and bargaining follow in later phases.

## What phase 1 does

- **Vault or chest**: a new actor type. Set its owners with Foundry's ownership dialog.
- **Transfer** (button in the Actors tab): items and gold between characters, parties and vaults. The GM can also grant rewards, take items away (theft) or discard them.
- **Ledger** (GM): every transfer, each reversible.
- Gold follows the system's currency settings; paying breaks larger units and returns change.

## Shops (GM, from the Actors tab)

- Create, rename, copy and delete shops. Each is a journal entry that players have no permission on.
- **Search and add items** opens its own window: filters with counts, saved searches, select or add all matches.
- Stock: edit quantity and price per row or for a selection. An empty quantity is unlimited; an empty price uses the default.
- Set your own price table under **Default prices and quantities**. It ships empty.
- After editing a compendium, use the search window's rebuild button.

Not yet: buying and selling, shop multipliers, dispositions.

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

1. Create an actor of type "Vault or chest" and give a player ownership.
2. As GM, grant a weapon and 1 bag to the vault.
3. As the player, withdraw the weapon and 5 handfuls to a character.
4. As GM, reverse both entries in the ledger.
5. Try the player step with no GM connected.

## Design notes

- `src/domain` is pure and unit tested. Only `src/adapters` touches `system.*`.
- The active GM is the only writer. Players request through a flag on their own User.
- Item and gold changes go in one `modifyBatch`; the ledger is written afterwards.
- Linked actors only; unlinked tokens are not offered.
- Deviation from the guidelines: hand-written Foundry types instead of `fvtt-types` (see `src/types/foundry.d.ts`).
- Not yet built: public API, migrations (no stored schema to migrate), Quench tests.
