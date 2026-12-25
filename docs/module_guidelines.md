# Foundry VTT v14 & Foundryborne Daggerheart: TypeScript Module Guidelines

Standard operating procedure, architecture and collaboration contract for Foundry VTT v14 modules targeting the **Foundryborne Daggerheart** system (`daggerheart`).

**Baseline (checked December 2026):** Daggerheart 2.13.6, which requires Foundry 14.364+ and is verified on 14.371. Re-check this line, and section 9, at every release.

**MUST** = blocks a merge. **SHOULD** = deviate only with a comment explaining why.

---

## 1. Core Principles

- **Type safety.** No implicit or unexplained `any`. Treat everything from outside the module (flags, settings, socket data, API arguments, system data) as `unknown` until validated.
- **v14 native APIs.** `ApplicationV2`, `DialogV2`, ES modules, namespaced `foundry.*` imports. No `Application`, `FormApplication` or V1 `Dialog`. Treat deprecation warnings as defects.
- **Non-destructive integration.** Prefer documented hooks, settings and `CONFIG` extension points. If patching is unavoidable, use libWrapper, declare it as a dependency and add a test.
- **Least authority.** Clients can be modified. Permission and rule checks run on the client that performs the write.
- **Localized and accessible.** No hard-coded user-facing strings. UI is keyboard operable.
- **Honest consistency.** Know which writes are atomic (section 6). Do not claim more.

---

## 2. Project Structure & Tooling

```text
module-root/
├── module.json
├── tsconfig.json
├── vite.config.ts        # ES module + CSS, source maps on
├── vitest.config.ts
├── eslint.config.mjs
├── package.json          # lockfile committed
├── .env.example          # FOUNDRY_APP_PATH, FOUNDRY_DATA_PATH
├── LICENSE / CHANGELOG.md
├── lang/en.json
├── templates/
├── styles/
├── packs/                # built compendia (only if shipped)
├── packs-src/            # JSON/YAML sources, built with the Foundry CLI
├── scripts/verify-install.ts
├── tests/
│   ├── unit/             # pure logic, no Foundry globals
│   └── integration/      # runs inside Foundry (e.g. Quench)
└── src/
    ├── main.ts
    ├── constants.ts      # MODULE_ID, flag/setting/query names
    ├── settings.ts
    ├── types/
    ├── systems/daggerheart.ts
    ├── state/
    ├── apps/
    ├── hooks/
    ├── net/              # queries / sockets
    ├── migrations/
    ├── api/
    └── utils/
```

### `tsconfig.json`

```json
{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noImplicitOverride": true,
    "isolatedModules": true,
    "noEmit": true
  }
}
```

- **Foundry types:** use `fvtt-types` (League of Foundry Developers). Its v14 line is a beta, so pin an exact version and upgrade deliberately. Expect gaps. Isolate workarounds in `src/types/` with a comment.
- **Class fields:** with ES2022 class field semantics, a redeclared field can overwrite what a base constructor set. In `DataModel`, `Document` and application subclasses use `declare`.
- `noUncheckedIndexedAccess` covers index access in TypeScript. It does not validate runtime data.
- Vite transpiles without type checking, so CI MUST run `tsc --noEmit` separately.

---

## 3. Code Exchange & Review Protocol

### Exchanging code

- Give the **file path** with every block.
- Exchange a whole file (preferred below about 250 lines) or whole declarations (class, method, function, type), stating what each replaces or follows.
- Include changed imports and exports.
- No `// ... existing code ...` inside a replacement block.
- A shared signature or constant changes together with all its callers.
- Git diffs are fine between tools that apply them mechanically.
- State the Foundry and system versions assumed. AI-written Foundry code MUST be checked against the v14 API docs, because older APIs are easy to produce by mistake.

### Review checklist

1. **Boundary:** any `system.*` access outside `src/systems/`?
2. **Lifecycle:** async work awaited, errors caught, re-entrancy guarded?
3. **Multi-client:** what happens with a GM and two players connected? With no GM?
4. **Permissions:** who performs the write, and who checked the request?
5. **Failure:** what if a write rejects, is vetoed, or the client reloads halfway?
6. **Side effects:** are inputs or documents mutated unexpectedly?
7. **Types:** does `tsc --noEmit` pass with no new casts?

---

## 4. Public API & Types

Assign the API in `init` so consumers can rely on it from `setup` onwards. Methods that need world data check `game.ready`.

