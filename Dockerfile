FROM node:22-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG OPERATOR SUPPORT_EMAIL
RUN node guide/build.mjs && OPERATOR="$OPERATOR" SUPPORT_EMAIL="$SUPPORT_EMAIL" node web/build.mjs --release && npm prune --omit=dev

FROM node:22-slim
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/server ./server
COPY --from=build /app/guide/search.js /app/guide/gta6.vectors.json ./guide/
COPY --from=build /app/data ./data
COPY --from=build /app/web/dist ./web/dist
USER node
EXPOSE 8080
CMD ["node", "server/main.js"]
