"""Suivi de la main avec MediaPipe Tasks, au format attendu par le code de Rochester.

Reproduit la partie « capture » de extract_features() et HandTrackerCustomized dans
rochester/feature_extraction.py, qui utilisaient l'ancienne API mp.solutions (absente de MediaPipe 1.x) :

  - une image sans la main demandée (ou avec une confiance de latéralité <= 0,9) vaut -1 ;
  - si deux mains portent l'étiquette demandée, on garde la plus grande (distance poignet–bout du pouce) ;
  - l'angle pouce–poignet–index est calculé en pixels entiers, comme chez eux ;
  - le poignet est normalisé par la distance poignet–base du pouce (THUMB_CMC).

Latéralité : l'ancienne API supposait une image en miroir (selfie) ; Rochester filmait sans miroir et inversait
donc les étiquettes (t_label) pour viser la vraie main du sujet. MediaPipe Tasks 1.x a changé de convention :
« Left and Right handedness correspond to the subject's hands, not the viewer. Passing a horizontally mirrored
image will invert these outputs » (doc de HandLandmarkerResult, Python et JS). Pour garder l'intention de Rochester
(la vraie main du sujet), on n'inverse donc plus pour une vidéo sans miroir. Passer mirrored=True sinon.
À confirmer sur une vraie main : la page live affiche la main reconnue.

Écarts assumés avec l'amont :
  - un vecteur de longueur nulle (deux points dans le même pixel) donne -1 au lieu d'une ZeroDivisionError ;
  - la durée vient de ffprobe comme chez eux, mais on se rabat sur l'horodatage des images quand le conteneur
    n'en donne pas (fréquent pour les .webm enregistrés par un navigateur).
"""
import ctypes
import ctypes.util
import math
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
HAND_MODEL = HERE / "artifacts" / "hand_landmarker.task"
HAND_MODEL_URL = ("https://storage.googleapis.com/mediapipe-models/hand_landmarker/"
                  "hand_landmarker/float16/latest/hand_landmarker.task")
VENDORED_GLES = HERE / "vendor" / "libGLESv2.so.2"

NOT_FOUND = -1
HANDEDNESS_MIN_SCORE = 0.9                     # seuil de Rochester
WRIST, THUMB_CMC, THUMB_TIP, INDEX_TIP = 0, 1, 4, 8


def _import_mediapipe():
    """Sous Linux sans libGLESv2 (WSL sans sudo), précharge la copie fournie avant d'importer MediaPipe."""
    if sys.platform.startswith("linux") and not ctypes.util.find_library("GLESv2") and VENDORED_GLES.exists():
        ctypes.CDLL(str(VENDORED_GLES), mode=ctypes.RTLD_GLOBAL)
    os.environ.setdefault("GLOG_minloglevel", "2")       # coupe les journaux INFO de MediaPipe
    os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2")
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions, vision
    return mp, BaseOptions, vision


def ensure_hand_model():
    if not HAND_MODEL.exists():
        HAND_MODEL.parent.mkdir(exist_ok=True)
        print(f"Téléchargement du modèle MediaPipe Hand Landmarker vers {HAND_MODEL}…", file=sys.stderr)
        urllib.request.urlretrieve(HAND_MODEL_URL, HAND_MODEL)
    return HAND_MODEL


def target_label(hand, mirrored=False):
    """Étiquette MediaPipe Tasks de la vraie main `hand` du sujet (voir la note sur la latéralité en tête)."""
    hand = hand.lower()
    if hand not in ("left", "right"):
        raise ValueError("hand doit valoir 'left' ou 'right'")
    if mirrored:
        return {"left": "Right", "right": "Left"}[hand]
    return hand.capitalize()


def pick_hand(hands, label):
    """hands : liste de (étiquette, score, points normalisés [(x, y), …]). Renvoie les points retenus ou None."""
    matches = [pts for (lab, score, pts) in hands if lab == label and score > HANDEDNESS_MIN_SCORE]
    if len(matches) == 1:
        return matches[0]
    if len(matches) == 2:  # deux mains « gauches » : probablement deux personnes, on garde la plus proche
        size = [math.dist(p[WRIST], p[THUMB_TIP]) for p in matches]
        return matches[int(np.argmax(size))]
    return None  # aucune, ou plus de deux (cas non géré chez Rochester non plus)


