FROM node:22-bookworm-slim
WORKDIR /srv
COPY apps/messaging/server.mjs apps/messaging/wallet.mjs apps/messaging/points-catalog.json apps/messaging/migrate.mjs ./
COPY apps/messaging/migrations ./migrations
RUN mkdir -p /data && chown node:node /data
USER node
ENV HOST=0.0.0.0 PORT=8790 SCHOOLDAY_DB=/data/accounts.sqlite
VOLUME /data
EXPOSE 8790
CMD ["node","server.mjs"]
