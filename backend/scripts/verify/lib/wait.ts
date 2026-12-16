export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export interface PollOptions {
  timeoutMs: number;
  intervalMs: number;
}

export type PollResult<T> = { done: true; value: T } | { done: false; value: T | undefined };

export const pollUntil = async <T>(
  read: () => Promise<T>,
  isDone: (value: T) => boolean,
  { timeoutMs, intervalMs }: PollOptions,
): Promise<PollResult<T>> => {
  const deadline = Date.now() + timeoutMs;
  let last: T | undefined;
  for (;;) {
    last = await read();
    if (isDone(last)) return { done: true, value: last };
    if (Date.now() + intervalMs > deadline) return { done: false, value: last };
    await sleep(intervalMs);
  }
};
