# ---- build: compile the TypeScript sources --------------------------------
FROM node:18-alpine AS build

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src

# Emit to dist/ with src/ as the root, so dist/middleware/auth.js still resolves
# ../../.pem to /app/.pem, the same as src/middleware/auth.ts does.
RUN npx tsc --rootDir src --outDir dist

# ---- runtime ----------------------------------------------------------------
FROM node:18-alpine

# dumb-init forwards signals so `docker stop` shuts Node down cleanly.
RUN apk add --no-cache dumb-init

WORKDIR /app

# HTTPS is controlled by SSL=true (+ SSL_KEY_PATH / SSL_CERT_PATH) in the deploy
# .env, not by NODE_ENV.
ENV NODE_ENV=production \
    PORT=3000

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist

# Mount point for the PEM volume from the deploy workflow:
#   -v $PEM_FOLDER_PATH:/app/.pem   (middleware/auth.ts reads public_key.pem)
# /etc/letsencrypt is bind-mounted read-only by the workflow. The container runs
# as root because those certificate keys are readable by root only.
RUN mkdir -p /app/.pem

EXPOSE 3000

# Confirms the port accepts connections; works over both HTTP and HTTPS.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "require('net').connect(process.env.PORT||3000,'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/dumb-init", "--"]
CMD ["node", "dist/index.js"]
