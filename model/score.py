"""Note de sévérité du finger tapping (0 à 4, item 3.4 du MDS-UPDRS) à partir d'une vidéo.

Chaîne : MediaPipe Tasks (capture.py) → mesures de Rochester (rochester/feature_extraction.py, inchangé)
→ modèle LightGBM régénéré par train.py.

    python model/score.py video.mp4 --hand left
    python model/score.py video.webm --hand right --json resultat.json --annotate controle.mp4
    python model/score.py --selftest          # signaux synthétiques, sans vidéo

La note n'est pas un diagnostic : erreur moyenne de 0,6 point en validation croisée (cf. train.py).
Pour le suivi ON/OFF, comparer les mesures d'un même patient entre elles plutôt que la note seule.
"""
import argparse
import contextlib
import io
import json
import sys
import warnings
from functools import lru_cache
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import capture  # noqa: E402

MODEL_PATH = HERE / "artifacts" / "severity_model.joblib"
SEVERITY_LABELS = {0: "normal", 1: "minime", 2: "léger", 3: "modéré", 4: "sévère"}  # libellés MDS-UPDRS (FR)

# Zones de lecture. Le modèle tasse l'échelle : en validation croisée, les vidéos notées 0, 1, 2, 3 et 4 par les
# neurologues obtiennent en médiane 0,73 / 1,11 / 1,60 / 2,08 / 2,86. Arrondir la sortie brute ferait lire
# « 2 · léger » une vidéo qui ressemble surtout à celles notées 3. On classe donc chaque note dans la catégorie
# des neurologues dont la médiane est la plus proche : seuils = milieux entre médianes voisines.
ZONE_LABELS = ["Normal", "Minime", "Léger", "Modéré", "Sévère"]
ZONE_TEXT = [
    "Geste rapide et ample, comme chez les personnes sans symptôme.",
    "Très légère lenteur du geste.",
    "Geste nettement ralenti ou réduit.",
    "Geste lent et de faible amplitude.",
    "Geste très lent, très réduit ou interrompu.",
]


DATA_CSV = HERE / "rochester" / "severity_dataset_dropped_correlated_columns.csv"


@lru_cache(maxsize=1)
def healthy_reference():
    """Médianes des vidéos notées 0 par les neurologues : le geste « sans symptôme » de référence."""
    h = pd.read_csv(DATA_CSV).query("Rating == 0")
    return {"freq": float(1 / h["period_median_denoised"].median()),        # ≈ 3,9 tap/s
            "speed": float(h["speed_median_denoised"].median()),              # ≈ 133 °/s
            "amplitude": float(h["amplitude_median_denoised"].median())}      # ≈ 37 °


DECREMENT_WARN_DEG = 6.0   # baisse d'amplitude 1re → 2e moitié (en degrés) à partir de laquelle on signale
STOPS_WARN = 3             # nombre de pauses entre tapotements à partir duquel on signale


def explain(features):
    """Ce qui tire la note vers le bas, comparé au geste de référence, du plus marqué au moins marqué."""
    ref = healthy_reference()
    fr = lambda v, d=1: f"{v:.{d}f}".replace(".", ",")
    found = []  # (écart relatif, texte)
    freq = features["frequency_median_denoised"]
    if freq < 0.65 * ref["freq"]:
        found.append((1 - freq / ref["freq"],
                      f"Rythme lent : {fr(freq)} tapotement/s (sans symptôme : environ {fr(ref['freq'], 0)})"))
    speed = features["speed_median_denoised"]
    if speed < 0.55 * ref["speed"]:
        found.append((1 - speed / ref["speed"],
                      f"Doigts lents : {fr(speed, 0)} °/s (sans symptôme : environ {fr(ref['speed'], 0)} °/s)"))
    amp = features["amplitude_median_denoised"]
    if amp < 0.7 * ref["amplitude"]:
        found.append((1 - amp / ref["amplitude"],
                      f"Ouverture réduite : {fr(amp, 0)}° (sans symptôme : environ {fr(ref['amplitude'], 0)}°)"))
    dec = features["amplitude_decrement_last_to_first_half_denoised"]
    if dec > DECREMENT_WARN_DEG:
        found.append((min(dec / 20, 1), f"L'ouverture diminue au fil des tapotements (−{fr(dec, 0)}°)"))
    stops = int(features["numInterruptions_denoised"])
    if stops >= STOPS_WARN:
        found.append((min(stops / 10, 1), f"Pauses entre les tapotements ({stops}, contre 0 sans symptôme)"))
    return [text for _, text in sorted(found, reverse=True)]


