# Kinora as one container: the Express server serving the built web app.
#
#   docker build -t kinora .
#   docker run -p 5000:5000 -e SESSION_SECRET=... -e DATABASE_URL=postgres://... kinora
#
# Schema (first run and after schema changes), using the build stage, which has the dev tools:
#   docker build --target build -t kinora-build .
#   docker run --rm -e DATABASE_URL=postgres://... kinora-build npx drizzle-kit push
#
# Without DATABASE_URL the app keeps accounts in /app/data (mount a volume there).
# Behind an HTTPS proxy the session cookie is Secure automatically; see docs/DEPLOY.md.

# ---- build: all dependencies, then the client bundle and the server bundle
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# ---- runtime: production dependencies and the build output only
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=5000
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/dist ./dist
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]
