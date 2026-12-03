jest.mock('react-native', () => ({
  Platform: { OS: 'android', Version: 35 },
  NativeModules: { NavigationNotificationModule: { start: jest.fn(), stop: jest.fn(), update: jest.fn() } },
  PermissionsAndroid: { request: jest.fn() },
}));

describe('Android navigation notification startup', () => {
  function load() {
    const { NativeModules, PermissionsAndroid } = jest.requireMock('react-native');
    let resolvePermission!: (value: string) => void;
    PermissionsAndroid.request.mockReturnValue(new Promise(resolve => { resolvePermission = resolve; }));
    return {
      ...require('./androidNavNotification') as typeof import('./androidNavNotification'),
      native: NativeModules.NavigationNotificationModule,
      requestPermission: PermissionsAndroid.request,
      allow: () => resolvePermission('granted'),
    };
  }

  beforeEach(() => { jest.resetModules(); });

  it('never starts foreground GPS if the trip ends while permission is pending', async () => {
    const { syncNavNotification, endNavNotification, native, allow } = load();
    const pending = syncNavNotification('Navigation active', 'Waiting for GPS');
    await Promise.resolve();
    endNavNotification();
    allow();
    await pending;
    expect(native.start).not.toHaveBeenCalled();
  });

  it('starts only the current trip with its latest guidance after a shared permission request', async () => {
    const { syncNavNotification, endNavNotification, native, allow, requestPermission } = load();
    const ended = syncNavNotification('Old trip', '');
    endNavNotification();
    const current = syncNavNotification('New trip', 'Waiting');
    await syncNavNotification('Turn left', 'Arrive 7:00 AM (Belize time)');
    expect(native.update).not.toHaveBeenCalled();
    allow();
    await Promise.all([ended, current]);
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(native.start).toHaveBeenCalledTimes(1);
    expect(native.start).toHaveBeenCalledWith('Turn left', 'Arrive 7:00 AM (Belize time)');
    endNavNotification();
    expect(native.stop).toHaveBeenCalledTimes(1);
  });
});