```ts
// src/types/api.d.ts
export interface ResourceAdjustmentResult {
  readonly previous: number;
  readonly current: number;
  readonly clamped: boolean;
}

export interface MyModuleAPI {
  readonly apiVersion: string; // semver of the API, not of the module
  adjustHope(actorUuid: string, delta: number): Promise<ResourceAdjustmentResult>;
}
```

- Freeze the API object. Return plain DTOs, not caches or DOM nodes.
- Validate every argument at the boundary; macro authors have no type checking. For numbers, check `Number.isInteger`.
- Public methods accept plain strings and brand them after validation (`ActorUuid`, `ItemUuid`).
- Model outcomes and query payloads as discriminated unions.

---

## 5. Lifecycle, Hooks & Concurrency

### Lifecycle

| Hook | Do | Don't |
| :--- | :--- | :--- |
| `init` | Check `game.system.id`; register settings, keybindings, data models, sheets, helpers, query handlers, API | Rely on world documents or `game.user` |
| `i18nInit` | Localize strings stored in `CONFIG` | |
| `setup` | Integrate with other modules' APIs | Register data models (too late) |
| `ready` | Read world documents, run migrations, warm caches, mount UI, attach `game.socket` listeners | Assume a GM is connected |

Custom document subtypes also need `documentTypes` in `module.json`.

### Hook rules

- `create*`, `update*` and `delete*` hooks fire on **every** client. A reaction that writes MUST pick one executor:

  ```ts
  Hooks.on("updateActor", (actor, changes, options, userId) => {
    if (!game.users.activeGM?.isSelf) return; // GM-side reaction
    // Use `userId !== game.user.id` instead for "only the initiator".
  });
  ```

- `pre*` hooks run only on the initiating client. Only a synchronous `return false` cancels.
- Hooks do not await async listeners. Catch errors inside them.
- A reaction that updates the same document MUST guard against loops (compare values, or pass a marker in `options`).
- Render hooks run on every re-render. Injection MUST be idempotent. For `ApplicationV2` they pass an `HTMLElement`, not jQuery.

### Per-document queue

```ts
// src/utils/queue.ts
const tails = new Map<string, Promise<unknown>>();

export function withDocumentLock<T>(uuid: string, task: () => Promise<T>): Promise<T> {
  const run = (tails.get(uuid) ?? Promise.resolve()).then(task);
  const tail: Promise<void> = run
    .then(() => undefined, () => undefined)
    .then(() => {
      if (tails.get(uuid) === tail) tails.delete(uuid);
    });
  tails.set(uuid, tail);
  return run;
}
```

- This serializes **only this module's calls on this client**. It does not block the system's sheets, other modules or other users.
- It is not re-entrant: locking the same UUID inside a task deadlocks. For several documents, acquire in sorted UUID order.
- Re-read values **inside** the lock.
- UI actions also keep an in-flight flag or disable their button.

---

## 6. Data Integrity

Foundry offers atomic batches but no locks, isolation levels or compare-and-swap.

| Situation | Strategy |
| :--- | :--- |
| Several fields, one document | One `document.update()` |
| Several embedded documents of one type | `createEmbeddedDocuments` / `updateEmbeddedDocuments` |
| Several documents, types or parents | `foundry.documents.modifyBatch([...])`: all succeed or none do |
| Anything `modifyBatch` cannot include (files, external calls, unverified cases such as world settings) | Idempotent steps plus compensation |

- **Validate before writing:** document type, permission, integer input, bounds.
- **A resolved `update()` is not proof of a change.** It can resolve to `undefined` when nothing differs or a `pre*` hook cancels. Check the result when it matters.
- **Lost updates:** writes are absolute values. Two clients reading `3` can both write `4`. Route shared resources through one writer (the active GM).
- **Compensation:** apply the inverse **delta** to the current value. Restoring an old snapshot can erase someone else's change. Compensation can also fail, so log enough to repair by hand.
- **`modifyBatch`:** a later operation cannot use an earlier one's result, and the caller needs permission for every operation. v14 uses `documentName`, not `documentType`.
- **Deleting or replacing keys:** use the v14 data field operators (`_del`, `_replace`). The `-=` and `==` key syntax is deprecated.
- **Durability:** persisted documents and settings are the source of truth. Report success only after the write is confirmed.

### Player-to-GM requests

Prefer `CONFIG.queries` with `User#query` over raw sockets: you get a target and a return value.

```ts
const QUERY = `${MODULE_ID}.spendFear`;

// init, on every client
CONFIG.queries[QUERY] = handleSpendFear; // validates its input, returns plain data

// caller
const gm = game.users.activeGM;
if (!gm) throw new NoActiveGMError();
const result = gm.isSelf
  ? await handleSpendFear(payload)
  : await withTimeout(gm.query(QUERY, payload, { timeout: 10_000 }), 10_000);
```

