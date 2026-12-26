/** One queue for every write of the active GM: transfers and deals must not interleave. */
let tail: Promise<unknown> = Promise.resolve();

export function queued<T>(task: () => Promise<T>): Promise<T> {
  const run = tail.then(task);
  tail = run.catch(() => undefined);
  return run;
}
