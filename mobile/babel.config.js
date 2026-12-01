const { releaseConfig, injectReleaseConfig } = require('./release-config');

module.exports = api => {
  const production = api.env('production');
  if (production) {
    api.cache.using(() => process.env.BELIZEMAP_API_ORIGIN);
    api.cache.using(() => process.env.BELIZEMAP_SEARCH_KEY);
  }
  return {
    presets: ['module:@react-native/babel-preset'],
    plugins: production ? [[injectReleaseConfig, releaseConfig(process.env)]] : [],
  };
};
