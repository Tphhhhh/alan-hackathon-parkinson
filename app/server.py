"""Serveur de la démo live : page web (webcam + MediaPipe JS) et API de note (modèle de Rochester).

    .venv/bin/python app/server.py            puis ouvrir http://localhost:8000 dans Chrome ou Edge (Windows)

Le navigateur suit la main en direct et envoie, à la fin du test, les repères de chaque image.
Le serveur refait exactement le calcul de model/ : choix de la main, angle pouce–poignet–index,
mesures de Rochester, note LightGBM. Chaque test est ajouté à data/sessions.jsonl.
"""
import argparse
import csv
import hashlib
import io
import json
import re
import sys
import threading
import urllib.request
import uuid
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Literal, Optional

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "model"))
sys.path.insert(0, str(ROOT / "app"))
import capture  # noqa: E402
import score  # noqa: E402
import explain  # noqa: E402

STATIC = Path(__file__).resolve().parent / "static"
VENDOR = STATIC / "vendor" / "tasks-vision"
SESSIONS = ROOT / "data" / "sessions.jsonl"

# MediaPipe JS, même version que mediapipe Python (1.2.3). Copié en local pour que la démo marche hors ligne.
TASKS_VISION = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3"
VENDOR_FILES = ["vision_bundle.mjs", "wasm/vision_wasm_internal.js", "wasm/vision_wasm_internal.wasm"]

_lock = threading.Lock()
_STARTED = datetime.now()  # pour /api/status (uptime)


def ensure_vendor():
    for name in VENDOR_FILES:
        dest = VENDOR / name
        if not dest.exists():
            dest.parent.mkdir(parents=True, exist_ok=True)
            print(f"Téléchargement de MediaPipe JS : {name}", flush=True)
            urllib.request.urlretrieve(f"{TASKS_VISION}/{name}", dest)


@asynccontextmanager
async def lifespan(app):
    ensure_vendor()
    capture.ensure_hand_model()
    score.load_model()
    score._rochester()  # premier import lent (mediapipe, matplotlib…) : on le fait au démarrage
    print("Prêt : ouvrir http://localhost:8000", flush=True)
    yield


app = FastAPI(title="Démo finger tapping", lifespan=lifespan)

# L'app web (web/, Vite sur http://localhost:5173) appelle cette API et charge MediaPipe JS depuis ce serveur :
# on autorise les autres ports de localhost, et seulement eux.
app.add_middleware(CORSMiddleware, allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?",
                   allow_methods=["GET", "POST", "DELETE"], allow_headers=["*"])


class Hand(BaseModel):
    label: str
    score: float = Field(ge=0.0, le=1.0)  # confiance MediaPipe, toujours entre 0 et 1
    points: list[list[float]] = Field(min_length=21, max_length=21)  # 21 repères [x, y] normalisés

    @field_validator("points")
    @classmethod
    def _points_2d(cls, v):
        # un repère à 3 coordonnées (x, y, z brut) passerait sinon et polluerait le calcul d'angle
        for i, p in enumerate(v):
            if len(p) != 2:
                raise ValueError(f"repère {i} : attendu [x, y] (2 coordonnées), reçu {len(p)} valeur(s)")
        return v


class Frame(BaseModel):
    t: float = Field(ge=0, allow_inf_nan=False)  # horodatage en ms : fini et positif (pas de NaN/inf)
    hands: list[Hand] = Field(max_length=2)  # le détecteur JS est réglé sur numHands: 2, plus est absurde


class Context(BaseModel):
    moment: Optional[str] = None           # off_matin | pic_on | fin_de_dose | pic_on_2 | demande
    last_dose: Optional[str] = None        # « HH:MM »
    minutes_since_dose: Optional[int] = None  # envoyé par l'app web
    meal_last_hour: Optional[bool] = None

    @field_validator("moment")
    @classmethod
    def _moment_connu(cls, v):
        if v is not None and v not in explain.MOMENTS:
            raise ValueError(f"moment inconnu : {v!r} (attendu : {' | '.join(explain.MOMENTS)})")
        return v

    @field_validator("last_dose")
    @classmethod
    def _heure_valide(cls, v):
        if v is None:
            return v
        # regex stricte : int() accepterait « +8:30 » ou «  8:30 », refusés ici
        m = re.fullmatch(r"(\d{1,2}):(\d{2})", v or "")
        if not m or not (0 <= int(m.group(1)) <= 23 and 0 <= int(m.group(2)) <= 59):
            raise ValueError(f"last_dose doit être au format « HH:MM » (ex. « 08:30 »), reçu : {v!r}")
        return v

    @field_validator("minutes_since_dose")
    @classmethod
    def _delai_positif(cls, v):
        if v is not None and v < 0:
            raise ValueError(f"minutes_since_dose doit être positif, reçu : {v}")
        return v


