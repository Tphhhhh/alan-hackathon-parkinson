# Rainette (app web : espace patient + espace soignant), servie en statique par nginx sur le port 8080.
FROM node:22-alpine AS build
WORKDIR /web
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# URL publique de l'API (app/server.py) : Vite l'inscrit dans le JS au moment de la construction.
# Qovery passe les variables du service en arguments de construction.
ARG VITE_API_URL
RUN test -n "$VITE_API_URL" || (echo "VITE_API_URL manquante : l'app ne saurait pas joindre l'API" && exit 1)
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /web/dist /usr/share/nginx/html
EXPOSE 8080
