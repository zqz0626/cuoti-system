FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends chromium fonts-noto-cjk ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server.js ./
COPY lib ./lib
COPY public ./public

ENV NODE_ENV=production \
    CUOTI_WEB_HOST=0.0.0.0 \
    CUOTI_WEB_PORT=8787 \
    CUOTI_HOME=/data/.cuoti-system \
    CUOTI_CHROME=/usr/bin/chromium \
    CUOTI_NO_SANDBOX=1 \
    CUOTI_SECURE_COOKIE=1

RUN mkdir -p /data && chown -R node:node /app /data
USER node
EXPOSE 8787
CMD ["node", "server.js"]