def equivalent(severity, bundle):
    """Indice brut → « équivalent neurologue » 0-4 : interpolation linéaire entre les notes médianes obtenues par
    les vidéos notées 0, 1, 2, 3 et 4 par les neurologues (0,73 → 0, 1,11 → 1, …, 2,86 → 4), bornée à [0, 4].
    Même ordre que l'indice brut ; un peu moins proche de la note des neurologues vidéo par vidéo
    (MAE 0,72 contre 0,60) mais lisible : 3 correspond aux vidéos notées 3."""
    ref = bundle.get("cv_by_rating") or {}
    medians = [ref[k]["median"] for k in range(5) if k in ref]
    if len(medians) != 5:
        return float(np.clip(severity, 0, 4))
    return float(np.interp(severity, medians, [0, 1, 2, 3, 4]))


def score10(eq):
    """Note sur 10 pour l'affichage : 10 = geste normal, 0 = très ralenti ; 2,5 points = 1 point neurologue."""
    return round(10 * (1 - eq / 4), 1)


def zone_thresholds(bundle):
    ref = bundle.get("cv_by_rating") or {}
    medians = [ref[k]["median"] for k in range(5) if k in ref]
    if len(medians) != 5:                       # ancien modèle sans repères : on revient à l'arrondi
        return [0.5, 1.5, 2.5, 3.5]
    return [round((a + b) / 2, 3) for a, b in zip(medians, medians[1:])]


def zone_of(severity, thresholds):
    return int(np.searchsorted(thresholds, severity, side="right"))
MIN_DETECTION_RATE = 0.5   # part minimale d'images où la main est vue
MIN_TAPS = 5               # le protocole en demande 10 ; en dessous de 5 les statistiques n'ont plus de sens
OUT_OF_RANGE_WARN = 3      # nombre de mesures hors plage d'entraînement à partir duquel on prévient

# Mesures lisibles par un humain, reprises telles quelles des sorties de Rochester
READABLE = {
    "num_peaks_denoised": ("tapotements détectés", "", 0),
    "frequency_median_denoised": ("fréquence médiane", "tap/s", 2),
    "amplitude_median_denoised": ("amplitude médiane", "°", 1),
    "speed_median_denoised": ("vitesse médiane", "°/s", 0),
    "amplitude_decrement_last_to_first_half_denoised": ("baisse d'amplitude 1re → 2e moitié", "°", 1),
    "numInterruptions_denoised": ("interruptions", "", 0),
    "maxFreezeDuration_denoised": ("plus long arrêt", "s", 2),
}


@lru_cache(maxsize=1)
def _rochester():
    """Importe le module amont (il importe mediapipe au chargement, d'où le préchargement de libGLESv2)."""
    capture._import_mediapipe()
    with warnings.catch_warnings(), contextlib.redirect_stdout(io.StringIO()):
        warnings.simplefilter("ignore")
        from rochester import feature_extraction
    return feature_extraction


@lru_cache(maxsize=1)
def load_model():
    if not MODEL_PATH.exists():
        raise FileNotFoundError(f"{MODEL_PATH} introuvable : lancer d'abord python model/train.py")
    return joblib.load(MODEL_PATH)


def compute_features(data):
    """Appelle get_final_features() de Rochester ; lève ValueError si le signal est inexploitable."""
    fe = _rochester()
    try:
        with warnings.catch_warnings(), contextlib.redirect_stdout(io.StringIO()):
            warnings.simplefilter("ignore")
            return fe.get_final_features(data)
    except (IndexError, AssertionError, ValueError, ZeroDivisionError) as exc:
        raise ValueError(f"signal inexploitable ({type(exc).__name__}: {exc})") from exc


def tap_amplitudes(data):
    """Amplitude (angle max, en degrés) et instant de chaque tapotement, tels que Rochester les détecte."""
    fe = _rochester()
    with warnings.catch_warnings(), contextlib.redirect_stdout(io.StringIO()):
        warnings.simplefilter("ignore")
        sig = fe.Signal(data["D_raw"], data["W_raw"], data["num_frames"], data["duration"])
    peaks = np.asarray(sig.peaks_denoised)
    return [{"t": round(float(p * sig.PER_FRAME_DURATION), 3), "amplitude": round(float(sig.denoised_signal[p]), 1)}
            for p in peaks]


