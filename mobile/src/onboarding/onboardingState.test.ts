import AsyncStorage from '@react-native-async-storage/async-storage';
import { hasSeenOnboarding, markOnboardingSeen } from './onboardingState';

describe('onboardingState', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('is unseen on a fresh install and seen once marked', async () => {
    expect(await hasSeenOnboarding()).toBe(false);
    await markOnboardingSeen();
    expect(await hasSeenOnboarding()).toBe(true);
  });
});
