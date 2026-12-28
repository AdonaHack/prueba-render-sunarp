FROM node:22-bookworm-slim
WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY package*.json ./
RUN npm ci --omit=dev && npx playwright install --with-deps chromium && apt-get update && apt-get install -y --no-install-recommends xvfb xauth && rm -rf /var/lib/apt/lists/*
COPY server.js storage.js cache.json ./
COPY public ./public
RUN chown -R node:node /app /ms-playwright
USER node
ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000
CMD ["xvfb-run", "-a", "node", "server.js"]
