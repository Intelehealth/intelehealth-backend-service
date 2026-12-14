FROM node:18-alpine

# No dependency compiles native code, so no build toolchain is needed.
# dumb-init forwards signals so `docker stop` shuts Node down cleanly.
RUN apk add --no-cache dumb-init

WORKDIR /app

# NODE_ENV is deliberately not set here: bin/www switches to HTTPS
# (SSL_PRIVATE_KEY / SSL_CERT) only when the deploy .env sets NODE_ENV=production.
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Email templates are read from ./common/... relative to the working directory,
# so the app must keep running from /app.
COPY . .

# Mount point for the PEM volume from the deploy workflow:
#   -v $PEM_FOLDER_PATH:/app/.pem   (middleware/auth.js reads public_key.pem)
# /etc/letsencrypt is bind-mounted read-only by the workflow. The container runs
# as root because those certificate keys are readable by root only.
RUN mkdir -p /app/.pem

EXPOSE 3004

# Run migrations inside the container with:
#   docker exec portal npm run migrate
ENTRYPOINT ["/usr/bin/dumb-init", "--"]
CMD ["node", "./bin/www"]
