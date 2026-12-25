/** Price fields are in handfuls; with the system's coin unit on, one decimal is a coin. */
import { denominationLabel, enabledDenominations } from "../adapters/daggerheart";

export const coinsOn = (): boolean => enabledDenominations().includes("coins");
export const priceStep = (): number => (coinsOn() ? 1 : 10);
export const toInput = (coins: number | null): string => (coins === null ? "" : String(coins / 10));
export const handfulLabel = (): string => denominationLabel("handfuls");

export function fromInput(value: string): number | null {
  const number = Number(value.replace(",", "."));
  if (value.trim() === "" || !Number.isFinite(number) || number < 0) return null;
  return Math.round((number * 10) / priceStep()) * priceStep();
}
