export const DENOMINATIONS = ["coins", "handfuls", "bags", "chests"] as const;
export type Denomination = (typeof DENOMINATIONS)[number];
export type Purse = Readonly<Record<Denomination, number>>;

/** Value of one unit, in coins. */
export const VALUE: Purse = { coins: 1, handfuls: 10, bags: 100, chests: 1000 };
export const EMPTY: Purse = { coins: 0, handfuls: 0, bags: 0, chests: 0 };

export const total = (purse: Purse): number => DENOMINATIONS.reduce((sum, d) => sum + purse[d] * VALUE[d], 0);

export const isAmount = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;

/**
 * Removes an amount (in coins), spending small units first and breaking one larger unit if needed.
 * Returns null when the purse is too poor, or change would need a disabled unit.
 */
export function pay(purse: Purse, amount: number, enabled: readonly Denomination[]): Purse | null {
  if (!isAmount(amount) || amount > total(purse)) return null;
  const next = { ...purse };
  let rest = amount;
  for (const d of DENOMINATIONS) {
    const take = Math.max(0, Math.min(next[d], Math.floor(rest / VALUE[d])));
    next[d] -= take;
    rest -= take * VALUE[d];
  }
  if (rest === 0) return next;
  const broken = DENOMINATIONS.find((d) => next[d] > 0 && VALUE[d] > rest);
  if (!broken) return null;
  next[broken] -= 1;
  let change = VALUE[broken] - rest;
  for (const d of [...DENOMINATIONS].reverse()) {
    if (!enabled.includes(d)) continue;
    const count = Math.floor(change / VALUE[d]);
    next[d] += count;
    change -= count * VALUE[d];
  }
  return change === 0 ? next : null;
}

/** Adds an amount, then rolls ten of a unit into the next one if that unit is enabled. */
export function receive(purse: Purse, added: Purse, enabled: readonly Denomination[]): Purse {
  const next = { ...purse };
  for (const d of DENOMINATIONS) next[d] += added[d];
  DENOMINATIONS.forEach((d, i) => {
    const up = DENOMINATIONS[i + 1];
    if (!up || !enabled.includes(up) || next[d] < 10) return;
    next[up] += Math.floor(next[d] / 10);
    next[d] %= 10;
  });
  return next;
}
