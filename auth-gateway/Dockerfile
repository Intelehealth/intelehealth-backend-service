FROM node:18-alpine

# No dependency compiles native code, so no build toolchain is needed.
# dumb-init forwards signals so `docker stop` shuts Node down cleanly.
RUN apk add --no-cache dumb-init

WORKDIR /app

# bin/www serves HTTPS (SSL_KEY_PATH / SSL_CERT_PATH) when NODE_ENV=production.
ENV NODE_ENV=production \
    PORT=3030

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY . .

# Mount point for the PEM volume from the deploy workflow:
#   -v $PEM_FOLDER_PATH:/app/.pem   (handlers/checkAuth.js reads private_key.pem)
# /etc/letsencrypt is bind-mounted read-only by the workflow. The container runs
# as root because those certificate keys are readable by root only.
RUN mkdir -p /app/.pem

EXPOSE 3030

# There is no /health route, and the server speaks HTTPS in production, so the
# check only confirms that the port accepts connections.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "require('net').connect(process.env.PORT||3030,'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/dumb-init", "--"]
CMD ["node", "./bin/www"]
