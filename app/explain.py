"""Lecture d'une séance en langage simple, rédigée par Claude via la passerelle LiteLLM du hackathon.

Configuration (variables d'environnement) :
    HACKATHON_AI_BASE_URL   ex. https://ze800a795-zaa24ca99-gtw.qovery.dev  (SDK Anthropic, base_url)
    HACKATHON_AI_KEY        clé de la passerelle (secret)
    HACKATHON_AI_MODEL      nom du modèle côté passerelle, défaut claude-sonnet
    HACKATHON_AI_TIMEOUT    délai d'attente de la passerelle en secondes, défaut 40

Sans clé, ou si la passerelle ne répond pas, on renvoie un texte construit à partir des mêmes données
(source « modèle »), pour que la démo et les environnements de prévisualisation marchent quand même.
On n'envoie que des chiffres et le contexte de la séance : aucun identifiant ni repère brut.
"""
import json
import math
import os
from datetime import datetime

import anthropic

HAND = {"right": "main droite", "left": "main gauche"}
MOMENTS = {"off_matin": "au réveil, avant la prise", "pic_on": "au pic d'effet", "fin_de_dose": "en fin de dose",
           "pic_on_2": "au second pic d'effet", "demande": "à la demande"}
ASYM_MIN = 1.5   # points sur 10, même seuil que la page
DELTA_MIN = 1.0

SYSTEM = """Tu aides une personne atteinte de la maladie de Parkinson à lire le résultat de son auto-test de \
tapotement pouce-index (10 tapotements par main, filmés à la webcam). Chaque main reçoit une note sur 10 \
(10 = geste normal, 0 = très ralenti), recalée sur l'item 3.4 du MDS-UPDRS : 2,5 points = 1 point de l'échelle \
des neurologues. Le but est de suivre les fluctuations ON/OFF au fil de la journée.

Écris en français, au « vous », 3 ou 4 phrases courtes, sans titre ni liste ni markdown :
- ce que disent les notes et l'écart entre les mains (champ ecart_mains : droite − gauche, en points sur 10), en mots simples \
— le champ texte_zone de chaque main décrit déjà sa zone en clair, appuie-toi dessus ;
- l'évolution depuis la séance précédente s'il y en a une, en la reliant au moment de la journée, au délai \
depuis la dernière prise et à un éventuel repas dans l'heure quand ils sont connus ;
- ce qui pèse le plus sur la note (pauses, lenteur, ouverture réduite…).
Ne pose aucun diagnostic, ne conseille jamais de modifier un traitement ou une dose. Si le résultat se dégrade \
nettement, suggère simplement de le noter pour en parler au neurologue. Si le test semble peu fiable \
(avertissements), dis-le. S'il n'y a de résultat exploitable que pour une seule main, dis-le simplement, sans \
inventer l'autre."""


def facts(rows, previous):
    """Résumé compact d'une séance (dernier test de chaque main) et de la séance précédente."""
    def hand_facts(r):
        factors = r.get("factors")
        # facteurs non liste (ligne corrompue) : on ne garde que les textes non vides, max 3
        facteurs = [f for f in factors if isinstance(f, str) and f][:3] if isinstance(factors, list) else []
        return {"note_sur_10": r.get("score10"), "niveau": r.get("zone_label"), "texte_zone": r.get("zone_text"),
                "facteurs": facteurs,
                "mesures": r.get("readable"), "avertissements": r.get("warnings") or []}

    # ligne corrompue avec ok=True mais main absente/inconnue : ignorée, pas de KeyError sur HAND[...]
    hands = {HAND[r["hand"]]: hand_facts(r) for r in rows if r.get("ok") and r.get("hand") in HAND}
    # contexte non dict (ligne ancienne corrompue) : ignoré, pas d'AttributeError sur ctx.get
    ctx = next((r.get("context") for r in rows if isinstance(r.get("context"), dict)), None) or {}
    notes = {h: f["note_sur_10"] for h, f in hands.items()}
    # heure de la séance = horodatage le plus récent, même si l'appelant ne fournit pas les lignes triées
    latest = max(rows, key=lambda r: str(r.get("timestamp") or "")) if rows else None
    out = {"heure": _hhmm(latest.get("timestamp")) if latest else "", "mains": hands,
           "ecart_mains": (round(notes["main droite"] - notes["main gauche"], 1)
                           # droite − gauche, positif = droite meilleure ; note manquante -> pas d'écart
                           if len(hands) == 2 and all(_num(v) for v in notes.values()) else None),
           "moment": MOMENTS.get(ctx.get("moment")),  # clé inconnue -> None : jamais de clé brute dans le texte
           "derniere_prise": ctx.get("last_dose"), "minutes_depuis_la_prise": ctx.get("minutes_since_dose"),
           "repas_dans_l_heure": ctx.get("meal_last_hour")}
    if previous:
        out["seance_precedente"] = {"heure": _hhmm(previous[-1].get("timestamp")),
                                    "notes": {HAND[r["hand"]]: r.get("score10") for r in previous
                                              if r.get("ok") and r.get("hand") in HAND}}
    return out