def angle_and_wrist(pts, width, height):
    """Angle pouce–poignet–index (degrés) et poignet normalisé, calculés comme extract_features().

    pts : points normalisés [(x, y), …] des 21 repères MediaPipe. Renvoie (angle, (wx, wy)) ou None.
    """
    px = lambda i: (int(pts[i][0] * width), int(pts[i][1] * height))
    (wx, wy), (tx, ty), (ix, iy), (cx, cy) = px(WRIST), px(THUMB_TIP), px(INDEX_TIP), px(THUMB_CMC)
    wt, wi = (tx - wx, ty - wy), (ix - wx, iy - wy)
    norm = math.hypot(*wt) * math.hypot(*wi)
    w_norm = math.dist((wx, wy), (cx, cy))
    if norm == 0 or w_norm == 0:
        return None
    cosx = min((wt[0] * wi[0] + wt[1] * wi[1]) / norm, 1.0)
    return math.acos(cosx) * 180 / math.pi, (wx / w_norm, wy / w_norm)


def series_from_frames(frames, label, width, height):
    """frames : pour chaque image, la liste des mains détectées. Renvoie D (angles) et W (poignets)."""
    D, W = [], []
    for hands in frames:
        pts = pick_hand(hands, label)
        res = angle_and_wrist(pts, width, height) if pts is not None else None
        if res is None:
            D.append(NOT_FOUND)
            W.append((NOT_FOUND, NOT_FOUND))
        else:
            D.append(res[0])
            W.append(res[1])
    return np.asarray(D, dtype=float), W


def container_duration(path):
    """Durée du conteneur selon ffprobe (comme get_length() chez Rochester), ou None."""
    try:
        out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of",
                              "default=noprint_wrappers=1:nokey=1", str(path)],
                             capture_output=True, text=True, timeout=30).stdout.strip()
        value = float(out)
        return value if value > 0 else None
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return None


def track_video(path, annotate=None):
    """Passe MediaPipe sur chaque image de la vidéo.

    Renvoie un dict : frames (mains détectées par image), width, height, num_frames, duration, timestamps_ms.
    annotate : chemin d'une vidéo de sortie avec les repères dessinés (facultatif).
    """
    mp, BaseOptions, vision = _import_mediapipe()
    options = vision.HandLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=str(ensure_hand_model()), delegate=BaseOptions.Delegate.CPU),
        running_mode=vision.RunningMode.VIDEO,
        num_hands=2,  # comme maxHands=2 chez Rochester ; seuils de détection et de suivi à 0,5 par défaut
    )
    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        raise FileNotFoundError(f"Impossible d'ouvrir la vidéo : {path}")
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    width, height = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    writer = None
    frames, stamps, last_ts = [], [], -1

    with vision.HandLandmarker.create_from_options(options) as landmarker:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            pos = cap.get(cv2.CAP_PROP_POS_MSEC)
            ts = int(round(pos)) if pos and pos > 0 else int(round(len(frames) * 1000 / fps))
            ts = max(ts, last_ts + 1)  # MediaPipe exige des horodatages strictement croissants
            last_ts = ts
            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
            result = landmarker.detect_for_video(image, ts)
            hands = [(h[0].category_name, h[0].score, [(p.x, p.y) for p in lms])
                     for h, lms in zip(result.handedness, result.hand_landmarks)]
            frames.append(hands)
            stamps.append(ts)
            if annotate:
                writer = writer or cv2.VideoWriter(str(annotate), cv2.VideoWriter_fourcc(*"mp4v"), fps,
                                                   (width, height))
                writer.write(_draw(frame, hands))
    cap.release()
    if writer:
        writer.release()
    if not frames:
        raise ValueError(f"Aucune image lue dans {path}")

    duration = container_duration(path)
    if duration is None:  # .webm de navigateur sans durée : on la déduit des horodatages
        step = np.median(np.diff(stamps)) if len(stamps) > 1 else 1000 / fps
        duration = (stamps[-1] - stamps[0] + step) / 1000
    return {"frames": frames, "width": width, "height": height, "num_frames": len(frames),
            "duration": float(duration), "timestamps_ms": stamps}


def _draw(frame, hands):
    out = frame.copy()
    h, w = out.shape[:2]
    for label, score, pts in hands:
        p = lambda i: (int(pts[i][0] * w), int(pts[i][1] * h))
        cv2.line(out, p(WRIST), p(THUMB_TIP), (255, 0, 0), 2)
        cv2.line(out, p(WRIST), p(INDEX_TIP), (0, 0, 255), 2)
        cv2.putText(out, f"{label} {score:.2f}", p(WRIST), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 0), 2)
    return out


def rochester_input(tracked, hand, mirrored=False):
    """Construit l'entrée de get_final_features() (D_raw, W_raw, num_frames, duration) pour une main."""
    D, W = series_from_frames(tracked["frames"], target_label(hand, mirrored), tracked["width"], tracked["height"])
    return {"D_raw": D, "W_raw": W, "num_frames": tracked["num_frames"], "duration": tracked["duration"]}


