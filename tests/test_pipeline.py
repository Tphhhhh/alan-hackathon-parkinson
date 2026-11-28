"""Tests de la chaîne de note : signaux synthétiques, sans webcam ni vidéo.

    .venv/bin/python -m pytest -q
"""
import math
import sys
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "model"))
sys.path.insert(0, str(ROOT / "app"))

import capture  # noqa: E402
import score  # noqa: E402

W, H = 1280, 720


def live_frames(freq, amp_start, amp_end, taps=10, fps=30.0, jitter_ms=6.0, label="Right", seed=0):
    """Imite ce qu'envoie le navigateur : repères MediaPipe d'une main qui tapote, à cadence irrégulière."""
    rng = np.random.default_rng(seed)
    data = score.synthetic(freq=freq, amp_start=amp_start, amp_end=amp_end, taps=taps, fps=fps, seed=seed)
    frames, stamps, t = [], [], 1000.0
    wrist, cmc = np.array([640.0, 520.0]), np.array([600.0, 490.0])
    base = math.radians(-115)  # direction du pouce, vers le haut à gauche (y vers le bas)
    for a in data["D_raw"]:
        t += 1000 / fps + rng.normal(0, jitter_ms)
        stamps.append(t)
        if a == capture.NOT_FOUND:
            frames.append({"t": t, "hands": []})
            continue
        thumb = wrist + 190 * np.array([math.cos(base), math.sin(base)])
        index = wrist + 230 * np.array([math.cos(base + math.radians(a)), math.sin(base + math.radians(a))])
        pts = [[0.0, 0.0] for _ in range(21)]
        for i, p in ((0, wrist), (1, cmc), (4, thumb), (8, index), (9, wrist + [0, -150])):
            pts[i] = [p[0] / W, p[1] / H]
        frames.append({"t": t, "hands": [{"label": label, "score": 0.98, "points": pts}]})
    return frames


def test_target_label_suit_la_convention_mediapipe_tasks():
    assert capture.target_label("left") == "Left"
    assert capture.target_label("right") == "Right"
    assert capture.target_label("left", mirrored=True) == "Right"


def test_angle_calcule_comme_rochester():
    pts = [[0.0, 0.0] for _ in range(21)]
    pts[0], pts[1], pts[4], pts[8] = [0.5, 0.5], [0.45, 0.48], [0.5, 0.3], [0.7, 0.5]
    angle, (wx, wy) = capture.angle_and_wrist(pts, 1000, 1000)
    assert angle == pytest.approx(90.0, abs=0.01)
    assert wx > 0 and wy > 0


def test_notes_croissantes_sur_signaux_synthetiques():
    sains = score.score_series(score.synthetic(freq=3.5, amp_start=55, amp_end=55))
    lents = score.score_series(score.synthetic(freq=1.5, amp_start=40, amp_end=15, jitter=0.15))
    assert sains["ok"] and lents["ok"]
    assert sains["severity"] < 1 < lents["severity"]
    assert len(lents["taps"]) >= 9


def test_zones_de_lecture():
    bundle = score.load_model()
    th = score.zone_thresholds(bundle)
    assert len(th) == 4 and th == sorted(th)
    assert score.zone_of(0.0, th) == 0 and score.zone_of(3.3, th) == 4
    sains = score.score_series(score.synthetic(freq=3.5, amp_start=55, amp_end=55))
    lents = score.score_series(score.synthetic(freq=1.5, amp_start=40, amp_end=15, jitter=0.15))
    assert sains["zone_label"] == "Normal"
    assert lents["zone"] >= 3  # ~2,4 ressemble surtout aux vidéos notées 3 : « Modéré », pas « 2 · léger »


def test_note_sur_10_coherente_avec_le_verdict():
    bundle = score.load_model()
    med = [bundle["cv_by_rating"][k]["median"] for k in range(5)]
    # chaque note médiane des neurologues tombe pile sur 10 / 7,5 / 5 / 2,5 / 0
    assert [score.score10(score.equivalent(m, bundle)) for m in med] == [10.0, 7.5, 5.0, 2.5, 0.0]
    for raw in np.linspace(0, 3.5, 36):
        s10 = score.score10(score.equivalent(raw, bundle))
        z = score.zone_of(raw, score.zone_thresholds(bundle))
        bornes = [8.75, 6.25, 3.75, 1.25, 0]                       # mêmes bornes que la page
        z10 = next((k for k in range(4) if s10 >= bornes[k]), 4)
        assert abs(z10 - z) <= 1 and (z10 == z or abs(s10 - bornes[min(z, z10)]) < 0.1), (raw, s10, z, z10)


def test_reechantillonnage_live_a_30_images_par_seconde():
    frames = live_frames(freq=3.0, amp_start=50, amp_end=50)
    hands = [[(h["label"], h["score"], [tuple(p) for p in h["points"]]) for h in f["hands"]] for f in frames]
    data = capture.rochester_input_from_live(hands, [f["t"] for f in frames], W, H, "right")
    assert data["duration"] == pytest.approx(data["num_frames"] / 30.0)
    assert 28 <= data["source_fps"] <= 32
    valid = data["D_raw"][data["D_raw"] != capture.NOT_FOUND]
    assert valid.max() == pytest.approx(52, abs=3)


