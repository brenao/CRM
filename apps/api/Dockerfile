FROM node:22-alpine AS obra
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci -w apps/api
COPY apps/api apps/api
RUN npm run build -w apps/api && rm -rf node_modules && npm ci --omit=dev -w apps/api && rm -rf node_modules/next node_modules/@next node_modules/@img node_modules/sharp node_modules/react-dom

FROM node:22-alpine
WORKDIR /app/apps/api
ENV NODE_ENV=production
COPY --from=obra /app/node_modules /app/node_modules
COPY --from=obra /app/package.json /app/
COPY --from=obra /app/apps/api/package.json ./
COPY --from=obra /app/apps/api/dist ./dist
COPY --from=obra /app/apps/api/migracoes ./migracoes
USER node
EXPOSE 4000
CMD ["node", "dist/main.js"]
