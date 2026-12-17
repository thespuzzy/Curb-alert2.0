const { getDefaultConfig } = require('expo/metro-config');
const config = getDefaultConfig(__dirname);
// The sibling browser app uses a different React version. Resolve native imports
// from this artifact first rather than mixing a hoisted browser React into RN.
// Keep hierarchical lookup for pnpm's transitive packages.
const upstreamResolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, name, platform) => {
  const local = /^(react|react-dom|react-native)(\/|$)/.test(name);
  const target = local ? require.resolve(name, { paths: [__dirname] }) : name;
  return upstreamResolve
    ? upstreamResolve(context, target, platform)
    : context.resolveRequest(context, target, platform);
};
// Diagnose physical-device downloads without logging cookies, credentials,
// client addresses, or arbitrary request paths/query strings.
const upstreamMiddleware = config.server.enhanceMiddleware;
config.server.enhanceMiddleware = (middleware, server) => {
  const next = upstreamMiddleware ? upstreamMiddleware(middleware, server) : middleware;
  return (req, res, done) => {
    const path = (req.url || '').split('?')[0];
    const kind = path === '/' ? 'manifest'
      : path.endsWith('/entry.bundle') ? 'bundle' : undefined;
    if (kind) {
      const header = req.headers['expo-platform'];
      const platform = header === 'android' || header === 'ios' ? header : 'unspecified';
      const start = Date.now();
      console.info(`[expo-download] start ${kind} platform=${platform}`);
      let finished = false;
      res.once('finish', () => {
        finished = true;
        console.info(`[expo-download] finish ${kind} status=${res.statusCode} ms=${Date.now() - start}`);
      });
      res.once('close', () => {
        if (!finished) console.warn(`[expo-download] interrupted ${kind} ms=${Date.now() - start}`);
      });
    }
    return next(req, res, done);
  };
};
module.exports = config;
