FROM node:18-alpine

WORKDIR /app

RUN apk update && apk upgrade && \
    apk add --no-cache \
    dumb-init \
    curl \
    libc6-compat \
    python3 \
    make \
    g++ \
    gcc \
    libc-dev \
    pkgconfig \
    pixman-dev \
    cairo-dev \
    pango-dev \
    jpeg-dev \
    giflib-dev \
    librsvg-dev \
    && rm -rf /var/cache/apk/*

# Copy package files first
COPY package*.json ./

# Install dependencies
RUN npm ci && npm cache clean --force

# Copy application code
COPY . .

# Expose the port your app runs on
EXPOSE 3004

# Try HTTPS first, then fall back to HTTP, so the check works whatever
# NODE_ENV is set to (prod / production / dev). -k allows local probing
# when the mounted certificate is issued for the public hostname.
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD curl -kfsS https://127.0.0.1:3004/health || curl -fsS http://127.0.0.1:3004/health || exit 1

# Start the application (dumb-init forwards signals so `docker stop` is clean)
CMD ["/usr/bin/dumb-init", "npm", "start"]
