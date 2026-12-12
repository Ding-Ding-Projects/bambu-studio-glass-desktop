# Door monitor: a small web app that watches the doors of a Bambu Lab printer.
# Build from the root of this repository, because the page uses the desktop app's interface kit:
#   docker build -f door-monitor/Dockerfile -t bsg-door-monitor:local .
# or simply: docker compose -f door-monitor/compose.yaml up -d --build
# BASE_IMAGE lets a mirror or a pinned digest stand in for the Node image.
ARG BASE_IMAGE=node:22-alpine
FROM ${BASE_IMAGE}

# The history of everything the monitor sees is kept in a Git repository in the data volume.
# A base image that already carries Git is used as it is.
RUN command -v git >/dev/null 2>&1 || apk add --no-cache git

ENV NODE_ENV=production PORT=8790 DATA_DIR=/data
WORKDIR /app

COPY door-monitor/server/package.json door-monitor/server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY door-monitor/server/src ./src
COPY door-monitor/server/public ./public
# The interface kit and its fonts, from the desktop app.
COPY app/ui/kit.css app/ui/kit.js ./public/kit/
COPY app/ui/lib/match.js ./public/kit/match.js
COPY app/ui/fonts ./public/kit/fonts

ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION

# The settings, the door log, the queue and the history live in /data. Mount a volume there.
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8790

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8790/healthz || exit 1

CMD ["node", "src/server.mjs"]
