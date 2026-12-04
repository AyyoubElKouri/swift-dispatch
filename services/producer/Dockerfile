FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev
COPY src ./src
EXPOSE 8090
CMD ["node", "--experimental-strip-types", "src/index.ts"]
