import { isAmount } from "./money";

export interface TransferRequest {
  readonly id: string;
  /** Actor UUID, or null for a source. */
  readonly from: string | null;
  /** Actor UUID, or null for a sink. */
  readonly to: string | null;
  /** Item id on `from`, or an item UUID when granting. */
  readonly lines: readonly { readonly id: string; readonly quantity: number }[];
  readonly coins: number;
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;
const isRef = (x: unknown): x is string | null => x === null || (typeof x === "string" && x.length > 0);

export function parseRequest(x: unknown): TransferRequest | null {
  if (!isRecord(x)) return null;
  const { id, from, to, lines, coins } = x;
  if (typeof id !== "string" || !isRef(from) || !isRef(to) || !isAmount(coins) || !Array.isArray(lines)) return null;
  const parsed: { id: string; quantity: number }[] = [];
  for (const line of lines as unknown[]) {
    if (!isRecord(line) || typeof line["id"] !== "string" || !isAmount(line["quantity"])) return null;
    parsed.push({ id: line["id"], quantity: line["quantity"] });
  }
  return { id, from, to, lines: parsed, coins };
}
