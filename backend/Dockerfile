FROM node:20-bookworm-slim

WORKDIR /app

# Install Python 3, pip, LibreOffice (for Word-to-PDF A4 layout), and core fonts
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    libreoffice-writer \
    libreoffice-common \
    fonts-liberation \
    fonts-dejavu-core \
    ca-certificates \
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