- **Identity is not given to the handler.** A `userId` inside the payload is a claim, not proof. Do not base authorization on it.
  - Low-stakes, table-trust actions: validate the game rules and accept the limitation. Document that.
  - Where identity matters: have the player write a request to a document they own (for example a flag on their own `User`), and let the active GM react to the update hook, whose `userId` argument identifies the initiator. Check that it matches the document owner, not a GM acting for them.
- Enforce a timeout on the caller's side as well.
- Querying needs the corresponding user permission; handle refusal.
- A timeout does not mean "not executed". Give requests an ID and persist processed IDs when a repeat would cause harm (in-memory sets are lost on reload).
- If using `game.socket` for broadcasts: set `"socket": true`, use the channel `module.<id>`, remember the sender does not receive its own message, and validate every payload.

---

## 7. Caching

**Do not cache by default.** World documents are already in memory. Add a cache only after measuring.

- Cache frozen plain snapshots, not `Document` instances.
- Key by **UUID**. Unlinked token actors share the base actor's `id` and are not in `game.actors`.
- Prefer invalidate-and-recompute to patching cached values.
- Invalidate on everything that feeds the value, for example:
  - `createActor`, `updateActor`, `deleteActor`
  - `createItem`, `updateItem`, `deleteItem`
  - `createActiveEffect`, `updateActiveEffect`, `deleteActiveEffect`
  - token and scene changes, if synthetic actors are included
  - `createSetting`, `updateSetting` for values such as Fear
- Time-based effect changes may not touch a document you watch. Test effect expiry.
- Provide `clearCache()`.

---

## 8. Foundry v14 Standards

### ApplicationV2

```ts
import { MODULE_ID } from "../constants";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class ExampleTrackerApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static override DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-tracker`, // fixed ID = one instance
    classes: [MODULE_ID],
    window: { title: "MY_MODULE.Tracker.Title", resizable: true },
    position: { width: 400, height: "auto" as const },
    actions: { refresh: ExampleTrackerApp.#onRefresh },
  };

  static override PARTS = {
    content: { template: `modules/${MODULE_ID}/templates/tracker.hbs` },
  };

  protected override async _prepareContext(
    options: foundry.applications.api.ApplicationV2.RenderOptions,
  ) {
    const context = await super._prepareContext(options);
    return { ...context /* plain view-model fields */ };
  }

  static async #onRefresh(this: ExampleTrackerApp, _event: PointerEvent, _target: HTMLElement) {
    await this.render();
  }
}
```

- Use `data-action` for clicks. Add other listeners in `_onRender`, and remove any global ones in `_onClose`.
- **Detached windows:** v14 applications can be popped out. Use `this.element.ownerDocument` and its `defaultView`, not the global `document` / `window`.
- Use multiple `PARTS` and `render({ parts: [...] })` for partial updates.
- Use `DialogV2` for prompts and confirmations; handle dismissal.

### Other v14 changes to respect

- Active Effect changes live in `effect.system.changes`.
- Measured templates were replaced by Scene Regions.
- Scenes can have multiple levels; do not assume a flat scene.

### Settings, flags, migrations

- Choose the scope deliberately: `world` (shared, GM-writable), `user` (per user, follows them across devices), `client` (per browser).
- Wrap `getFlag` / `setFlag` in typed helpers that **validate** the value. A type assertion is not validation.
- Store a `schemaVersion`. In `ready`, the active GM runs ordered, idempotent migrations and advances the version only after success. Include compendia and unlinked tokens if they hold module data.

### Security

- `{{value}}` escapes; `{{{value}}}` does not. Never pass user text through triple braces.
- Escape interpolated names in chat and dialog HTML (`foundry.utils.escapeHTML`). `game.i18n.format` does not do this for you.
- Do not use `eval` or build code from data.
- Hiding a button is not a permission check.
- World settings and actor flags are readable by clients. Do not store real secrets in them.

---

## 9. Daggerheart Integration

### Adapter

All system reads and writes go through `src/systems/daggerheart.ts`. It exports intent-level functions (`getHope`, `spendHope`, `markStress`, `getFear`), not paths.

Facts to build on (verify against the installed version):

| Topic | Note |
| :--- | :--- |
| Actor types | `character`, `companion`, `adversary`, `npc`, `environment`, `party`. Not all have the same resources. |
| HP and Stress | `system.resources.hitPoints` and `.stress` (there is **no** `resources.hp`). `value` counts **marked** slots: damage raises it, healing lowers it. |
| Hope | `system.resources.hope` on characters. Higher means more Hope. |
| Fear | Not actor data. It is a system world setting, so players cannot write it directly. Confirm the key in the system source and keep it in the adapter. |
| Armor, effective maxima | May be derived from items and effects. Read prepared values; write only to source fields confirmed in the system source. |
| Rolls | Duality results come with `dualityRoll` chat messages. Parse in one place and test Hope, Fear and Critical. |

- Do not re-implement automation the system already performs (check its automation settings), or resources get applied twice.
- Prefer calling a system method or action over writing raw paths when one exists.

```ts
export interface DHResource {
  value: number;
  max: number;
}