def test_attente_avant_le_premier_tapotement_ne_compte_pas_comme_un_arret():
    def with_idle(idle_s):
        frames = live_frames(freq=3.5, amp_start=50, amp_end=48)
        # main déjà visible et immobile (doigts fermés) avant de commencer, comme en direct
        first = next(i for i, f in enumerate(frames) if f["hands"])
        idle = []
        for k in range(int(idle_s * 30)):
            f = {"t": frames[0]["t"] - (int(idle_s * 30) - k) * 33.3, "hands": frames[first]["hands"]}
            idle.append(f)
        frames = idle + frames
        hands = [[(h["label"], h["score"], [tuple(p) for p in h["points"]]) for h in f["hands"]] for f in frames]
        data = capture.rochester_input_from_live(hands, [f["t"] for f in frames], W, H, "right")
        return data, score.score_series(data)

    data, res = with_idle(3.0)
    assert data["cropped_s"][0] >= 2.5
    assert res["ok"] and res["readable"]["maxFreezeDuration_denoised"] < 1.0
    assert res["score10"] >= with_idle(0.0)[1]["score10"] - 1.0


def test_api_score_bout_en_bout(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    import server

    monkeypatch.setattr(server, "SESSIONS", tmp_path / "sessions.jsonl")
    client = TestClient(server.app)  # sans « with » : pas de téléchargement au démarrage

    body = {"session_id": "s123", "hand": "right", "width": W, "height": H,
            "frames": live_frames(freq=3.0, amp_start=50, amp_end=48),
            "context": {"moment": "pic_on", "last_dose": "08:00", "meal_last_hour": False}}
    r = client.post("/api/score", json=body)
    assert r.status_code == 200, r.text
    res = r.json()
    assert res["ok"], res
    assert 0 <= res["severity"] <= 4
    assert res["readable"]["num_peaks_denoised"] >= 9
    assert "features" not in res

    # mauvaise main demandée : aucune image retenue, test refusé proprement
    body["hand"] = "left"
    res = client.post("/api/score", json=body).json()
    assert res["ok"] is False and "main visible" in res["error"]

    # l'app web (Vite, autre port de localhost) peut appeler l'API ; un site extérieur, non
    pre = {"Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST"}
    assert client.options("/api/score", headers=pre).headers.get("access-control-allow-origin") == "http://localhost:5173"
    pre["Origin"] = "https://exemple.com"
    assert "access-control-allow-origin" not in client.options("/api/score", headers=pre).headers

    saved = client.get("/api/sessions").json()
    assert len(saved) == 2 and saved[0]["context"]["moment"] == "pic_on"
    assert {s["session_id"] for s in saved} == {"s123"} and {s["hand"] for s in saved} == {"right", "left"}
    assert saved[0]["score10"] is not None and saved[0]["factors"] is not None


def test_api_explain_texte_modele_puis_claude_via_la_passerelle(tmp_path, monkeypatch):
    """Lecture d'une séance : texte modèle sans clé, Claude via une passerelle LiteLLM factice, repli si elle échoue."""
    import json
    import threading
    from http.server import BaseHTTPRequestHandler, HTTPServer

    from fastapi.testclient import TestClient

    import server

    monkeypatch.setattr(server, "SESSIONS", tmp_path / "sessions.jsonl")
    monkeypatch.delenv("HACKATHON_AI_BASE_URL", raising=False)
    monkeypatch.delenv("HACKATHON_AI_KEY", raising=False)
    client = TestClient(server.app)

    def run(sid, freq, amp_start, amp_end):
        for hand, label in (("right", "Right"), ("left", "Left")):
            body = {"session_id": sid, "hand": hand, "width": W, "height": H,
                    "frames": live_frames(freq=freq, amp_start=amp_start, amp_end=amp_end, label=label),
                    "context": {"moment": "fin_de_dose", "last_dose": "08:00", "minutes_since_dose": 170}}
            assert client.post("/api/score", json=body).json()["ok"]

    run("s1", 4.0, 50, 49)   # séance normale
    run("s2", 2.0, 30, 12)   # séance ralentie, ouverture qui diminue

    assert client.post("/api/explain", json={"session_id": "inconnue"}).status_code == 404

    out = client.post("/api/explain", json={"session_id": "s2"}).json()
    assert out["source"] == "modele"
    assert "main droite" in out["text"] and "Par rapport à la séance de" in out["text"] and "baisse" in out["text"]

    seen = {}

    class Gateway(BaseHTTPRequestHandler):
        status = 200

        def do_POST(self):
            seen.update(path=self.path, key=self.headers.get("authorization"),
                        body=json.loads(self.rfile.read(int(self.headers["content-length"]))))
            self.send_response(self.status)
            self.send_header("content-type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({
                "id": "msg_test", "type": "message", "role": "assistant", "model": seen["body"]["model"],
                "content": [{"type": "text", "text": "Vos gestes sont plus lents."}],
                "stop_reason": "end_turn", "usage": {"input_tokens": 1, "output_tokens": 1}}).encode())

        def log_message(self, *a):
            pass

    gw = HTTPServer(("127.0.0.1", 0), Gateway)
    threading.Thread(target=gw.serve_forever, daemon=True).start()
    try:
        monkeypatch.setenv("HACKATHON_AI_BASE_URL", f"http://127.0.0.1:{gw.server_port}/")
        monkeypatch.setenv("HACKATHON_AI_KEY", "sk-test")
        monkeypatch.setenv("HACKATHON_AI_MODEL", "claude-test")
        out = client.post("/api/explain", json={"session_id": "s2"}).json()
        assert out == {"text": "Vos gestes sont plus lents.", "source": "claude", "model": "claude-test"}
        assert seen["path"] == "/v1/messages" and seen["key"] == "Bearer sk-test"
        assert seen["body"]["model"] == "claude-test" and "dose" in seen["body"]["system"]
        sent = json.loads(seen["body"]["messages"][0]["content"].split("\n", 1)[1])
        assert set(sent["mains"]) == {"main droite", "main gauche"}
        assert sent["seance_precedente"]["notes"]["main droite"] > sent["mains"]["main droite"]["note_sur_10"]
        assert sent["minutes_depuis_la_prise"] == 170

        Gateway.status = 500   # passerelle en panne : la page affiche quand même une lecture
        out = client.post("/api/explain", json={"session_id": "s2"}).json()
        assert out["source"] == "modele" and "InternalServerError" in out["error"] and out["text"]
    finally:
        gw.shutdown()


