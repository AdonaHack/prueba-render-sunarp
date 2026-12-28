FROM node:24-bookworm-slim
WORKDIR /app
COPY server.js registros.sqlite ./
COPY public ./public
USER node
ENV NODE_ENV=production
ENV PORT=10000
EXPOSE 10000
CMD ["node", "server.js"]
