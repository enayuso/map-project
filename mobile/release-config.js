const DEVELOPMENT_KEY = 'typesense_dev_local_only';

function releaseConfig(env) {
  const value = env.BELIZEMAP_API_ORIGIN || '';
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Set BELIZEMAP_API_ORIGIN to the public HTTPS origin before bundling a release.');
  }
  if (
    url.protocol !== 'https:' || url.username || url.password ||
    url.pathname !== '/' || url.search || url.hash ||
    /^(localhost|127\.|\[::1\])|\.localhost$/i.test(url.hostname)
  ) {
    throw new Error('BELIZEMAP_API_ORIGIN must be a public HTTPS origin without a path.');
  }
  const searchKey = env.BELIZEMAP_SEARCH_KEY?.trim();
  if (!searchKey || searchKey === DEVELOPMENT_KEY || /\s/.test(searchKey)) {
    throw new Error('Set BELIZEMAP_SEARCH_KEY to a dedicated Typesense search-only key.');
  }
  return { origin: url.origin, searchKey, appleSignIn: env.BELIZEMAP_APPLE_SIGN_IN === '1' };
}

function injectReleaseConfig({ types: t }, config) {
  return {
    name: 'belizemap-release-config',
    visitor: {
      VariableDeclarator(path, state) {
        if (!/[/\\]src[/\\]config\.ts$/.test(state.filename || '') ||
            !t.isIdentifier(path.node.id, { name: 'release' })) return;
        path.get('init').replaceWith(t.valueToNode(config));
      },
    },
  };
}

module.exports = { releaseConfig, injectReleaseConfig };
