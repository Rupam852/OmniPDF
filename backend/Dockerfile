FROM node:20-bookworm-slim

WORKDIR /app

# Install Python 3, pip, LibreOffice (Writer, Impress, Calc for pixel-perfect Office-to-PDF), and Office-metric fonts
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    libreoffice-writer \
    libreoffice-impress \
    libreoffice-calc \
    libreoffice-common \
    ghostscript \
    fontconfig \
    fonts-liberation2 \
    fonts-crosextra-carlito \
    fonts-crosextra-caladea \
    fonts-dejavu-core \
    fonts-noto-core \
    ca-certificates \
    && fc-cache -f \
    && rm -rf /var/lib/apt/lists/*

# Install Python dependencies globally so cold starts are instant
COPY requirements.txt ./
RUN pip3 install --no-cache-dir --break-system-packages -r requirements.txt

# Install Node.js dependencies
COPY package*.json ./
RUN npm install

# Copy backend source & build TypeScript + scripts
COPY tsconfig.json copy-scripts.js ./
COPY src ./src
RUN npx tsc && node copy-scripts.js

# Ensure temp directory exists
RUN mkdir -p temp

ENV NODE_ENV=production
ENV PORT=5000
ENV PYTHON_PATH=python3

EXPOSE 5000

CMD ["npm", "start"]