def explain(rows, previous):
    data = facts(rows, previous)
    url = os.environ.get("HACKATHON_AI_BASE_URL", "").strip().rstrip("/")
    key = os.environ.get("HACKATHON_AI_KEY", "").strip().strip("\"'")
    if url and key:
        model = os.environ.get("HACKATHON_AI_MODEL", "").strip() or "claude-sonnet"  # var vide/espaces -> défaut
        try:
            return {"text": _claude(url, key, model, data), "source": "claude", "model": model}
        except Exception as exc:  # passerelle injoignable, clé refusée… : la démo continue avec le texte modèle
            return {"text": template(data), "source": "modele", "error": f"{type(exc).__name__}: {exc}"[:400]}
    return {"text": template(data), "source": "modele"}


def _claude(url, key, model, data):
    try:
        timeout = float(os.environ.get("HACKATHON_AI_TIMEOUT", "40"))
    except ValueError:
        timeout = 40.0
    client = anthropic.Anthropic(base_url=url, api_key=key, timeout=timeout, max_retries=1)
    msg = client.messages.create(
        model=model, max_tokens=1500, system=SYSTEM,
        messages=[{"role": "user", "content": "Résultat de la séance :\n" + json.dumps(data, ensure_ascii=False)}])
    text = "".join((getattr(b, "text", None) or "") for b in msg.content if b.type == "text").strip()
    if not text:  # on renvoie de quoi comprendre : raison d'arrêt et types de blocs reçus
        raise RuntimeError(f"réponse vide (stop_reason={msg.stop_reason}, "
                           f"blocs={[b.type for b in msg.content]}, usage={getattr(msg, 'usage', None)})")
    return text


def _num(x):
    """Vrai si x est un nombre fini (ni None, ni bool, ni NaN/inf) : une vieille séance peut manquer la note."""
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def _hhmm(ts):
    """Heure « HH:MM » d'un horodatage ISO ; une vieille séance en epoch (nombre ou texte numérique) reçoit
    une vraie heure locale au lieu de « » ; timestamp absent ou illisible -> « »."""
    if _num(ts):
        try:
            return datetime.fromtimestamp(ts).strftime("%H:%M")
        except (OverflowError, OSError, ValueError):
            return ""
    s = str(ts) if ts else ""
    if s and s.replace(".", "", 1).lstrip("-").isdigit():  # epoch sérialisé en texte
        try:
            return datetime.fromtimestamp(float(s)).strftime("%H:%M")
        except (OverflowError, OSError, ValueError):
            return ""
    return s[11:16]


def _txt(x, default="?"):
    """x si c'est un texte non vide, sinon default : un libellé de zone corrompu ne fait pas planter .lower()."""
    return x if isinstance(x, str) and x else default


def _fmt(x):
    if not _num(x):  # None, NaN, inf, texte… -> « ? » plutôt qu'un crash ou « nan »
        return "?"
    return f"{x:.1f}".replace(".", ",")


def _clip(x, maxlen=200):
    """Texte tronqué à maxlen caractères avec « … » : un texte de zone/facteur interminable ne noie pas la lecture."""
    return x if len(x) <= maxlen else x[:maxlen].rstrip() + "…"


def _fmt_minutes(m):
    """« 170 min » : arrondit un flottant (170.0 -> « 170 min »), ignore NaN/texte et borne les négatifs à 0."""
    try:
        m = int(round(float(m)))
    except (TypeError, ValueError):
        return None
    return f"{max(m, 0)} min"


