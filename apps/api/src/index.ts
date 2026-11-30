import { Hono } from "hono";

type Env = { Bindings: { ASSETS: Fetcher } };
const app = new Hono<Env>();
app.use("*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Access-Control-Allow-Origin", "*");
  c.header("Access-Control-Expose-Headers", "ETag");
});
app.get("/v1/health", c => c.json({
  status: "ok", apiVersion: 1, capabilities: {
    publicQuizDownloads: true, publicPointsPolicy: true,
    walletSettlement: false, privateSync: false
  }
}, 200, {"Cache-Control":"no-store"}));
app.on(["GET", "HEAD"], "/v1/*", async c => {
  const path = new URL(c.req.url).pathname;
  if (!/^\/v1\/(?:manifest(?:\.sig)?\.json|points\/(?:policy|versions\/v[1-9][0-9]*)\.json|quizzes\/[A-Z]{2}\/[a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9-]+\/[a-zA-Z0-9-]+\/v[1-9][0-9]*\.json)$/.test(path))
    return c.json({error:"not_found"}, 404, {"Cache-Control":"no-store"});
  const response = await c.env.ASSETS.fetch(c.req.raw);
  if (!response.ok && response.status !== 304)
    return c.json({error:"not_found"}, 404, {"Cache-Control":"no-store"});
  const headers = new Headers(response.headers);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", /\/v[1-9][0-9]*\.json$/.test(path)
    ? "public, max-age=31536000, immutable" : "public, max-age=60, must-revalidate");
  return new Response(c.req.method === "HEAD" ? null : response.body, {status:response.status,headers});
});
app.notFound(c => c.json({error:"not_found"}, 404, {"Cache-Control":"no-store"}));
app.onError((_error,c) => c.json({error:"internal_error"},500,{"Cache-Control":"no-store"}));
export default app;