export interface DHCharacterResources {
  hitPoints: DHResource; // value = marked
  stress: DHResource;    // value = marked
  hope: DHResource;      // value = available
}

export function isResource(x: unknown): x is DHResource {
  if (typeof x !== "object" || x === null) return false;
  const r = x as Record<string, unknown>;
  return Number.isFinite(r["value"]) && Number.isFinite(r["max"]);
}
```

If a required path is missing, fail loudly with one clear notification. Do not default to `0` and write it back.

### Guard

```ts
Hooks.once("init", () => {
  if (game.system.id !== "daggerheart") return;
  // register everything else, including later hooks, from here
});
```

---

## 10. Testing & Verification

1. **Unit (Vitest):** clamping, mappers, roll parsing, queue ordering and recovery after rejection, compensation, cache invalidation, migrations. Pure code takes its dependencies as parameters.
2. **Install check (`npm run verify:install`, Node):**
   - `FOUNDRY_APP_PATH` for the core version, `FOUNDRY_DATA_PATH` for the system.
   - Compare both versions with `module.json`.
   - Check `documentTypes` in the system's `system.json` and referenced asset files.
   - Skip with a warning when unconfigured; release builds MUST run it.
3. **Schema contract (inside Foundry):** Daggerheart defines data models in JavaScript; there is no `template.json` and `system.json` has no field schema. Check `CONFIG.Actor.dataModels` **and** prepared data on test actors of each type, via Quench or a GM macro.
4. **Manual smoke matrix:**
   - GM + two players
   - no GM connected
   - two tabs spending the same resource
   - linked and unlinked tokens
   - detached window
   - light and dark theme
   - clean world with only this module, then with common modules
   - upgrade from the previous release with existing data

**Coverage:** at least 80% of lines in `state/`, `utils/` and pure adapter logic. Every bug fix adds a test where feasible.

---

## 11. Styling & Accessibility

- Scope every rule under `.my-module-id`.
- Use Foundry and Daggerheart CSS custom properties; check the system wiki's theming rules. Support light and dark.
- Avoid `!important` and unscoped element selectors.
- Use real `<button>`s, labels for inputs, visible focus, `aria-label` on icon-only controls. Do not convey state by color alone.

---

## 12. Errors & Logging

- One logger, prefixed with the module ID. Debug output behind a `client` setting.
- Catch at the boundaries (action handlers, hooks, query handlers): log the error with stack, show a localized notification.
- Return structured errors across queries (`{ ok: false, code }`).
- Never swallow errors or log other users' private content.

---

## 13. Release Checklist

Manifest essentials:

```json
{
  "id": "my-module-id",
  "version": "1.0.0",
  "compatibility": { "minimum": "14.364", "verified": "14.371", "maximum": "14" },
  "relationships": {
    "systems": [
      {
        "id": "daggerheart",
        "type": "system",
        "compatibility": { "minimum": "2.13.0", "verified": "2.13.6" }
      }
    ]
  },
  "esmodules": ["dist/main.js"],
  "styles": ["styles/module.css"],
  "languages": [{ "lang": "en", "name": "English", "path": "lang/en.json" }],
  "socket": false
}
```

- [ ] `id` matches the folder name; `socket` is `true` only if `game.socket` is used.
- [ ] Minimum versions are ones you actually tested (the values above are examples).
- [ ] `manifest` and `download` URLs point to the right release assets.
- [ ] `tsc --noEmit`, lint and unit tests pass in CI.
- [ ] Install check and schema contract pass.
- [ ] No missing localization keys; no console errors or deprecation warnings for GM or player.
- [ ] Migration tested; changelog and version bumped.
- [ ] Release zip contains no `.env`, secrets or `node_modules`.
- [ ] Licences checked: do not redistribute system art; Daggerheart text follows the DPCGL.
