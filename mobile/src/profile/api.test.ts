import { fetchProfile, ProfileAuthError } from './api';

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test('times out a stalled response body as well as the initial connection', async () => {
  jest.useFakeTimers();
  const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
    status: 200,
    ok: true,
    json: () => new Promise(() => {}),
  } as Response);
  const result = fetchProfile('fixture').catch(error => error);
  await jest.advanceTimersByTimeAsync(8000);
  expect(await result).toEqual(expect.objectContaining({
    message: 'Could not reach the account service. Check your connection and try again.',
  }));
  expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
});

test('clears expired sessions without waiting for a response body', async () => {
  const json = jest.fn(() => new Promise(() => {}));
  jest.spyOn(globalThis, 'fetch').mockResolvedValue({ status: 401, json } as unknown as Response);
  await expect(fetchProfile('expired-fixture')).rejects.toBeInstanceOf(ProfileAuthError);
  expect(json).not.toHaveBeenCalled();
});