class ScoreRequest(BaseModel):
    session_id: Optional[str] = Field(default=None, max_length=64)  # séance = main droite + main gauche
    hand: Literal["left", "right"]

    @field_validator("session_id")
    @classmethod
    def _session_non_vide(cls, v):
        # une chaîne vide serait enregistrée puis traitée comme absente à la lecture : on la normalise en None
        if v is not None and not v.strip():
            return None
        return v
    mirrored: bool = False
    width: int = Field(gt=0, le=16384)    # aucune webcam ne dépasse 16384 px de large
    height: int = Field(gt=0, le=16384)
    frames: list[Frame] = Field(min_length=30, max_length=20000)  # ~11 min à 30 img/s, très large pour 10 tapotements
    context: Optional[Context] = None


@app.post("/api/score")
def api_score(req: ScoreRequest):
    digest = hashlib.sha256(req.model_dump_json().encode("utf-8")).hexdigest()
    doublon = _deja_enregistre(digest)
    if doublon is not None:
        # double envoi (double-clic, renvoi après un timeout réseau) : on ne compte pas deux fois le même test
        raise HTTPException(409, f"test identique déjà enregistré à {doublon} (même session, main et repères)")
    stamps = [f.t for f in req.frames]
    for i in range(1, len(stamps)):
        if stamps[i] < stamps[i - 1]:
            raise HTTPException(422, f"horodatages non croissants à l'image {i} : {stamps[i - 1]} ms puis "
                                      f"{stamps[i]} ms (l'horloge de la caméra a dû revenir en arrière)")
    frames = [[(h.label, h.score, [tuple(p) for p in h.points]) for h in f.hands] for f in req.frames]
    try:
        data = capture.rochester_input_from_live(frames, [f.t for f in req.frames], req.width, req.height,
                                                 req.hand, req.mirrored)
    except ValueError as exc:
        raise HTTPException(422, str(exc))

    try:
        result = score.score_series(data)
    except Exception as exc:  # calcul inattendu : erreur JSON propre plutôt qu'une exception non gérée
        raise HTTPException(500, f"échec du calcul de la note : {exc}")
    result.pop("features", None)
    result.update(session_id=req.session_id, hand=req.hand, source_fps=data["source_fps"], cropped_s=data["cropped_s"],
                  labels_seen=_labels_seen(frames), context=req.context.model_dump() if req.context else None,
                  timestamp=datetime.now().isoformat(timespec="seconds"),
                  payload_sha=digest,
                  previous=_previous_same_hand(req.session_id, req.hand))  # avant _save : ce test n'y est pas encore
    _save(result)
    _save_raw(req, result["timestamp"])
    print(f"POST /api/score -> {result['timestamp']} main={req.hand} ok={result['ok']} "
          f"note={result.get('score10') if result['ok'] else result.get('error')}", flush=True)
    return result


@app.get("/api/health")
def api_health():
    """Sonde de santé pour le load balancer / les conteneurs : le serveur répond et le modèle est chargé."""
    return {"status": "ok", "model_loaded": score.load_model() is not None}


@app.get("/api/status")
def api_status():
    """Diagnostic détaillé (l'exploitant regarde ici) : uptime, modèle, volume de l'historique, fichiers locaux présents.
    Séparé de /api/health dont la réponse minimale et stable est sondée telle quelle par le load balancer."""
    sessions = 0
    if SESSIONS.exists():
        sessions = sum(1 for line in SESSIONS.read_text(encoding="utf-8").splitlines() if line.strip())
    raw_dir = SESSIONS.parent / "raw"
    raw = len(list(raw_dir.glob("*.json"))) if raw_dir.exists() else 0
    return {
        "status": "ok",
        "uptime_s": int((datetime.now() - _STARTED).total_seconds()),
        "model_loaded": score.load_model() is not None,
        "sessions_enregistrees": sessions,
        "raw_conservees": raw,
        "vendor_ok": all((VENDOR / n).exists() for n in VENDOR_FILES),
        "fichier_sessions": str(SESSIONS),
    }


