"""Lecture d'une séance en langage simple, rédigée par Claude via la passerelle LiteLLM du hackathon.

Configuration (variables d'environnement) :
    LLM_GATEWAY_URL   ex. https://ze800a795-zaa24ca99-gtw.qovery.dev  (format Anthropic /v1/messages)
    LLM_API_KEY       clé de la passerelle (secret)
    LLM_MODEL         nom du modèle côté passerelle, défaut claude-haiku-5-5

Sans clé, ou si la passerelle ne répond pas, on renvoie un texte construit à partir des mêmes données
(source « modèle »), pour que la démo et les environnements de prévisualisation marchent quand même.
On n'envoie que des chiffres et le contexte de la séance : aucun identifiant ni repère brut.
"""
import json
import os
import urllib.error
import urllib.request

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
- ce que disent les notes et l'écart entre les mains, en mots simples ;
- l'évolution depuis la séance précédente s'il y en a une, en la reliant au moment de la journée et au délai \
depuis la dernière prise quand ils sont connus ;
- ce qui pèse le plus sur la note (pauses, lenteur, ouverture réduite…).
Ne pose aucun diagnostic, ne conseille jamais de modifier un traitement ou une dose. Si le résultat se dégrade \
nettement, suggère simplement de le noter pour en parler au neurologue. Si le test semble peu fiable \
(avertissements), dis-le."""


def facts(rows, previous):
    """Résumé compact d'une séance (dernier test de chaque main) et de la séance précédente."""
    def hand_facts(r):
        return {"note_sur_10": r.get("score10"), "niveau": r.get("zone_label"), "facteurs": (r.get("factors") or [])[:3],
                "mesures": r.get("readable"), "avertissements": r.get("warnings") or []}

    hands = {HAND[r["hand"]]: hand_facts(r) for r in rows if r.get("ok")}
    ctx = next((r.get("context") for r in rows if r.get("context")), None) or {}
    out = {"heure": (rows[-1].get("timestamp") or "")[11:16], "mains": hands,
           "moment": MOMENTS.get(ctx.get("moment"), ctx.get("moment")),
           "derniere_prise": ctx.get("last_dose"), "minutes_depuis_la_prise": ctx.get("minutes_since_dose"),
           "repas_dans_l_heure": ctx.get("meal_last_hour")}
    if previous:
        out["seance_precedente"] = {"heure": (previous[-1].get("timestamp") or "")[11:16],
                                    "notes": {HAND[r["hand"]]: r.get("score10") for r in previous if r.get("ok")}}
    return out


def explain(rows, previous):
    data = facts(rows, previous)
    url, key = os.environ.get("LLM_GATEWAY_URL", "").rstrip("/"), os.environ.get("LLM_API_KEY", "")
    if url and key:
        model = os.environ.get("LLM_MODEL", "claude-haiku-5-5")
        try:
            return {"text": _claude(url, key, model, data), "source": "claude", "model": model}
        except Exception as exc:  # passerelle injoignable, clé refusée… : la démo continue avec le texte modèle
            return {"text": template(data), "source": "modele", "error": f"{type(exc).__name__}: {exc}"[:200]}
    return {"text": template(data), "source": "modele"}


def _claude(url, key, model, data):
    body = {"model": model, "max_tokens": 400, "system": SYSTEM,
            "messages": [{"role": "user", "content": "Résultat de la séance :\n" + json.dumps(data, ensure_ascii=False)}]}
    req = urllib.request.Request(f"{url}/v1/messages", data=json.dumps(body).encode(), method="POST", headers={
        "content-type": "application/json", "anthropic-version": "2023-06-01",
        "x-api-key": key, "authorization": f"Bearer {key}"})
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            out = json.loads(resp.read())
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"HTTP {exc.code} {exc.read()[:120]!r}") from None
    text = "".join(b.get("text", "") for b in out.get("content", []) if b.get("type") == "text").strip()
    if not text:
        raise RuntimeError("réponse vide")
    return text


def _fmt(x):
    return f"{x:.1f}".replace(".", ",")


def template(d):
    """Même lecture sans IA : phrases construites à partir des chiffres."""
    hands = d["mains"]
    if not hands:
        return "Aucun test exploitable dans cette séance : refaites le test, main bien visible face à la caméra."
    parts = [" et ".join(f"{h} {_fmt(f['note_sur_10'])}/10 ({(f['niveau'] or '?').lower()})" for h, f in hands.items())]
    s = f"Notes de la séance : {parts[0]}."
    if len(hands) == 2:
        (h1, f1), (h2, f2) = hands.items()
        gap = f1["note_sur_10"] - f2["note_sur_10"]
        if abs(gap) >= ASYM_MIN:
            s += f" La {h2 if gap > 0 else h1} est nettement plus ralentie ({_fmt(abs(gap))} points d'écart) : c'est elle qui montre le mieux les variations de la journée."
        else:
            s += " Les deux mains sont proches."
    prev = d.get("seance_precedente")
    if prev:
        moves = []
        for h, f in hands.items():
            p = prev["notes"].get(h)
            if p is None:
                continue
            delta = f["note_sur_10"] - p
            if abs(delta) >= DELTA_MIN:
                moves.append(f"{h} {'en hausse' if delta > 0 else 'en baisse'} de {_fmt(abs(delta))} point{'s' if abs(delta) >= 2 else ''}")
        when = f" depuis {prev['heure']}" if prev.get("heure") else ""
        s += f" Par rapport à la séance de {prev['heure']} : {', '.join(moves)}." if moves else f" Stable{when}."
        if any("baisse" in m for m in moves) and d.get("minutes_depuis_la_prise") is not None:
            s += f" Cette baisse arrive {d['minutes_depuis_la_prise']} min après la dernière prise : à noter pour le neurologue."
    weakest = min(hands.values(), key=lambda f: f["note_sur_10"])
    if weakest["facteurs"]:
        f0 = weakest["facteurs"][0]
        s += f" Ce qui pèse le plus : {f0[:1].lower()}{f0[1:]}."
    if any(f["avertissements"] for f in hands.values()):
        s += " Le test a des avertissements : le refaire si possible."
    return s
