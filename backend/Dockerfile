FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Only the Express server and the frontend go into the image (not the old PHP folders or .env).
COPY server ./server
COPY index.html ./
COPY css ./css
COPY js ./js
COPY assets ./assets

USER node
EXPOSE 3000
CMD ["node", "server/index.js"]
