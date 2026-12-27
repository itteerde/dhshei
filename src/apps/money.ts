/** Price fields are in handfuls; with the system's coin unit on, one decimal is a coin. */
import { denominationLabel, enabledDenominations } from "../adapters/daggerheart";
import { split } from "../domain/transfer";

export const coinsOn = (): boolean => enabledDenominations().includes("coins");
export const priceStep = (): number => (coinsOn() ? 1 : 10);
export const toInput = (coins: number | null): string => (coins === null ? "" : String(coins / 10));
export const handfulLabel = (): string => denominationLabel("handfuls");

export function fromInput(value: string): number | null {
  const number = Number(value.replace(",", "."));
  if (value.trim() === "" || !Number.isFinite(number) || number < 0) return null;
  return Math.round((number * 10) / priceStep()) * priceStep();
}

/** An amount in the system's enabled units, e.g. "1 Bags, 5 Handfuls". */
export function gold(coins: number | null): string {
  if (coins === null) return "—";
  const units = enabledDenominations();
  const rounded = Math.round(Math.abs(coins) / priceStep()) * priceStep();
  const purse = split(rounded, units);
  const text = units.reverse().filter((d) => purse[d]).map((d) => `${purse[d]} ${denominationLabel(d)}`).join(", ");
  return `${coins < 0 ? "−" : ""}${text || `0 ${handfulLabel()}`}`;
}
