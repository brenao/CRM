FROM node:22-alpine AS obra
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# O endereço da API é gravado na construção para o repasse de /api.
ENV API_URL=http://api:4000
COPY package.json package-lock.json .npmrc ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci -w apps/web
COPY apps/web apps/web
RUN npm run build -w apps/web

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=obra --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=obra --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=obra --chown=node:node /app/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
