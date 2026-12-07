// DigitalOcean Node runtime. The account/relay migration is intentionally not enabled.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { build } from '../scripts/build-content.mjs';
const { Pool } = pg;
const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const contentPath = /^\/v1\/(?:manifest(?:\.sig)?\.json|points\/(?:policy|versions\/v[1-9][0-9]*)\.json|quizzes\/[A-Z]{2}\/[a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9-]+\/[a-zA-Z0-9-]+\/v[1-9][0-9]*\.json)$/;

export function databaseConfig(env) {
  if (!env.DATABASE_URL) return null;
  const url = new URL(env.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.username || !url.password || url.pathname.length < 2) {
    throw new Error('Invalid PostgreSQL configuration');
  }
  // pg connection-string TLS options can overwrite explicit TLS options.
  // Extract only approved connection parameters and enforce verification.
  const mode = url.searchParams.get('sslmode');
  if (mode && !['require', 'verify-ca', 'verify-full'].includes(mode)) {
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
    ssl: { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
    max: 3, connectionTimeoutMillis: 3000, idleTimeoutMillis: 10000, query_timeout: 3000
  };
}

export function createApi({ pool = null, signedContent = false, contentRoot = publicDir } = {}) {
  return createServer(async (req, res) => {
    const json = (status, value) => {
      res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(value));
    };
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      if (!['GET','HEAD'].includes(req.method)) return json(405, {error:'method_not_allowed'});
      if (path === '/health' || path === '/v1/health' || path === '/') {
        return json(200, {status:'ok', apiVersion:1, mode:'infrastructure', capabilities:{publicQuizDownloads:signedContent,publicPointsPolicy:signedContent,walletSettlement:false,privateSync:false,accountAuthentication:false}});
      }
      if (path === '/health/ready') {
        if (!pool) return json(503, {status:'not_ready',database:'not_configured'});
        try {
          await pool.query('SELECT 1');
          return json(200, {status:'ready',database:'connected',mode:'infrastructure'});
        } catch {
          return json(503, {status:'not_ready',database:'unavailable'});
        }
      }
      if (contentPath.test(path)) {
        // Never publish development/unsigned point or quiz packages.
        if (!signedContent) return json(503, {error:'signed_content_not_configured'});
        let bytes;
        try { bytes = await readFile(join(contentRoot, path.slice(1))); }
        catch (error) { if (error.code === 'ENOENT') return json(404, {error:'not_found'}); throw error; }
        const immutable = /\/v[1-9][0-9]*\.json$/.test(path);
        res.writeHead(200, {'Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff','Access-Control-Allow-Origin':'*','Cache-Control':immutable?'public, max-age=31536000, immutable':'public, max-age=60, must-revalidate','Content-Length':bytes.length});
        return res.end(req.method === 'HEAD' ? undefined : bytes);
      }
      return json(404, {error:'not_found'});
    } catch {
      if (!res.headersSent) return json(500, {error:'internal_error'});
      res.destroy();
    }
  });
}

async function main() {
  if (process.env.SCHOOLDAY_PILOT_ENABLED === 'true') throw new Error('Account pilot is not enabled in this runtime');
  const config = databaseConfig(process.env);
  const pool = config ? new Pool(config) : null;
  pool?.on('error', () => console.error('PostgreSQL idle connection error'));
  const signedContent = Boolean(process.env.CONTENT_SIGNING_KEY_PEM);
  if (signedContent) await build({privateKey:process.env.CONTENT_SIGNING_KEY_PEM,production:true});
  const server = createApi({pool,signedContent});
  const port = Number(process.env.PORT || 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid HTTP port');
  server.listen(port, process.env.HOST || '0.0.0.0', () => console.log('Schoolday API infrastructure listening on port '+port));
  for (const signal of ['SIGTERM','SIGINT']) process.once(signal, () => {
    const timeout = setTimeout(() => process.exit(1), 10000); timeout.unref();
    server.close(async () => { await pool?.end(); process.exit(0); });
    server.closeIdleConnections();
  });
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch(() => {
  console.error('Schoolday API startup failed: check runtime configuration'); process.exit(1);
});
