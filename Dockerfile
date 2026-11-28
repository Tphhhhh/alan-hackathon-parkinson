# Démo live (app/server.py) : page webcam + API de note, port 8000.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1

# Les tests sont horodatés à l'heure du patient : l'heure de la dernière prise est saisie en heure de Paris,
# et « minutes depuis la prise » n'a de sens que si le serveur compte dans le même fuseau.
ENV TZ=Europe/Paris

# OpenCV (tiré par mediapipe), MediaPipe Tasks et LightGBM (OpenMP) ont besoin de ces bibliothèques système
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgles2 libegl1 libgomp1 tzdata \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Dépendances d'exécution seulement : pas les outils de test ni de réentraînement
COPY requirements.txt .
RUN grep -v -E '^(shap-hypetune|setuptools|pytest|httpx)' requirements.txt > requirements-run.txt \
 && pip install -r requirements-run.txt \
 && rm requirements-run.txt

COPY . .

# MediaPipe JS (15 Mo) et le modèle de main (8 Mo) sont téléchargés à la construction, pas au démarrage,
# puis on vérifie que la chaîne de note marche avant de livrer l'image.
RUN python -c "import sys; sys.path[:0] = ['app', 'model']; import server, capture; server.ensure_vendor(); capture.ensure_hand_model()" \
 && python model/score.py --selftest

RUN useradd --create-home --uid 1000 app && mkdir -p /app/data && chown -R app:app /app/data
USER app

EXPOSE 8000

# Sonde du conteneur : /api/health répond 200 seulement si le serveur tourne et que le modèle est chargé
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import sys, urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4).status == 200 else 1)"

CMD ["python", "app/server.py", "--host", "0.0.0.0", "--port", "8000"]