def out_of_range(features, bundle, low="1%", high="99%"):
    """Mesures du modèle hors de la plage [1 %, 99 %] du jeu d'entraînement."""
    flagged = []
    for name in bundle["features"]:
        s = bundle["train_stats"][name]
        v = features[name]
        if not np.isfinite(v) or v < s[low] or v > s[high]:
            flagged.append({"feature": name, "value": float(v), "p1": s[low], "p99": s[high]})
    return flagged


def score_series(data):
    """Note une série déjà extraite : dict D_raw, W_raw, num_frames, duration (format Rochester).

    Point d'entrée réutilisable par un backend qui reçoit les repères calculés dans le navigateur.
    """
    bundle = load_model()
    D = np.asarray(data["D_raw"], dtype=float)
    detection_rate = data.get("detection_rate", float(np.mean(D != capture.NOT_FOUND)) if len(D) else 0.0)
    result = {"detection_rate": round(detection_rate, 3), "num_frames": int(data["num_frames"]),
              "duration_s": round(float(data["duration"]), 2), "warnings": []}

    if detection_rate < MIN_DETECTION_RATE:
        result.update(ok=False, error=f"main visible sur {detection_rate:.0%} des images seulement "
                                      f"(minimum {MIN_DETECTION_RATE:.0%})")
        return result
    try:
        features = compute_features(data)
    except ValueError as exc:
        result.update(ok=False, error=str(exc))
        return result

    taps = int(features["num_peaks_denoised"])
    if taps < MIN_TAPS:
        result.update(ok=False, error=f"{taps} tapotements détectés, il en faut au moins {MIN_TAPS}")
        return result

    try:
        result["taps"] = tap_amplitudes(data)
    except Exception:  # noqa: BLE001 — purement illustratif, ne doit jamais bloquer la note
        result["taps"] = []

    X = pd.DataFrame([[features[f] for f in bundle["features"]]], columns=bundle["features"])
    raw = float(bundle["pipeline"].predict(X)[0])
    severity = float(np.clip(raw, 0, 4))
    flagged = out_of_range(features, bundle)
    # Une ou deux mesures hors plage, c'est courant (même chez des sujets sains) ; au-delà, la note est moins sûre.
    if len(flagged) >= OUT_OF_RANGE_WARN:
        result["warnings"].append(f"Geste inhabituel par rapport aux vidéos de l'étude ({len(flagged)} mesures "
                                  "hors plage) : note moins sûre, refaire le test si possible.")
    if taps < 8:
        result["warnings"].append(f"seulement {taps} tapotements détectés (10 attendus)")

    thresholds = zone_thresholds(bundle)
    zone = zone_of(severity, thresholds)
    eq = equivalent(severity, bundle)
    result.update(
        ok=True,
        score10=score10(eq),                       # note affichée : sur 10, 10 = normal
        equivalent=round(eq, 2),                   # équivalent note des neurologues, 0-4
        severity=round(severity, 2),               # indice brut du modèle de Rochester
        severity_class=int(round(severity)),       # arrondi brut, gardé pour référence
        severity_label=SEVERITY_LABELS[int(round(severity))],
        zone=zone,                                 # catégorie des neurologues la plus proche : c'est elle qu'on affiche
        zone_label=ZONE_LABELS[zone],
        zone_text=ZONE_TEXT[zone],
        zone_thresholds=thresholds,
        readable={key: round(float(features[key]), dec) for key, (_, _, dec) in READABLE.items()},
        factors=explain(features),                 # ce qui pèse sur la note, en clair
        reference=bundle.get("cv_by_rating"),   # note prédite médiane selon la note des neurologues
        out_of_range=flagged,
        features={k: (float(v) if np.isscalar(v) else v) for k, v in features.items()},
    )
    return result


def score_video(path, hand, mirrored=False, annotate=None):
    tracked = capture.track_video(path, annotate=annotate)
    result = score_series(capture.rochester_input(tracked, hand, mirrored))
    result.update(video=str(path), hand=hand, mirrored=mirrored, fps=round(tracked["num_frames"] /
                  tracked["duration"], 1), labels_seen=capture.label_counts(tracked))
    wanted = capture.target_label(hand, mirrored)
    other = "Left" if wanted == "Right" else "Right"
    if result["labels_seen"][other] > 2 * max(result["labels_seen"][wanted], 1):
        result["warnings"].append(
            f"MediaPipe voit surtout l'autre main : vérifier --hand, ou ajouter --mirrored si la vidéo est en miroir")
    return result


