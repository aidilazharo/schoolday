# Optional API container; build from repository root:
# docker build -f apps/api/Dockerfile -t schoolday-api .
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY apps/api/package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY apps/api/src ./src
COPY apps/api/scripts ./scripts
COPY apps/api/content ./content
COPY apps/api/migrations ./migrations
RUN npm run build:app-platform
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
USER node
EXPOSE 8080
CMD ["node","src/server.mjs"]
