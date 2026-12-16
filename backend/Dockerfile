# syntax=docker/dockerfile:1

# ---------- Stage 1: build the frontend ----------
FROM node:24-alpine AS frontend
WORKDIR /frontend
ENV NODE_OPTIONS=--max-old-space-size=768
# name, icons and colours: a folder in brands/
ARG BRAND=default
ENV BRAND=$BRAND
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
COPY brands/${BRAND} /brands/${BRAND}
RUN npm run build

# ---------- Stage 2: backend production dependencies ----------
FROM node:24-alpine AS deps
WORKDIR /app
COPY backend/package*.json ./
RUN npm ci --omit=dev

# ---------- Stage 3: runtime image ----------
FROM node:24-alpine
WORKDIR /app
ARG BRAND=default
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY backend/ ./
COPY brands/${BRAND}/brand.json ./brand.json
# built SPA served as static files by Express
COPY --from=frontend /frontend/dist ./public
RUN mkdir -p /app/uploads
EXPOSE 3000
CMD ["node", "src/server.js"]
