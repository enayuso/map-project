import { createShare } from './api';

it('aborts a stalled owner-aware create without retrying the POST', async () => {
  jest.useFakeTimers();
  const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
  try {
    const request = createShare(17.49, -88.19);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toEqual(expect.stringMatching(/\/shares\/owned$/));
    expect(init?.method).toBe('POST');
    expect(init?.signal?.aborted).toBe(false);
    await Promise.all([
      expect(request).rejects.toThrow('Request timed out'),
      jest.advanceTimersByTimeAsync(8_000),
    ]);
    expect(init?.signal?.aborted).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    fetch.mockRestore();
    jest.useRealTimers();
  }
});
