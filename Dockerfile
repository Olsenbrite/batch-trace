# Stage 1 has the build tools and makes the front end.
FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# Stage 2 is what runs. The server uses only what is built into Node, so there is no node_modules.
FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY server ./server
COPY --from=build /app/dist ./dist
RUN mkdir data && chown node:node data
USER node
ENV HOST=0.0.0.0 PORT=3000 DB_FILE=data/trace.db
EXPOSE 3000
CMD ["node", "server/index.js"]
