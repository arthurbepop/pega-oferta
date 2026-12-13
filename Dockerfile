FROM node:22-alpine AS base
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build && mkdir -p /app/dados && chown -R node:node /app

EXPOSE 3000
ENV NODE_ENV=production
USER node

# Dentro do container escuta em todas as interfaces; o docker-compose publica so em 127.0.0.1.
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0"]