def test_synthese_deterministe_et_pause_allonge_la_seance():
    """Même graine = même signal ; la pause du milieu allonge bien la séance."""
    args = dict(freq=2.5, amp_start=45, amp_end=40, jitter=0.05, seed=7)
    a = score.synthetic(pause_s=1.0, **args)
    b = score.synthetic(pause_s=1.0, **args)
    c = score.synthetic(**args)
    assert np.array_equal(a["D_raw"], b["D_raw"]) and a["num_frames"] == b["num_frames"]
    assert a["duration"] == pytest.approx(a["num_frames"] / 30.0)
    assert a["duration"] > c["duration"] + 0.9


def test_api_health_repond_ok_pour_les_sondes():
    """GET /api/health : la sonde du load balancer vérifie que le serveur répond et que le modèle est chargé."""
    from fastapi.testclient import TestClient

    import server

    r = TestClient(server.app).get("/api/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "model_loaded": True}


def test_api_contexte_invalide_retourne_422_explicite(tmp_path, monkeypatch):
    """last_dose hors format HH:MM ou délai négatif : 422 avec un message clair, pas une erreur 500."""
    from fastapi.testclient import TestClient

    import server

    monkeypatch.setattr(server, "SESSIONS", tmp_path / "sessions.jsonl")
    client = TestClient(server.app)
    body = {"session_id": "s9", "hand": "right", "width": W, "height": H,
            "frames": live_frames(freq=3.0, amp_start=50, amp_end=48),
            "context": {"last_dose": "8h", "minutes_since_dose": -5}}
    r = client.post("/api/score", json=body)
    assert r.status_code == 422
    assert "HH:MM" in r.text and "positif" in r.text


def test_api_session_par_id_puis_404_si_inconnue(tmp_path, monkeypatch):
    """GET /api/sessions/{id} : ne renvoie que les tests de la séance ; 404 si elle n'existe pas."""
    from fastapi.testclient import TestClient

    import server

    monkeypatch.setattr(server, "SESSIONS", tmp_path / "sessions.jsonl")
    client = TestClient(server.app)
    assert client.get("/api/sessions/inconnue").status_code == 404
    body = {"session_id": "s7", "hand": "right", "width": W, "height": H,
            "frames": live_frames(freq=3.0, amp_start=50, amp_end=48), "context": {}}
    assert client.post("/api/score", json=body).json()["ok"]
    rows = client.get("/api/sessions/s7").json()
    assert len(rows) == 1 and rows[0]["session_id"] == "s7" and rows[0]["hand"] == "right"


def test_api_horodatages_non_croissants_retourne_422(tmp_path, monkeypatch):
    """Une horloge de caméra qui revient en arrière ne doit pas produire un signal faux : 422 explicite."""
    from fastapi.testclient import TestClient

    import server

    monkeypatch.setattr(server, "SESSIONS", tmp_path / "sessions.jsonl")
    client = TestClient(server.app)
    frames = live_frames(freq=3.0, amp_start=50, amp_end=48)
    frames[5]["t"] = frames[4]["t"] - 10  # l'horloge revient en arrière à l'image 5
    body = {"session_id": "s5", "hand": "right", "width": W, "height": H, "frames": frames, "context": {}}
    r = client.post("/api/score", json=body)
    assert r.status_code == 422 and "non croissants" in r.text


def test_api_delete_sessions_vide_tout_l_historique(tmp_path, monkeypatch):
    """DELETE /api/sessions (bouton « Effacer ») : supprime le fichier, l'historique repart de zéro, 404 derrière."""
    from fastapi.testclient import TestClient

    import server

    monkeypatch.setattr(server, "SESSIONS", tmp_path / "sessions.jsonl")
    client = TestClient(server.app)
    body = {"session_id": "s8", "hand": "right", "width": W, "height": H,
            "frames": live_frames(freq=3.0, amp_start=50, amp_end=48), "context": {}}
    assert client.post("/api/score", json=body).json()["ok"]
    assert len(client.get("/api/sessions").json()) == 1
    assert client.delete("/api/sessions").json() == {"ok": True}
    assert client.get("/api/sessions").json() == []
    assert client.get("/api/sessions/s8").status_code == 404
    assert client.delete("/api/sessions").json() == {"ok": True}  # idempotent même sans fichier


def test_api_zones_expose_seuils_libelles_et_texts_pour_la_page():
    """GET /api/zones : la jauge et la courbe du jour lisent les mêmes seuils que ceux qui notent le serveur."""
    from fastapi.testclient import TestClient

    import server

    r = TestClient(server.app).get("/api/zones")
    assert r.status_code == 200
    z = r.json()
    assert len(z["thresholds"]) == 4 and z["thresholds"] == sorted(z["thresholds"])
    assert z["labels"] == ["Normal", "Minime", "Léger", "Modéré", "Sévère"]
    assert len(z["texts"]) == 5 and all(isinstance(t, str) and t for t in z["texts"])
    # cohérence avec le calcul local : une note sévère tombe dans la dernière zone
    assert score.zone_of(3.3, z["thresholds"]) == 4


def test_api_sessions_complete_les_vieilles_seances_sans_zone_ni_note(tmp_path, monkeypatch):
    """GET /api/sessions : les tests enregistrés avant l'ajout des zones et de la note sur 10 sont complétés à la lecture."""
    import json
    from fastapi.testclient import TestClient

    import server

    path = tmp_path / "sessions.jsonl"
    monkeypatch.setattr(server, "SESSIONS", path)
    client = TestClient(server.app)
    body = {"session_id": "s6", "hand": "right", "width": W, "height": H,
            "frames": live_frames(freq=3.0, amp_start=50, amp_end=48), "context": {}}
    assert client.post("/api/score", json=body).json()["ok"]
    # on simule une vieille ligne : zone, libellé, note sur 10 et équivalent absents
    rows = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
    assert rows and "zone" in rows[0]
    for r in rows:
        for key in ("zone", "zone_label", "score10", "equivalent"):
            r.pop(key, None)
    path.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")
    out = client.get("/api/sessions").json()
    assert len(out) == 1
    r = out[0]
    assert r["zone"] == score.zone_of(r["severity"], score.zone_thresholds(score.load_model()))
    assert r["zone_label"] == score.ZONE_LABELS[r["zone"]]
    assert r["score10"] == score.score10(r["equivalent"])
def test_explain_facts_signe_ecart_mains_et_template():
    """facts() signe ecart_mains droite−gauche même si la ligne gauche arrive avant ; template() lit l'asymétrie."""
    import explain

    def row(hand, score10, ts, ctx=None, ok=True):
        return {"hand": hand, "ok": ok, "score10": score10, "zone_label": "Lent", "factors": ["Lenteur"],
                "readable": {}, "warnings": [], "timestamp": ts, "context": ctx}

    ctx = {"moment": "fin_de_dose", "last_dose": "08:00", "minutes_since_dose": 170, "meal_last_hour": False}
    # la main gauche a été testée AVANT la droite : l'ordre des lignes ne doit pas changer le signe
    rows = [row("left", 5.0, "2026-11-28T09:00:00", ctx), row("right", 8.0, "2026-11-28T09:05:00")]
    d = explain.facts(rows, None)
    assert d["ecart_mains"] == 3.0          # droite − gauche, positif = droite meilleure
    assert d["mains"]["main droite"]["note_sur_10"] == 8.0
    assert d["moment"] == "en fin de dose" and d["minutes_depuis_la_prise"] == 170
    t = explain.template(d)
    assert "main gauche" in t and "plus ralentie" in t and "3,0" in t
    assert "Moment de la journée : en fin de dose" in t and "170 min après la dernière prise" in t

    # une seule main valide : pas d'écart, pas de crash
    d1 = explain.facts([row("right", 9.0, "2026-11-28T10:00:00", ctx)], None)
    assert d1["ecart_mains"] is None
    assert "main droite" in explain.template(d1)

    # aucune main exploitable : message de repli explicite
    bad = row("right", None, "2026-11-28T10:00:00", ok=False)
    assert "Aucun test exploitable" in explain.template(explain.facts([bad], None))


def test_score_series_refuse_si_main_trop_rarement_vue_ou_trop_peu_de_tapotements():
    """Gardes-fours de score_series : main vue sur moins de 50 % des images, ou moins de 5 tapotements -> ok=False."""
    # main absente sur presque toute la séance
    data = score.synthetic(freq=3.0, amp_start=50, amp_end=48)
    D = np.array(data["D_raw"], dtype=float)
    D[: int(len(D) * 0.7)] = capture.NOT_FOUND
    res = score.score_series({**data, "D_raw": D})
    assert res["ok"] is False and "main visible sur" in res["error"] and "50%" in res["error"]

    # 6 tapotements seulement : la note est calculée mais un avertissement « 10 attendus » est émis
    res = score.score_series(score.synthetic(freq=3.0, amp_start=50, amp_end=48, taps=6))
    assert res["ok"] is True and any("seulement 6 tapotements détectés (10 attendus)" in w for w in res["warnings"])


def test_pick_hand_garde_la_plus_grande_des_deux_mains_de_meme_etiquette():
    """Deux mains portant l'étiquette visée (deux personnes) : on garde la plus grande, comme Rochester."""
    small = [[0.0, 0.0] for _ in range(21)]
    big = [[0.0, 0.0] for _ in range(21)]
    small[0], small[4] = [0.5, 0.5], [0.55, 0.5]     # poignet–pouce court
    big[0], big[4] = [0.5, 0.5], [0.9, 0.5]           # poignet–pouce long
    hands = [("Right", 0.95, small), ("Right", 0.99, big), ("Left", 0.99, small)]
    assert capture.pick_hand(hands, "Right") is big
    assert capture.pick_hand(hands, "Left") is small
    # confiance de latéralité <= 0,9 : la main est ignorée (seuil de Rochester)
    assert capture.pick_hand([("Right", 0.9, big)], "Right") is None
    assert capture.pick_hand([("Right", 0.89, big)], "Right") is None
    assert capture.pick_hand([], "Right") is None


def test_series_from_frames_marque_not_found_quand_la_main_est_absente():
    """Une image sans la main visée (ou angle dégénéré) produit NOT_FOUND, pas un crash."""
    good = [[0.5, 0.5] for _ in range(21)]
    good[0], good[1], good[4], good[8] = [0.5, 0.5], [0.45, 0.48], [0.5, 0.3], [0.7, 0.5]
    degenere = [[0.5, 0.5] for _ in range(21)]  # tous les repères au même pixel : vecteur nul
    frames = [[("Right", 0.98, good)], [], [("Right", 0.98, degenere)], [("Left", 0.98, good)]]
    D, wrists = capture.series_from_frames(frames, "Right", W, H)
    assert D[0] == pytest.approx(90.0, abs=0.5) and D[1] == capture.NOT_FOUND
    assert D[2] == capture.NOT_FOUND and D[3] == capture.NOT_FOUND  # mauvaise étiquette
    assert wrists[1] == (capture.NOT_FOUND, capture.NOT_FOUND) and wrists[0][0] > 0


def test_out_of_range_signale_les_mesures_hors_plage_entrainement():
    """out_of_range marque une mesure hors [1 %, 99 %] du jeu d'entraînement, et seulement celles-là."""
    bundle = score.load_model()
    features = {name: float(bundle["train_stats"][name]["50%"]) for name in bundle["features"]}
    assert score.out_of_range(features, bundle) == []  # valeurs médianes : rien à signaler
    features[bundle["features"][0]] = float(bundle["train_stats"][bundle["features"][0]]["99%"]) * 10
    features[bundle["features"][1]] = float("nan")
    flagged = score.out_of_range(features, bundle)
    assert {f["feature"] for f in flagged} == set(bundle["features"][:2])
    assert all(set(f) == {"feature", "value", "p1", "p99"} for f in flagged)


def test_explain_signale_rythme_lent_et_baisse_d_ouverture():
    """explain() cite les facteurs qui tirent la note vers le bas, du plus marqué au moins marqué."""
    lent = score.score_series(score.synthetic(freq=1.2, amp_start=30, amp_end=8, jitter=0.25, pause_s=1.0))
    assert lent["ok"]
    facteurs = " | ".join(lent["factors"])
    assert "Rythme lent" in facteurs and "Ouverture réduite" in facteurs
    assert "baisse" in facteurs.lower() or "diminue" in facteurs.lower()  # décrément 1re -> 2e moitié
    assert "Pauses" in facteurs  # arrêt au milieu de la séance
    # le premier facteur cité est le plus marqué (tri par écart relatif décroissant)
    ref = score.healthy_reference()
    freq = lent["readable"]["frequency_median_denoised"]
    speed = lent["readable"]["speed_median_denoised"]
    assert freq < 0.65 * ref["freq"] and speed < 0.55 * ref["speed"]
    assert lent["factors"][0].startswith("Doigts lents")  # écart relatif plus grand que le rythme
    sain = score.score_series(score.synthetic(freq=3.5, amp_start=55, amp_end=55))
    assert sain["factors"] == []  # geste de référence : aucun facteur à signaler


def test_api_sessions_ignore_une_ligne_json_corrompue_et_404_liste_les_connues(tmp_path, monkeypatch):
    """Une écriture interrompue laisse parfois une ligne JSON illisible : elle est ignorée, pas de 500 ;
    le 404 de /api/sessions/{id} dit quelles séances sont connues pour déboguer."""
    from fastapi.testclient import TestClient

    import server

    path = tmp_path / "sessions.jsonl"
    monkeypatch.setattr(server, "SESSIONS", path)
    client = TestClient(server.app)
    body = {"session_id": "s10", "hand": "right", "width": W, "height": H,
            "frames": live_frames(freq=3.0, amp_start=50, amp_end=48), "context": {}}
    assert client.post("/api/score", json=body).json()["ok"]
    with path.open("a", encoding="utf-8") as f:
        f.write('{"session_id": "tronquee", "hand": "r')  # ligne coupée en pleine écriture
    rows = client.get("/api/sessions").json()
    assert len(rows) == 1 and rows[0]["session_id"] == "s10"          # la ligne corrompue est sautée
    r = client.get("/api/sessions/inconnue")
    assert r.status_code == 404 and "s10" in r.text and "inconnue" in r.text
    assert client.post("/api/explain", json={"session_id": "inconnue"}).status_code == 404


def test_api_score_refuse_tôt_les_payloads_absurdes_422(tmp_path, monkeypatch):
    """Plafonds de /api/score : moins de 30 images, largeur > 16384 px, 3 mains dans une image ou repère 3D
    -> 422 de validation avant tout calcul."""
    from fastapi.testclient import TestClient

    import server

    monkeypatch.setattr(server, "SESSIONS", tmp_path / "sessions.jsonl")
    client = TestClient(server.app)
    frames = live_frames(freq=3.0, amp_start=50, amp_end=48)
    base = {"session_id": "s11", "hand": "right", "width": W, "height": H, "frames": frames, "context": {}}

    r = client.post("/api/score", json={**base, "frames": frames[:29]})
    assert r.status_code == 422  # min_length=30
    r = client.post("/api/score", json={**base, "width": 16385})
    assert r.status_code == 422  # aucune webcam ne dépasse 16384 px
    trop = [dict(f, hands=f["hands"] * 3) for f in frames]  # 3 mains : le détecteur JS est à numHands 2
    assert client.post("/api/score", json={**base, "frames": trop}).status_code == 422
    xyz = [dict(f, hands=[dict(h, points=[p + [0.0] for p in h["points"]]) for h in f["hands"]]) for f in frames]
    r = client.post("/api/score", json={**base, "frames": xyz})
    assert r.status_code == 422 and "2 coordonnées" in r.text  # repère [x, y, z] brut
    # un horodatage NaN est refusé dès la validation du modèle (allow_inf_nan=False)
    with pytest.raises(Exception):
        server.Frame(t=float("nan"), hands=[])
def test_crop_idle_rogne_aussi_apres_le_dernier_tapotement_et_trou_non_interpole():
    """Le temps immobile APRÈS le dernier tapotement est rogné comme celui d'avant (sinon : faux « long arrêt ») ;
    un trou de plus de 0,12 s entre deux images valides n'est jamais interpolé : -1, comme une main absente."""
    frames = live_frames(freq=3.5, amp_start=50, amp_end=48)
    first = next(i for i, f in enumerate(frames) if f["hands"])
    # 4 s de main visible mais immobile (doigts fermés) après la fin du geste, comme en direct
    idle = [{"t": frames[-1]["t"] + (k + 1) * 33.3, "hands": frames[first]["hands"]} for k in range(120)]
    frames = frames + idle
    hands = [[(h["label"], h["score"], [tuple(p) for p in h["points"]]) for h in f["hands"]] for f in frames]
    data = capture.rochester_input_from_live(hands, [f["t"] for f in frames], W, H, "right")
    assert data["cropped_s"][1] >= 2.5  # ~4 s rognées à la fin, pas comptées dans la séance
    res = score.score_series(data)
    assert res["ok"] and res["readable"]["maxFreezeDuration_denoised"] < 1.0

    # trou de 0,5 s au milieu de la séance (perte de suivi caméra) : aucune valeur inventée à travers
    frames2 = live_frames(freq=3.0, amp_start=50, amp_end=48)
    gap = next(i for i, f in enumerate(frames2) if f["hands"]) + 20
    for f in frames2[gap:]:
        f["t"] += 500.0
    hands2 = [[(h["label"], h["score"], [tuple(p) for p in h["points"]]) for h in f["hands"]] for f in frames2]
    data2 = capture.rochester_input_from_live(hands2, [f["t"] for f in frames2], W, H, "right")
    assert (data2["D_raw"] == capture.NOT_FOUND).sum() >= 10  # ~0,5 s de -1 au lieu d'une interpolation


def test_equivalent_borne_aux_reperes_et_zone_pile_sur_le_seuil_dessus():
    """equivalent() est bornée à [0, 4] même hors des repères neurologues ; une note pile sur un seuil tombe
    dans la zone du dessus ; score10 décroît de 10 à 0 ; sans repères (vieux modèle), on retombe sur l'arrondi."""
    bundle = score.load_model()
    med = [bundle["cv_by_rating"][k]["median"] for k in range(5)]
    assert score.equivalent(-5.0, bundle) == 0.0 and score.equivalent(99.0, bundle) == 4.0
    assert score.equivalent(med[0], bundle) == 0.0 and score.equivalent(med[-1], bundle) == 4.0
    th = score.zone_thresholds(bundle)
    for i, s in enumerate(th):
        assert score.zone_of(s, th) == i + 1            # pile sur le seuil -> zone au-dessus
        assert score.zone_of(s - 1e-6, th) == i
    assert [score.score10(e) for e in (0.0, 1.0, 2.0, 3.0, 4.0)] == [10.0, 7.5, 5.0, 2.5, 0.0]
    s10 = [score.score10(score.equivalent(e, bundle)) for e in np.linspace(0, 4, 41)]
    assert all(a >= b for a, b in zip(s10, s10[1:]))     # monotone décroissante, jamais de surprise à l'affichage
    # ancien modèle sans repères de validation croisée : equivalent = indice borné, seuils = arrondi classique
    assert score.equivalent(2.7, {}) == 2.7 and score.zone_thresholds({}) == [0.5, 1.5, 2.5, 3.5]


def test_api_sessions_filtres_hand_ok_limit(tmp_path, monkeypatch):
    """GET /api/sessions?hand=&ok=&limit= filtre l'historique (422 si hand inconnu ou limit < 1)."""
    from fastapi.testclient import TestClient

    import server

    monkeypatch.setattr(server, "SESSIONS", tmp_path / "sessions.jsonl")
    client = TestClient(server.app)
    for sid, hand, label in (("s1", "right", "Right"), ("s1", "left", "Left"), ("s2", "right", "Right")):
        body = {"session_id": sid, "hand": hand, "width": W, "height": H,
                "frames": live_frames(freq=3.0, amp_start=50, amp_end=48, label=label), "context": {}}
        assert client.post("/api/score", json=body).json()["ok"]
    # test refusé (mauvaise main demandée) : présent dans l'historique mais ok=False
    body = {"session_id": "s2", "hand": "left", "width": W, "height": H,
            "frames": live_frames(freq=3.0, amp_start=50, amp_end=48, label="Right"), "context": {}}
    assert client.post("/api/score", json=body).json()["ok"] is False

    assert len(client.get("/api/sessions").json()) == 4
    assert {r["hand"] for r in client.get("/api/sessions?hand=left").json()} == {"left"}
    assert len(client.get("/api/sessions?ok=true").json()) == 3
    assert len(client.get("/api/sessions?ok=false").json()) == 1
    assert len(client.get("/api/sessions?limit=2").json()) == 2
    assert client.get("/api/sessions?hand=droite").status_code == 422
    assert client.get("/api/sessions?limit=0").status_code == 422


def test_api_stats_agrege_l_historique(tmp_path, monkeypatch):
    """GET /api/stats : tests totaux/ok, nb de séances, moyenne/min/max de la note sur 10, répartition par zone (libellés)."""
    from fastapi.testclient import TestClient

    import server

    monkeypatch.setattr(server, "SESSIONS", tmp_path / "sessions.jsonl")
    client = TestClient(server.app)
    for sid, hand, label in (("s1", "right", "Right"), ("s1", "left", "Left"), ("s2", "right", "Right")):
        body = {"session_id": sid, "hand": hand, "width": W, "height": H,
                "frames": live_frames(freq=3.0, amp_start=50, amp_end=48, label=label), "context": {}}
        assert client.post("/api/score", json=body).json()["ok"]
    rows = client.get("/api/sessions").json()
    st = client.get("/api/stats").json()
    assert st["tests_total"] == 3 and st["tests_ok"] == 3 and st["seances"] == 2
    notes = [r["score10"] for r in rows if r["ok"]]
    assert st["score10_moyenne"] == round(sum(notes) / len(notes), 2)
    assert st["score10_min"] == min(notes) and st["score10_max"] == max(notes)
    assert sum(st["zones"].values()) == 3 and all(label in score.ZONE_LABELS for label in st["zones"])


def test_api_sessions_summary_et_delete_d_une_seule_seance(tmp_path, monkeypatch):
    """GET /api/sessions/summary : une ligne par séance, les deux mains agrégées, pire zone comprise ;
    DELETE /api/sessions/{id} ne supprime que cette séance (ligne corrompue conservée), 404 listant les connues."""
    from fastapi.testclient import TestClient

    import server

    path = tmp_path / "sessions.jsonl"
    monkeypatch.setattr(server, "SESSIONS", path)
    client = TestClient(server.app)
    for sid, hand, label in (("s1", "right", "Right"), ("s1", "left", "Left"), ("s2", "right", "Right")):
        body = {"session_id": sid, "hand": hand, "width": W, "height": H,
                "frames": live_frames(freq=3.0, amp_start=50, amp_end=48, label=label), "context": {}}
        assert client.post("/api/score", json=body).json()["ok"]

    summ = client.get("/api/sessions/summary").json()
    assert [s["id"] for s in summ] == ["s1", "s2"]
    assert set(summ[0]["hands"]) == {"right", "left"}
    assert summ[0]["worst_zone"] == max(h["zone"] for h in summ[0]["hands"].values())
    assert set(summ[1]["hands"]) == {"right"}

    with path.open("a", encoding="utf-8") as f:
        f.write('{"session_id": "tronquee"')  # écriture interrompue : conservée telle quelle au DELETE
    r = client.delete("/api/sessions/s1")
    assert r.status_code == 200 and r.json()["tests_supprimes"] == 2
    assert [s["id"] for s in client.get("/api/sessions/summary").json()] == ["s2"]
    assert "tronquee" in path.read_text(encoding="utf-8")
    r = client.delete("/api/sessions/s1")
    assert r.status_code == 404 and "s2" in r.text and "s1" in r.text


def test_api_config_expose_les_limites_reelles_du_schema_pydantic():
    """GET /api/config : la page lit les bornes réelles de validation (schéma Pydantic, source unique) +
    les moments connus d'explain — pas de valeurs recopiées en dur qui dériveraient."""
    from fastapi.testclient import TestClient

    import explain
    import server

    c = TestClient(server.app).get("/api/config").json()
    assert c["moments"] == dict(explain.MOMENTS) and len(c["moments"]) == 5
    assert c["last_dose_format"] == "HH:MM"
    schema = server.ScoreRequest.model_json_schema()["properties"]
    assert c["frames_min"] == schema["frames"].get("minItems") == 30
    assert c["frames_max"] == schema["frames"].get("maxItems") == 20000
    assert c["largeur_max_px"] == schema["width"].get("maximum") == 16384
    assert c["hauteur_max_px"] == schema["height"].get("maximum") == 16384
    assert c["mains_max_par_image"] == server.Frame.model_json_schema()["properties"]["hands"].get("maxItems") == 2


def test_api_ask_refuse_proprement_sans_cle_puis_chioche_la_passerelle(tmp_path, monkeypatch):
    """GET /api/ask : 500 explicite si HACKATHON_AI_* absent ; sinon forward à la passerelle
    (/v1/messages, en-tête x-api-key, question recopiée) et renvoie {"answer": ...}."""
    import json
    import threading
    from http.server import BaseHTTPRequestHandler, HTTPServer

    from fastapi.testclient import TestClient

    import server

    monkeypatch.delenv("HACKATHON_AI_BASE_URL", raising=False)
    monkeypatch.delenv("HACKATHON_AI_KEY", raising=False)
    client = TestClient(server.app)
    r = client.get("/api/ask", params={"q": "bonjour"})
    assert r.status_code == 500 and "HACKATHON_AI" in r.text

    seen = {}

    class Gateway(BaseHTTPRequestHandler):
        def do_POST(self):
            seen.update(path=self.path, key=self.headers.get("x-api-key"), version=self.headers.get("anthropic-version"),
                        body=json.loads(self.rfile.read(int(self.headers["content-length"]))))
            self.send_response(200)
            self.send_header("content-type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"content": [{"type": "text", "text": "Bonjour !"}]}).encode())

        def log_message(self, *a):
            pass

    gw = HTTPServer(("127.0.0.1", 0), Gateway)
    threading.Thread(target=gw.serve_forever, daemon=True).start()
    try:
        monkeypatch.setenv("HACKATHON_AI_BASE_URL", f"http://127.0.0.1:{gw.server_port}")
        monkeypatch.setenv("HACKATHON_AI_KEY", "sk-ask")
        out = client.get("/api/ask", params={"q": "Dis bonjour"}).json()
        assert out == {"answer": "Bonjour !"}
        assert seen["path"] == "/v1/messages" and seen["key"] == "sk-ask" and seen["version"] == "2023-06-01"
        assert seen["body"]["messages"][0]["content"] == "Dis bonjour" and seen["body"]["model"] == "claude-sonnet"
    finally:
        gw.shutdown()


def test_api_score_champ_previous_derniere_note_ok_de_la_meme_main(tmp_path, monkeypatch):
    """La réponse de /api/score porte « previous » : dernière note ok de la même main lors d'une séance
    ANTÉRIEURE (None sinon) — la page s'en sert pour dire si le test progresse ou recule."""
    from fastapi.testclient import TestClient

    import server

    monkeypatch.setattr(server, "SESSIONS", tmp_path / "sessions.jsonl")
    client = TestClient(server.app)

    def post(sid, hand, label):
        body = {"session_id": sid, "hand": hand, "width": W, "height": H,
                "frames": live_frames(freq=3.0, amp_start=50, amp_end=48, label=label), "context": {}}
        r = client.post("/api/score", json=body)
        assert r.status_code == 200, r.text
        return r.json()

    r1 = post("s1", "right", "Right")
    assert r1["previous"] is None                      # aucun historique
    r2 = post("s2", "right", "Right")
    assert r2["previous"]["score10"] == r1["score10"]  # même main, séance antérieure
    assert r2["previous"]["timestamp"] == r1["timestamp"]
    # un test refusé (ok=False) ne devient jamais « previous » : s3 left avec mauvaise étiquette
    bad = post("s3", "left", "Right")
    assert bad["ok"] is False
    r3 = post("s4", "left", "Left")
    assert r3["previous"] is None                      # le test refusé de s3 est ignoré
    r4 = post("s5", "left", "Left")
    assert r4["previous"]["score10"] == r3["score10"]  # main gauche : s4 retenu cette fois
    # la séance en cours est exclue : re-tester dans s2 ne renvoie pas son propre résultat
    r5 = post("s2", "right", "Right")
    assert r5["previous"]["score10"] == r1["score10"]  # retombe sur s1, pas sur s2


def test_api_score_mirrored_et_labels_seen(tmp_path, monkeypatch):
    """mirrored=true inverse la latéralité visée (selfie caméra frontale) : des repères « Left » notés
    hand=right sont retenus ; labels_seen compte les étiquettes vues au-dessus du seuil de confiance."""
    from fastapi.testclient import TestClient

    import capture
    import server

    monkeypatch.setattr(server, "SESSIONS", tmp_path / "sessions.jsonl")
    client = TestClient(server.app)

    def post(hand, label, mirrored=False):
        body = {"session_id": "s12", "hand": hand, "mirrored": mirrored, "width": W, "height": H,
                "frames": live_frames(freq=3.0, amp_start=50, amp_end=48, label=label), "context": {}}
        r = client.post("/api/score", json=body)
        assert r.status_code == 200, r.text
        return r.json()

    # sans mirrored, des repères « Left » pour hand=right -> aucune image retenue
    assert post("right", "Left")["ok"] is False
    # avec mirrored=true, la cible devient « Left » : le test passe
    res = post("right", "Left", mirrored=True)
    assert res["ok"] and res["score10"] is not None
    # labels_seen reflète les étiquettes réellement vues (seuil de confiance Rochester)
    n_visible = sum(1 for f in live_frames(freq=3.0, amp_start=50, amp_end=48, label="Left") if f["hands"])
    assert res["labels_seen"] == {"Left": n_visible, "Right": 0}
    assert capture.HANDEDNESS_MIN_SCORE == 0.9


def test_api_stats_summary_et_explain_sur_historique_vide(tmp_path, monkeypatch):
    """Historique vide (fichier absent) : /api/stats renvoie des totaux à 0 et des notes à None (pas de
    crash sur une moyenne vide), /api/sessions/summary renvoie [], /api/explain renvoie 404 propre."""
    from fastapi.testclient import TestClient

    import server

    monkeypatch.setattr(server, "SESSIONS", tmp_path / "sessions.jsonl")
    client = TestClient(server.app)
    assert not (tmp_path / "sessions.jsonl").exists()

    st = client.get("/api/stats").json()
    assert st == {"tests_total": 0, "tests_ok": 0, "seances": 0,
                  "score10_moyenne": None, "score10_min": None, "score10_max": None, "zones": {}}
    assert client.get("/api/sessions/summary").json() == []
    r = client.post("/api/explain", json={"session_id": "s1"})
    assert r.status_code == 404 and "aucune séance enregistrée" in r.text
