FROM node:20-alpine
WORKDIR /app
COPY package.json manifest.json index.js ./
ENTRYPOINT ["node", "index.js"]
