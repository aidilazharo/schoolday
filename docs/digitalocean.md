# DigitalOcean web pilot

Source directories: `apps/web` is the public static website (schoolday.my); `apps/app` is the React application (app.schoolday.my). The existing React Docker build uses repository root context because it shares logo/schema generators and resources. Update any existing App Platform public website component source directory from `apps/site` to `apps/web` before its next deployment.
Recommended target: App Platform in Singapore (sgp), a Docker web service with a single basic-xs instance. This reproducibly generates the transparent logos, builds React/Vite at /, runs the existing Node tests plus scope tests, and serves static assets via Nginx. No account API or personal data storage is deployed. GitHub Pages remains the development build at /schoolday/.

1. Connect GitHub and authorize aidilazharo/schoolday in DigitalOcean.
2. Use the app spec .do/app.yaml (or configure a Docker web service from main, repository root, Dockerfile, port 8080, health path /health).
3. Enable deploy-on-push, deploy, and open the generated HTTPS domain. Use a separate pilot hostname; never use real student data.
4. Test sign-in using fictional profiles, local chat and quiz, reload/offline behavior, asset URLs, and absence of deferred modules.
5. Only after production release gates pass, add a separate authenticated API, Managed PostgreSQL and private Spaces for attachments. The current content API targets Cloudflare Workers; keep it there until a supported migration is implemented. No unauthenticated signalling service is deployed.

Local Docker verification: docker build -t schoolday-pilot . ; docker run --rm -p 8080:8080 schoolday-pilot ; curl -f http://localhost:8080/health
App Platform static-site hosting may be cheaper if the generated dist artifact is deployed separately; this Docker configuration is a paid web service because it includes the Python logo build and reproducible Node test step. Review pricing before creating resources.

## Standalone static-site deployment
For app.schoolday.my use App Platform static site, source directory `apps/app`, Node.js buildpack, build command `npm run build:pilot`, output directory `dist`, no run command. Set build-time `VITE_SCHOOLDAY_API_URL=https://api.schoolday.my`. Node prebuild generates the transparent embedded logos from the committed app-local source snapshot; no Python or parent directory is required. When changing the canonical shared logo source, update the app-local copy in the same commit. Full repository regression tests still use shared fixtures; the independent static build is verified by the Release scheduler checks workflow.
