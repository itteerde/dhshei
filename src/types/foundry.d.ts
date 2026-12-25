/*
 * Minimal declarations for the Foundry APIs this module uses.
 * Deviation from guidelines section 2 (fvtt-types): its v14 line is still a beta. Replace when it is stable.
 */
export {};

declare global {
  interface FoundryCollection<T> extends Iterable<T> { get(id: string): T | undefined }

  interface FoundryItem {
    id: string; uuid: string; name: string; type: string; img: string;
    documentName: string;
    system: { quantity?: number };
    toObject(): Record<string, unknown>;
  }

  interface FoundryActor {
    id: string; uuid: string; name: string; img: string; type: string;
    isOwner: boolean; isToken: boolean; documentName: string;
    system: { gold?: unknown; metadata?: { unquantifiable?: string[] } };
    items: FoundryCollection<FoundryItem>;
    testUserPermission(user: FoundryUser, level: "OWNER"): boolean;
  }

  interface FoundryUser {
    id: string; name: string; isGM: boolean; isSelf: boolean;
    getFlag(scope: string, key: string): unknown;
    setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
  }

  const game: {
    system: { id: string; settings: { homebrew: { currency: Record<string, { enabled: boolean; label: string }> } } };
    user: FoundryUser;
    users: { activeGM: FoundryUser | null };
    actors: FoundryCollection<FoundryActor>;
    i18n: { localize(key: string): string };
    settings: {
      register(ns: string, key: string, data: object): void;
      get(ns: string, key: string): unknown;
      set(ns: string, key: string, value: unknown): Promise<unknown>;
    };
  };

  const ui: { notifications: { info(m: string): void; warn(m: string): void; error(m: string): void } };

  const Hooks: {
    once(hook: string, fn: (...args: never[]) => void): void;
    on(hook: string, fn: (...args: never[]) => void): void;
  };

  const CONFIG: { Actor: { dataModels: Record<string, unknown>; documentClass: unknown } };

  function fromUuid(uuid: string): Promise<unknown>;

  interface FoundryApplication {
    element: HTMLElement;
    render(options?: { force?: boolean }): Promise<unknown>;
    close(): Promise<unknown>;
  }
  interface FoundrySheet extends FoundryApplication { actor: FoundryActor }

  type ApplicationBase<T> = new (options?: object) => T & {
    _prepareContext(options: object): Promise<Record<string, unknown>>;
    _onRender(context: object, options: object): Promise<void>;
  };

  namespace foundry {
    const abstract: { TypeDataModel: new (...args: never[]) => object };
    const data: { fields: Record<"NumberField" | "SchemaField", new (...args: unknown[]) => object> };
    const utils: { randomID(): string; deepClone<T>(value: T): T };
    const documents: { modifyBatch(operations: object[]): Promise<unknown> };
    namespace applications {
      const api: {
        ApplicationV2: ApplicationBase<FoundryApplication>;
        HandlebarsApplicationMixin<T>(base: T): T;
        DialogV2: { confirm(options: object): Promise<boolean | null> };
      };
      const sheets: { ActorSheetV2: ApplicationBase<FoundrySheet> };
      const apps: { DocumentSheetConfig: { registerSheet(documentClass: unknown, scope: string, sheet: unknown, options: object): void } };
      const ux: { TextEditor: { implementation: { getDragEventData(event: DragEvent): Record<string, unknown> } } };
    }
  }
}
