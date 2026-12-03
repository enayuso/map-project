export async function withRequestTimeout<T>(
  request: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  parent?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const abortError = new Error('Request cancelled');
  abortError.name = 'AbortError';
  if (parent?.aborted) throw abortError;

  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel = () => {};
  const interrupted = new Promise<never>((_, reject) => {
    cancel = () => {
      reject(abortError);
      controller.abort();
    };
    timer = setTimeout(() => {
      reject(new Error('Request timed out'));
      controller.abort();
      controller.abort();
    }, timeoutMs);
  });
  parent?.addEventListener('abort', cancel);
  try {
    return await Promise.race([interrupted, request(controller.signal)]);
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener('abort', cancel);
  }
}
