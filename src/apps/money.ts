/**
 * Amounts are typed as one number in the smallest unit in use (coins, or handfuls with coins off)
 * and shown from the largest unit down.
 */
import { denominationLabel, enabledDenominations } from "../adapters/daggerheart";
import { split } from "../domain/transfer";

export const coinsOn = (): boolean => enabledDenominations().includes("coins");
/** Coins per typed 1. */
export const priceStep = (): number => (coinsOn() ? 1 : 10);
export const toInput = (coins: number | null): string => (coins === null ? "" : String(coins / priceStep()));
export const unitLabel = (): string => denominationLabel(coinsOn() ? "coins" : "handfuls");

export function fromInput(value: string): number | null {
  const number = Number(value.replace(",", "."));
  if (value.trim() === "" || !Number.isFinite(number) || number < 0) return null;
  return Math.round(number) * priceStep();
}

/** An amount in the system's enabled units, e.g. "1 Bags, 5 Handfuls". */
export function gold(coins: number | null): string {
  if (coins === null) return "—";
  const units = enabledDenominations();
  const rounded = Math.round(Math.abs(coins) / priceStep()) * priceStep();
  const purse = split(rounded, units);
  const text = units.reverse().filter((d) => purse[d]).map((d) => `${purse[d]} ${denominationLabel(d)}`).join(", ");
  return `${coins < 0 ? "−" : ""}${text || `0 ${unitLabel()}`}`;
}
