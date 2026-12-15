FROM node:20-bookworm-slim

# Instala dependências do Chromium necessárias para o Puppeteer
RUN apt-get update \
    && apt-get install -y wget gnupg ca-certificates procps libxss1 \
       fonts-liberation libasound2 libatk-bridge2.0-0 libatk1.0-0 libc6 \
       libcairo2 libcups2 libdbus-1-3 libexpat1 libfontconfig1 libgbm1 \
       libglib2.0-0 libgtk-3-0 libnspr4 libnss3 libpango-1.0-0 \
       libpangocairo-1.0-0 libstdc++6 libx11-6 libx11-xcb1 libxcb1 \
       libxcomposite1 libxcursor1 libxdamage1 libxext6 libxfixes3 libxi6 \
       libxrandr2 libxrender1 libxss1 libxtst6 lsb-release xdg-utils \
    && rm -rf /var/lib/apt/lists/*

# D117 (navegador remoto): o ffmpeg grava em WebM os quadros da sessão remota (gravação em alta integridade)
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# npm ci instala exatamente as versões do package-lock.json (versionado desde o C-06).
# O download do Chrome no postinstall do Puppeteer fica desligado aqui e é feito na
# camada seguinte: assim o npm ci fica em cache e só o download é refeito se falhar.
COPY package*.json ./
RUN PUPPETEER_SKIP_DOWNLOAD=true npm ci

# Chrome na versão fixada pelo Puppeteer (em /root/.cache/puppeteer). O download às vezes
# trava ou cai (ECONNRESET) em algumas redes, por isso há até 3 tentativas.
RUN for tentativa in 1 2 3; do \
      npx puppeteer browsers install chrome && exit 0; \
      echo "Falha no download do Chrome (tentativa $tentativa de 3)"; sleep 10; \
    done; exit 1

COPY tsconfig.json ./
COPY src/ ./src/
# Migrações do banco (C-05): aplicadas na subida do container, antes do servidor
COPY migrations/ ./migrations/

RUN npm run build

# Definido depois do build: a instalação das dependências acima precisa das devDependencies (typescript).
# Fora de development o backend exige JWT_SECRET (C-04).
ENV NODE_ENV=production

EXPOSE 8000

# Aplica as migrações pendentes e só então inicia o servidor. Num banco novo, o init.sql do
# compose cria o esquema inicial e as migrações completam o resto (title, started_at,
# finished_at...). Se a migração falhar, o container não sobe, em vez de rodar com o
# esquema desatualizado. O exec faz o Node virar o processo principal e receber os sinais.
CMD ["sh", "-c", "node dist/database/migrate.js && exec node dist/server.js"]

