import { reportError, resetReporterForTests, setErrorReportingEnabled } from './remoteReporter';

const fetchMock = jest.fn(() => Promise.resolve({ ok: true }));
(globalThis as any).fetch = fetchMock;

beforeEach(() => {
  fetchMock.mockClear();
  resetReporterForTests();
});

describe('remote error reporter', () => {
  it('sends nothing unless enabled', () => {
    reportError('scope', 'boom');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends only the minimal, anonymous fields', () => {
    setErrorReportingEnabled(true);
    reportError('hazards:refresh', 'TypeError: x is undefined', 'at a (b.ts:1)');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string }];
    expect(url).toMatch(/\/client-errors$/);
    const body = JSON.parse(init.body);
    expect(Object.keys(body).sort()).toEqual(['appVersion', 'language', 'message', 'platform', 'scope', 'stack'].sort().filter(k => k in body));
    for (const forbidden of ['lat', 'lon', 'extra', 'email', 'userId', 'context']) expect(body).not.toHaveProperty(forbidden);
  });

  it('skips network failures, de-duplicates, and respects the per-session budget', () => {
    setErrorReportingEnabled(true);
    reportError('a', 'Network request failed');
    expect(fetchMock).not.toHaveBeenCalled();
    reportError('a', 'same', undefined, 0);
    reportError('a', 'same', undefined, 30_000); // inside the 60 s window
    expect(fetchMock).toHaveBeenCalledTimes(1);
    reportError('a', 'same', undefined, 61_000); // window passed
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (let i = 0; i < 40; i++) reportError('b', `distinct ${i}`);
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(20);
  });

  it('truncates oversized fields to the server limits', () => {
    setErrorReportingEnabled(true);
    reportError('s'.repeat(200), 'm'.repeat(1000), 'k'.repeat(5000));
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect(body.scope.length).toBe(60);
    expect(body.message.length).toBe(300);
    expect(body.stack.length).toBe(1500);
  });
});
