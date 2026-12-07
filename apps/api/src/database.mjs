export function databaseConfig(env, { allowLocalTest = false } = {}) {
  if (!env.DATABASE_URL) return null;
  const url = new URL(env.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.username || !url.password || url.pathname.length < 2) {
    throw new Error('Invalid PostgreSQL configuration');
  }
  // pg connection-string TLS options can overwrite explicit TLS options.
  // Extract only approved connection parameters and enforce verification.
  const mode = url.searchParams.get('sslmode');
  const local = allowLocalTest && env.SCHOOLDAY_DB_LOCAL_TEST === 'yes' && ['localhost','127.0.0.1'].includes(url.hostname) && mode === 'disable';
  if (!local && mode && !['require', 'verify-ca', 'verify-full'].includes(mode)) {
    throw new Error('PostgreSQL TLS is required');
  }
  for (const name of url.searchParams.keys()) {
    if (name !== 'sslmode') throw new Error('Unsupported database URL option');
  }
  const ca = env.DATABASE_CA_CERT?.replace(/\\n/g, '\n');
  return {
    host: url.hostname, port: Number(url.port || 5432),
    user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)),
    ssl: local ? false : { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
    max: 3, connectionTimeoutMillis: 3000, idleTimeoutMillis: 10000, query_timeout: 3000
  };
}
