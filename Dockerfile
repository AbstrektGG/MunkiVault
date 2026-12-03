# MunkiVault container image. Built by `docker compose up -d --build` (see scripts/update.sh).
FROM node:22-alpine AS base
WORKDIR /app
# Extra root certificates, for networks that inspect HTTPS (corporate proxies). Put .pem or .crt
# files in ./certs before building; with none there, this does nothing.
COPY certs/ /usr/local/share/munkivault-certs/
RUN cat /usr/local/share/munkivault-certs/*.pem /usr/local/share/munkivault-certs/*.crt > /etc/munkivault-extra-ca.pem 2>/dev/null; \
    if [ -s /etc/munkivault-extra-ca.pem ]; then echo "Using extra CA certificates"; else rm -f /etc/munkivault-extra-ca.pem; fi
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS build
# Serve under a sub-path, such as /vault for the demo. Fixed at build time.
ARG MUNKIVAULT_BASE_PATH=""
ENV MUNKIVAULT_BASE_PATH=$MUNKIVAULT_BASE_PATH
COPY package.json package-lock.json ./
RUN if [ -f /etc/munkivault-extra-ca.pem ]; then export NODE_EXTRA_CA_CERTS=/etc/munkivault-extra-ca.pem; fi; npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM base AS runtime
ARG MUNKIVAULT_BASE_PATH=""
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 MUNKIVAULT_BASE_PATH=$MUNKIVAULT_BASE_PATH
COPY --from=build --chown=node:node /app/package.json /app/next.config.mjs /app/drizzle.config.ts ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/drizzle ./drizzle
COPY --from=build --chown=node:node /app/src ./src
COPY --from=build --chown=node:node /app/tsconfig.json ./
RUN mkdir -p /app/data && chown node:node /app/data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000' + (process.env.MUNKIVAULT_BASE_PATH || '') + '/login', { headers: { 'x-munkivault-gate': process.env.MUNKIVAULT_GATE_SECRET || process.env.MUNKIVAULT_DEMO_GATE_SECRET || '' } }).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
# Applies any pending database migrations, then starts the server.
CMD ["sh", "-c", "if [ -f /etc/munkivault-extra-ca.pem ]; then export NODE_EXTRA_CA_CERTS=/etc/munkivault-extra-ca.pem; fi; npm run db:migrate && exec npx next start"]
