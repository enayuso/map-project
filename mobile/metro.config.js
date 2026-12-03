const { createHash } = require('node:crypto');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

// Release settings are injected at transform time. Include them in the
// transform cache key so a rebuild cannot reuse a bundle for a prior origin.
const releaseSettings = [
  process.env.BELIZEMAP_API_ORIGIN,
  process.env.BELIZEMAP_SEARCH_KEY,
  process.env.BELIZEMAP_APPLE_SIGN_IN,
];
const config = releaseSettings.some(Boolean)
  ? { cacheVersion: createHash('sha256').update(JSON.stringify(releaseSettings)).digest('hex') }
  : {};
module.exports = mergeConfig(getDefaultConfig(__dirname), config);