LIVE_FPS = 30.0        # Rochester : webcams à 30 images/s en moyenne
LIVE_MAX_GAP_S = 0.12  # au-delà, on ne comble pas un trou entre deux images valides


def rochester_input_from_live(frames, timestamps_ms, width, height, hand, mirrored=False, fps=LIVE_FPS):
    """Entrée de get_final_features() à partir de repères calculés en direct (navigateur).

    Le navigateur ne traite pas les images à cadence fixe. Les mesures de Rochester supposent une durée d'image
    constante (durée / nombre d'images) : on rééchantillonne donc l'angle et le poignet sur une grille régulière
    à `fps`, par interpolation linéaire entre deux images valides proches. Sans ça, une image dupliquée
    donnerait une vitesse nulle et de faux « arrêts ».
    """
    D, W = series_from_frames(frames, target_label(hand, mirrored), width, height)
    t = (np.asarray(timestamps_ms, dtype=float) - timestamps_ms[0]) / 1000.0
    if len(t) < 2 or np.any(np.diff(t) <= 0):
        raise ValueError("horodatages absents ou non croissants")
    valid = D != NOT_FOUND
    Wx = np.array([w[0] for w in W], dtype=float)
    Wy = np.array([w[1] for w in W], dtype=float)

    grid = np.arange(0.0, t[-1] + 1e-9, 1.0 / fps)
    D_out, W_out = [], []
    for g in grid:
        j = int(np.searchsorted(t, g))
        if j < len(t) and abs(t[j] - g) < 1e-9:      # image pile sur la grille
            i0 = i1 = j
        else:
            i0, i1 = max(j - 1, 0), min(j, len(t) - 1)
        if valid[i0] and valid[i1] and (t[i1] - t[i0]) <= LIVE_MAX_GAP_S:
            a = 0.0 if i1 == i0 else (g - t[i0]) / (t[i1] - t[i0])
            D_out.append(D[i0] + a * (D[i1] - D[i0]))
            W_out.append((Wx[i0] + a * (Wx[i1] - Wx[i0]), Wy[i0] + a * (Wy[i1] - Wy[i0])))
        else:
            D_out.append(NOT_FOUND)
            W_out.append((NOT_FOUND, NOT_FOUND))
    D_out = np.asarray(D_out, dtype=float)
    detection_rate = float(np.mean(D_out != NOT_FOUND)) if len(D_out) else 0.0   # avant recadrage
    cropped = crop_idle(D_out, W_out, fps)
    return {"D_raw": D_out, "W_raw": W_out, "num_frames": len(grid), "duration": len(grid) / fps,
            "source_fps": round((len(t) - 1) / t[-1], 1), "cropped_s": cropped, "detection_rate": detection_rate}


def crop_idle(D, W, fps, before_s=0.4, after_s=0.6):
    """En direct, la main est visible avant le premier tapotement et après le dernier : ce temps immobile
    compterait comme un long « arrêt ». Dans les vidéos de Rochester, les sujets notés 0 n'ont quasiment pas
    d'arrêt (médiane 0,19 s) : leurs vidéos sont serrées sur le geste. On marque donc « main absente » (-1)
    tout ce qui précède la première ouverture et suit la dernière, comme une main pas encore dans le cadre ;
    leur code retient ensuite le plus long segment où la main est visible. Modifie D et W en place.
    Renvoie (secondes retirées au début, secondes retirées à la fin)."""
    valid = D != NOT_FOUND
    if valid.sum() < 10:
        return (0.0, 0.0)
    top = np.percentile(D[valid], 90)
    threshold = 10 + 0.3 * max(top - 10, 0)        # 10° : creux exigé entre deux pics chez Rochester
    open_idx = np.where(valid & (D > threshold))[0]
    if not len(open_idx):
        return (0.0, 0.0)
    start = max(0, open_idx[0] - int(before_s * fps))
    end = min(len(D), open_idx[-1] + int(after_s * fps) + 1)
    D[:start] = NOT_FOUND
    D[end:] = NOT_FOUND
    for i in list(range(start)) + list(range(end, len(W))):
        W[i] = (NOT_FOUND, NOT_FOUND)
    first_valid = int(np.argmax(valid))
    last_valid = len(D) - int(np.argmax(valid[::-1]))
    return (round(max(start - first_valid, 0) / fps, 2), round(max(last_valid - end, 0) / fps, 2))


def label_counts(tracked):
    """Nombre d'images où chaque étiquette MediaPipe est vue avec une confiance > 0,9 (diagnostic)."""
    counts = {"Left": 0, "Right": 0}
    for hands in tracked["frames"]:
        for lab in {lab for (lab, score, _) in hands if score > HANDEDNESS_MIN_SCORE}:
            counts[lab] = counts.get(lab, 0) + 1
    return counts
