FROM node:22-bookworm-slim AS build
WORKDIR /repo
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv && rm -rf /var/lib/apt/lists/*
COPY scripts/logo-requirements.txt scripts/logo-requirements.txt
RUN python3 -m venv /opt/logos && /opt/logos/bin/pip install --no-cache-dir -r scripts/logo-requirements.txt
COPY apps/app/package.json apps/app/package.json
RUN cd apps/app && npm install --no-audit --no-fund
COPY apps/app apps/app
COPY shared shared
COPY scripts/generate-logos.py scripts/generate-app-icon.py scripts/
COPY apps/ios/Schoolday/Assets.xcassets/AppIcon.appiconset/Contents.json apps/ios/Schoolday/Assets.xcassets/AppIcon.appiconset/Contents.json
RUN /opt/logos/bin/python scripts/generate-logos.py
WORKDIR /repo/apps/app
ARG VITE_SCHOOLDAY_API_URL
ENV VITE_SCHOOLDAY_API_URL=$VITE_SCHOOLDAY_API_URL
ENV VITE_SCHOOLDAY_VERSION=0.1.0-pilot
RUN npm test && npm run build:pilot
FROM nginx:stable-alpine
COPY deploy/nginx-schoolday.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/app/dist/ /usr/share/nginx/html/
EXPOSE 8080
