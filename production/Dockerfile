FROM node:20.18.1-alpine AS deps
WORKDIR /app
COPY production/package.json ./
RUN npm install --omit=dev

FROM node:20.18.1-alpine
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -S lucian && adduser -S lucian -G lucian
COPY --from=deps /app/node_modules ./node_modules
COPY --chown=lucian:lucian production/ ./
USER lucian
EXPOSE 3100 3200
CMD ["node", "internal-api.mjs"]