def template(d):
    """Même lecture sans IA : phrases construites à partir des chiffres."""
    hands = d["mains"]
    if not hands:
        return "Aucun test exploitable dans cette séance : refaites le test, main bien visible face à la caméra."
    parts = [" et ".join(f"{h} {_fmt(f['note_sur_10'])}/10 ({_txt(f['niveau']).lower()})" for h, f in hands.items())]
    s = f"Notes de la séance : {parts[0]}."
    if len(hands) == 1:  # comme le demande le prompt Claude : on le dit, sans inventer l'autre main
        s += " Une seule main a un résultat exploitable dans cette séance."
    delai = _fmt_minutes(d.get("minutes_depuis_la_prise"))  # « 170 min », robuste aux flottants/NaN/négatifs
    if d.get("moment"):  # même contexte que celui demandé au prompt Claude (moment, délai depuis la prise)
        s += f" Moment de la journée : {d['moment']}"
        if delai:
            s += f", {delai} après la dernière prise"
            if d.get("derniere_prise"):
                s += f" ({d['derniere_prise']})"
        elif d.get("derniere_prise"):  # délai inconnu (NaN/texte) mais heure de prise connue : on la cite quand même
            s += f", dernière prise à {d['derniere_prise']}"
        s += "."
        if d.get("repas_dans_l_heure"):  # même champ que celui exploité par le prompt Claude
            s += " Un repas a eu lieu dans l'heure qui précède le test."
    if len(hands) == 2:
        (h1, f1), (h2, f2) = hands.items()
        n1, n2 = f1["note_sur_10"], f2["note_sur_10"]
        if _num(n1) and _num(n2):
            gap = n1 - n2
            if abs(gap) >= ASYM_MIN:
                s += f" La {h2 if gap > 0 else h1} est nettement plus ralentie ({_fmt(abs(gap))} points d'écart) : c'est elle qui montre le mieux les variations de la journée."
            else:
                s += " Les deux mains sont proches."
        else:  # deux mains présentes mais une note manquante (vieille séance) : on le dit au lieu de passer sous silence
            s += " L'écart entre les mains n'est pas calculable (note manquante pour l'une d'elles)."
    prev = d.get("seance_precedente")
    if prev:
        moves = []
        prev_notes = prev.get("notes") or {}
        for h, f in hands.items():
            p = prev_notes.get(h)
            if not _num(f["note_sur_10"]) or not _num(p):  # note absente/NaN d'un côté : on ne compare pas
                continue
            delta = f["note_sur_10"] - p
            if abs(delta) >= DELTA_MIN:
                moves.append(f"{h} {'en hausse' if delta > 0 else 'en baisse'} de {_fmt(abs(delta))} point{'s' if abs(delta) >= 2 else ''}")
        prev_label = f"séance de {prev['heure']}" if prev.get("heure") else "séance précédente"
        s += f" Par rapport à la {prev_label} : {', '.join(moves)}." if moves else f" Stable depuis la {prev_label}."
        if any("baisse" in m for m in moves) and delai:
            s += f" Cette baisse arrive {delai} après la dernière prise : à noter pour le neurologue."
    weak_h, weakest = min(hands.items(),
                          key=lambda kv: kv[1]["note_sur_10"] if _num(kv[1]["note_sur_10"]) else float("inf"))
    zt = weakest.get("texte_zone")
    if isinstance(zt, str) and zt.strip():  # texte explicatif de la zone (mêmes textes que /api/zones et la page)
        zt = _clip(zt)  # texte de zone corrompu/illimité : tronqué, pas un pavé dans la lecture
        s += f" Pour la {weak_h}, la zone « {_txt(weakest.get('niveau')).lower()} » se lit : {zt[0].lower()}{zt[1:]}"
    facteurs = weakest.get("facteurs") or []
    if facteurs and isinstance(facteurs[0], str) and facteurs[0]:
        f0 = _clip(facteurs[0])
        s += f" Ce qui pèse le plus : {f0[:1].lower()}{f0[1:]}."
    warns = [w for f in hands.values() for w in (f["avertissements"] if isinstance(f["avertissements"], list) else [])
             if isinstance(w, str) and w]
    if warns:  # nb d'avertissements + le premier, cités quand la liste est lisible
        s += f" Le test a {len(warns)} avertissement{'s' if len(warns) > 1 else ''} ({_clip(warns[0], 120)}) : le refaire si possible."
    return s