@app.get("/api/sessions")
def api_sessions(hand: Optional[str] = None, ok: Optional[bool] = None, limit: Optional[int] = None,
                 since: Optional[str] = None, before: Optional[str] = None):
    """Historique complet, filtrable : ?hand=right&ok=true&limit=20 ne renvoie que les 20 derniers tests ok de la droite.
    ?since=AAAA-MM-JJ et ?before=AAAA-MM-JJ bornent par jour d'enregistrement (422 si la date est invalide).

    Pas de Query(default=...) ici : api_session, api_sessions_summary et api_explain appellent cette fonction
    directement, et un objet Query comme valeur par défaut cassait rows[-limit:] (TypeError)."""
    if hand is not None and hand not in ("left", "right"):
        raise HTTPException(422, f"hand inconnu : {hand!r} (attendu : left | right)")
    if limit is not None and limit < 1:
        raise HTTPException(422, f"limit doit valoir au moins 1, reçu : {limit}")
    if since is not None:
        _date_valide(since, "since")
    if before is not None:
        _date_valide(before, "before")
    if not SESSIONS.exists():
        return []
    rows = []
    for n, line in enumerate(SESSIONS.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        try:
            rows.append(json.loads(line))
        except json.JSONDecodeError:
            print(f"ligne {n} corrompue dans {SESSIONS.name}, ignorée", flush=True)  # ex. écriture interrompue
    bundle = score.load_model()  # chargé une seule fois : zone_thresholds et equivalent en ont besoin
    thresholds = score.zone_thresholds(bundle)
    for r in rows:  # tests enregistrés avant l'ajout des zones et de la note sur 10 : on les complète
        if r.get("ok") and r.get("severity") is not None:
            if r.get("zone") is None:
                r["zone"] = score.zone_of(r["severity"], thresholds)
                r["zone_label"] = score.ZONE_LABELS[r["zone"]]
            if r.get("score10") is None:
                r["equivalent"] = round(score.equivalent(r["severity"], bundle), 2)
                r["score10"] = score.score10(r["equivalent"])
    if hand is not None:
        rows = [r for r in rows if r.get("hand") == hand]
    if ok is not None:
        rows = [r for r in rows if bool(r.get("ok")) == ok]
    if since is not None:  # comparaison sur le jour ISO (timestamp en début de ligne, « AAAA-MM-JJTHH:MM:SS »)
        rows = [r for r in rows if str(r.get("timestamp") or "")[:10] >= since]
    if before is not None:
        rows = [r for r in rows if str(r.get("timestamp") or "")[:10] <= before]
    if limit is not None:  # les plus récents sont en fin de fichier
        rows = rows[-limit:]
    return rows


@app.get("/api/sessions/summary")
def api_sessions_summary(limit: Optional[int] = None):
    """Une ligne par séance (les deux mains agrégées, pire zone comprise) : tableau de bord sans tout parser côté page.
    ?limit=N ne renvoie que les N séances les plus récentes (422 si limit < 1).
    Déclaré AVANT /api/sessions/{session_id} : sinon FastAPI lirait « summary » comme un id de séance."""
    if limit is not None and limit < 1:
        raise HTTPException(422, f"limit doit valoir au moins 1, reçu : {limit}")
    seances = {}
    for r in api_sessions():  # même règle que groupSeances() dans la page : un test ok remplace un échec
        key = r.get("session_id") or r["timestamp"]
        g = seances.setdefault(key, {"id": key, "timestamp": r["timestamp"], "context": r.get("context"), "hands": {}})
        if r["hand"] in ("left", "right") and (r.get("ok") or not g["hands"].get(r["hand"], {}).get("ok")):
            g["hands"][r["hand"]] = {k: r.get(k) for k in ("ok", "score10", "zone", "zone_label", "severity")}
    out = []
    for g in seances.values():
        zones = [h["zone"] for h in g["hands"].values() if h.get("ok") and h.get("zone") is not None]
        g["worst_zone"] = max(zones) if zones else None  # zone la plus atteinte de la séance
        out.append(g)
    out = sorted(out, key=lambda g: g["timestamp"])
    if limit is not None:  # les plus récentes sont en fin de liste
        out = out[-limit:]
    return out


@app.get("/api/sessions/export")
def api_sessions_export(hand: Optional[str] = None, ok: Optional[bool] = None):
    """Export CSV de l'historique pour un tableur : une ligne par test, mêmes filtres ?hand/?ok que /api/sessions.
    Déclaré AVANT /api/sessions/{session_id} : sinon FastAPI lirait « export » comme un id de séance."""
    rows = api_sessions(hand=hand, ok=ok)  # lève déjà 422 si hand est inconnu
    cols = ["timestamp", "session_id", "hand", "ok", "error", "score10", "zone_label", "severity",
            "detection_rate", "source_fps", "duration_s"]
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=cols, extrasaction="ignore")
    writer.writeheader()
    for r in rows:  # uniquement des colonnes plates : context/factors restent en JSON dans /api/sessions
        writer.writerow({c: r.get(c) for c in cols})
    return Response(buf.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="sessions.csv"'})


@app.get("/api/sessions/{session_id}")
def api_session(session_id: str):
    """Uniquement les tests d'une séance (main droite + main gauche), pour recharger une séance sans tout relire."""
    all_rows = api_sessions()
    rows = [r for r in all_rows if (r.get("session_id") or r["timestamp"]) == session_id]
    if not rows:
        connus = ", ".join(sorted({(r.get("session_id") or r["timestamp"]) for r in all_rows})) or "aucune séance enregistrée"
        raise HTTPException(404, f"séance inconnue : {session_id} (connues : {connus})")
    return rows


class ExplainRequest(BaseModel):
    session_id: str = Field(max_length=64)

    @field_validator("session_id")
    @classmethod
    def _session_non_vide(cls, v):
        if not v.strip():
            raise ValueError("session_id ne doit pas être vide")
        return v


@app.post("/api/explain")
def api_explain(req: ExplainRequest):
    """Lecture de la séance en langage simple, par Claude via la passerelle (ou texte modèle sans clé)."""
    rows = api_sessions()
    seances = {}
    for r in rows:  # dernier test réussi de chaque main par séance, même règle que groupSeances() dans la page
        g = seances.setdefault(r.get("session_id") or r["timestamp"], {})
        if r.get("ok") or not g.get(r["hand"], {}).get("ok"):
            g[r["hand"]] = r
    if req.session_id not in seances:
        connues = ", ".join(sorted(seances)) or "aucune séance enregistrée"
        raise HTTPException(404, f"séance inconnue : {req.session_id} (connues : {connues})")
    by_time = sorted(seances.items(), key=lambda kv: min(r["timestamp"] for r in kv[1].values()))
    i = [k for k, _ in by_time].index(req.session_id)
    current = sorted(by_time[i][1].values(), key=lambda r: r["timestamp"])
    day = current[0]["timestamp"][:10]
    previous = None
    for _, hands in reversed(by_time[:i]):
        prev = sorted(hands.values(), key=lambda r: r["timestamp"])
        if prev[0]["timestamp"][:10] == day and any(r.get("ok") for r in prev):
            previous = prev
            break
    return explain.explain(current, previous)


@app.get("/api/stats")
def api_stats(hand: Optional[str] = None):
    """Chiffres d'ensemble sur l'historique (tests, séances, moyenne/min/max de la note, répartition par zone).
    ?hand=left|right ne compte que cette main (la validation 422 vient de api_sessions, appelé avec hand)."""
    all_rows = api_sessions(hand=hand)  # lève déjà 422 si hand est inconnu
    ok_rows = [r for r in all_rows if r.get("ok") and r.get("score10") is not None]
    notes = [r["score10"] for r in ok_rows]
    zones = {}
    for r in ok_rows:
        if r.get("zone") is not None:
            zones[r["zone"]] = zones.get(r["zone"], 0) + 1
    return {
        "hand": hand,  # None = toutes les mains confondues
        "tests_total": len(all_rows),
        "tests_ok": len(ok_rows),
        "seances": len({(r.get("session_id") or r["timestamp"]) for r in all_rows}),
        "score10_moyenne": round(sum(notes) / len(notes), 2) if notes else None,
        "score10_min": min(notes) if notes else None,
        "score10_max": max(notes) if notes else None,
        "zones": {score.ZONE_LABELS[z]: n for z, n in sorted(zones.items())},  # libellés plutôt que des indices
    }


@app.get("/api/trend")
def api_trend(days: int = 30):
    """Évolution de la note sur 10 par jour (moyenne des tests ok du jour, mains confondues, pire zone) :
    ?days=N ne renvoie que les N derniers jours avec des données (défaut 30, 422 si < 1)."""
    if days < 1:
        raise HTTPException(422, f"days doit valoir au moins 1, reçu : {days}")
    par_jour = {}
    for r in api_sessions(ok=True):
        if r.get("score10") is None:
            continue
        jour = str(r.get("timestamp") or "")[:10]  # « AAAA-MM-JJ » en tête du timestamp ISO
        if not jour:
            continue
        g = par_jour.setdefault(jour, {"total": 0.0, "tests": 0, "zones": []})
        g["total"] += r["score10"]
        g["tests"] += 1
        if r.get("zone") is not None:
            g["zones"].append(r["zone"])
    out = [{"date": jour, "tests": g["tests"], "score10_moyenne": round(g["total"] / g["tests"], 2),
            "pire_zone": max(g["zones"]) if g["zones"] else None}
           for jour, g in sorted(par_jour.items())]
    return out[-days:]


@app.get("/api/config")
def api_config():
    """Contraintes publiques de l'API de test : la page valide avant d'envoyer sans recopier les limites en dur.
    Les bornes viennent du schéma JSON des modèles de requête (source unique avec la validation)."""
    props = ScoreRequest.model_json_schema()["properties"]
    return {
        "moments": dict(explain.MOMENTS),  # clés -> libellé, depuis la source unique d'explain
        "hands": props["hand"].get("enum"),  # Literal["left","right"] -> ["left", "right"]
        "session_id_max": props["session_id"].get("maxLength"),
        "contexte_champs": sorted(Context.model_json_schema()["properties"]),
        "last_dose_format": "HH:MM",
        "frames_min": props["frames"].get("minItems"),
        "frames_max": props["frames"].get("maxItems"),
        "largeur_max_px": props["width"].get("maximum"),
        "hauteur_max_px": props["height"].get("maximum"),
        "mains_max_par_image": Frame.model_json_schema()["properties"]["hands"].get("maxItems"),
    }


@app.get("/api/zones")
def api_zones():
    """Seuils et libellés des zones de lecture, pour la jauge et la courbe du jour."""
    return {"thresholds": score.zone_thresholds(score.load_model()), "labels": score.ZONE_LABELS,
            "texts": score.ZONE_TEXT}


@app.delete("/api/sessions")
def api_clear_sessions():
    with _lock:
        if SESSIONS.exists():
            SESSIONS.unlink()
    return {"ok": True}


@app.delete("/api/sessions/{session_id}")
def api_delete_session(session_id: str):
    """Supprime une seule séance (ses tests des deux mains) en réécrivant l'historique sous le verrou ; 404 si inconnue."""
    with _lock:
        if not SESSIONS.exists():
            raise HTTPException(404, f"séance inconnue : {session_id} (aucune séance enregistrée)")
        kept, removed = [], 0
        for line in SESSIONS.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            try:
                r = json.loads(line)
            except json.JSONDecodeError:
                kept.append(line)  # ligne corrompue : on la conserve telle quelle, elle ne correspond à rien
                continue
            if (r.get("session_id") or r.get("timestamp")) == session_id:
                removed += 1
            else:
                kept.append(line)
        if removed == 0:
            connus = set()
            for l in kept:
                try:
                    r = json.loads(l)
                    connus.add(r.get("session_id") or r.get("timestamp") or "?")
                except (json.JSONDecodeError, AttributeError):
                    pass
            raise HTTPException(404, f"séance inconnue : {session_id} (connues : {', '.join(sorted(connus)) or 'aucune séance enregistrée'})")
        if kept:
            SESSIONS.write_text("\n".join(kept) + "\n", encoding="utf-8")
        else:
            SESSIONS.unlink()
    return {"ok": True, "tests_supprimes": removed}


@app.get("/models/hand_landmarker.task")
def hand_model():
    return FileResponse(capture.ensure_hand_model(), media_type="application/octet-stream")


@app.get("/")
def index():
    return FileResponse(STATIC / "index.html")


app.mount("/static", StaticFiles(directory=STATIC), name="static")


def _deja_enregistre(digest):
    """Horodatage du premier test déjà enregistré avec ce hash de payload, None sinon.
    Un renvoi identique (même session_id, main, repères et horodatages) est un doublon, pas un nouveau test."""
    if SESSIONS.exists():
        for line in SESSIONS.read_text(encoding="utf-8").splitlines():
            try:
                r = json.loads(line)
            except json.JSONDecodeError:
                continue
            if r.get("payload_sha") == digest:
                return r.get("timestamp")
    return None


def _date_valide(v, nom):
    """Valide un filtre ?since/?before : vraie date « AAAA-MM-JJ » (strptime refuse « 2025-13-40 » et le format libre)."""
    try:
        datetime.strptime(v, "%Y-%m-%d")
    except (ValueError, TypeError):
        raise HTTPException(422, f"{nom} doit être une date « AAAA-MM-JJ », reçu : {v!r}")
    return v


def _previous_same_hand(exclude_session, hand):
    """Dernière note ok de la même main lors d'une séance antérieure (comme previousScore() dans la page) :
    permet à la réponse de dire si le test progresse ou recule. None si aucun historique."""
    best = None
    if SESSIONS.exists():
        for line in SESSIONS.read_text(encoding="utf-8").splitlines():
            try:
                r = json.loads(line)
            except json.JSONDecodeError:
                continue
            if (r.get("session_id") or r.get("timestamp")) == exclude_session:
                continue
            if r.get("hand") == hand and r.get("ok") and r.get("score10") is not None:
                if best is None or r["timestamp"] > best["timestamp"]:
                    best = r
    if best is None:
        return None
    return {"score10": best["score10"], "zone_label": best.get("zone_label"), "timestamp": best["timestamp"]}


def _labels_seen(frames):
    counts = {"Left": 0, "Right": 0}
    for hands in frames:
        for lab in {lab for (lab, s, _) in hands if s > capture.HANDEDNESS_MIN_SCORE}:
            counts[lab] = counts.get(lab, 0) + 1
    return counts


def _save_raw(req, stamp):
    """Garde les repères bruts de chaque test (data/raw/, non versionné) pour pouvoir les renoter si le calcul
    change. Ce sont des données de santé : rester en local."""
    raw_dir = SESSIONS.parent / "raw"
    raw_dir.mkdir(parents=True, exist_ok=True)
    # suffixe unique : deux tests de la même main dans la même seconde ne doivent pas s'écraser
    name = f"{stamp.replace(':', '-')}_{req.hand}_{uuid.uuid4().hex[:8]}.json"
    with _lock:
        (raw_dir / name).write_text(req.model_dump_json(), encoding="utf-8")


def _save(result):
    SESSIONS.parent.mkdir(exist_ok=True)
    keep = {k: result.get(k) for k in ("timestamp", "session_id", "hand", "context", "ok", "error", "payload_sha", "severity",
                                       "severity_class",
                                       "severity_label", "score10", "equivalent", "zone", "zone_label",
                                       "zone_text", "factors", "readable", "taps", "warnings",
                                       "detection_rate",
                                       "source_fps", "duration_s")}
    with _lock, SESSIONS.open("a", encoding="utf-8") as f:
        f.write(json.dumps(keep, ensure_ascii=False, default=float) + "\n")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="0.0.0.0", help="0.0.0.0 pour que le navigateur Windows joigne WSL")
    ap.add_argument("--port", type=int, default=8000)
    args = ap.parse_args()
    uvicorn.run(app, host=args.host, port=args.port, log_level="warning")

@app.get("/api/ask")
def api_ask(q: str = "Say hi in one short creative sentence."):
    import os
    base = os.environ.get("HACKATHON_AI_BASE_URL", "").rstrip("/")
    key = os.environ.get("HACKATHON_AI_KEY", "")
    if not base or not key:
        raise HTTPException(status_code=500, detail="HACKATHON_AI_BASE_URL/HACKATHON_AI_KEY not set")
    body = json.dumps({
        "model": "claude-sonnet",
        "max_tokens": 200,
        "temperature": 0.9,
        "messages": [{"role": "user", "content": q}],
    }).encode()
    req = urllib.request.Request(
        base + "/v1/messages", data=body, method="POST",
        headers={"Content-Type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01"},
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read())
    return {"answer": data["content"][0]["text"]}