def print_report(r):
    if not r.get("ok"):
        print(f"Vidéo inexploitable : {r.get('error')}")
    else:
        print(f"Note : {r['score10']:.1f} / 10  →  {r['zone_label']} (équivalent neurologue {r['equivalent']:.1f} / 4, "
              f"indice brut {r['severity']:.2f})")
        for key, (label, unit, _) in READABLE.items():
            print(f"  {label:38s} {r['readable'][key]} {unit}".rstrip())
        for f in r.get("factors", []):
            print(f"  → {f}")
    print(f"  main détectée sur {r['detection_rate']:.0%} de {r['num_frames']} images ({r['duration_s']} s)")
    for w in r.get("warnings", []):
        print(f"  ⚠ {w}")


# ----------------------------------------------------------------------------------------- auto-test
def synthetic(freq, amp_start, amp_end, jitter=0.0, pause_s=0.0, taps=10, fps=30.0, seed=0):
    """Série d'angles synthétique : `taps` ouvertures-fermetures, amplitude qui passe de amp_start à amp_end."""
    rng = np.random.default_rng(seed)
    D, W = [capture.NOT_FOUND] * 15, [(capture.NOT_FOUND, capture.NOT_FOUND)] * 15  # main pas encore en place
    for k in range(taps):
        period = (1 / freq) * (1 + rng.normal(0, jitter))
        n = max(int(period * fps), 3)
        amp = amp_start + (amp_end - amp_start) * k / max(taps - 1, 1)
        phase = np.linspace(0, 2 * np.pi, n, endpoint=False)
        D += list(2 + amp * (0.5 - 0.5 * np.cos(phase)) + rng.normal(0, 0.8, n))
        if pause_s and k == taps // 2:
            D += list(2 + rng.normal(0, 0.5, int(pause_s * fps)))
    D += [2.0] * 5
    W += [(8 + rng.normal(0, 0.01), 6 + rng.normal(0, 0.01)) for _ in range(len(D) - len(W))]
    D += [capture.NOT_FOUND] * 15
    W += [(capture.NOT_FOUND, capture.NOT_FOUND)] * 15
    return {"D_raw": np.asarray(D), "W_raw": W, "num_frames": len(D), "duration": len(D) / fps}


def selftest():
    cases = {
        "rapide, ample, régulier": synthetic(freq=3.5, amp_start=55, amp_end=55),
        "un peu plus lent": synthetic(freq=2.5, amp_start=45, amp_end=40, jitter=0.05),
        "lent, amplitude qui chute": synthetic(freq=1.5, amp_start=40, amp_end=15, jitter=0.15),
        "lent, chute et arrêt": synthetic(freq=1.2, amp_start=30, amp_end=8, jitter=0.25, pause_s=1.0),
    }
    print("Auto-test sur signaux synthétiques (pas de vidéo, pas de MediaPipe)\n")
    scores = []
    for name, data in cases.items():
        r = score_series(data)
        scores.append(r.get("severity", np.nan))
        print(f"— {name}")
        print_report(r)
        print()
    ok = all(np.isfinite(scores)) and all(a <= b + 0.1 for a, b in zip(scores, scores[1:]))
    print("Ordre des notes cohérent" if ok else "⚠ Ordre des notes incohérent : vérifier la chaîne")
    return 0 if ok else 1


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video", nargs="?", help="vidéo d'un finger tapping (une seule main)")
    ap.add_argument("--hand", choices=["left", "right"], help="main qui tapote")
    ap.add_argument("--mirrored", action="store_true", help="la vidéo est en miroir (selfie retourné)")
    ap.add_argument("--json", type=Path, help="écrit le résultat complet dans ce fichier")
    ap.add_argument("--annotate", type=Path, help="écrit une vidéo de contrôle avec les repères")
    ap.add_argument("--selftest", action="store_true", help="teste la chaîne sur des signaux synthétiques")
    args = ap.parse_args()

    if args.selftest:
        return selftest()
    if not args.video or not args.hand:
        ap.error("préciser une vidéo et --hand left|right (ou --selftest)")

    result = score_video(args.video, args.hand, args.mirrored, args.annotate)
    print_report(result)
    if args.json:
        args.json.write_text(json.dumps(result, indent=2, ensure_ascii=False, default=float), encoding="utf-8")
        print(f"Résultat complet : {args.json}")
    return 0 if result.get("ok") else 2


if __name__ == "__main__":
    sys.exit(main())
