"""Régénère le modèle de sévérité du finger tapping de l'étude de Rochester.

Islam et al., npj Digital Medicine 6:156 (2023). Code amont : rochester/model_training.py.

On reprend leur recette à l'identique :
  - données : rochester/severity_dataset_dropped_correlated_columns.csv (489 vidéos notées par 3 neurologues) ;
  - sélection des 22 meilleures mesures par BoostRFE (base LightGBM), sur tout le jeu, comme dans leur script ;
  - StandardScaler puis LGBMRegressor(n_estimators=611, learning_rate=0.01313, max_depth=3, subsample=0.8,
    random_state=42), leurs valeurs par défaut, qui correspondent au meilleur modèle de l'article.

Le script vérifie d'abord qu'on retrouve leurs performances en validation croisée « un patient laissé de côté »
(article, tableau 3 : MAE 0,5802, Pearson 0,6563), puis entraîne le modèle final sur les 489 vidéos et le sauvegarde.

    python model/train.py
"""
import json
import platform
import sys
import warnings
from datetime import datetime
from pathlib import Path

import joblib
import lightgbm
import numpy as np
import pandas as pd
import scipy.stats as stats
import sklearn
from lightgbm import LGBMRegressor
from sklearn.metrics import accuracy_score, mean_absolute_error, mean_squared_error
from sklearn.model_selection import LeaveOneGroupOut
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

warnings.filterwarnings("ignore", category=UserWarning)  # pkg_resources, noms de colonnes LightGBM

HERE = Path(__file__).resolve().parent
DATA = HERE / "rochester" / "severity_dataset_dropped_correlated_columns.csv"
ARTIFACTS = HERE / "artifacts"
MODEL_PATH = ARTIFACTS / "severity_model.joblib"
UPSTREAM_COMMIT = "5889255748fe87838428f1cba25481018740f94e"  # github.com/ROC-HCI/finger-tapping-severity

# Hyperparamètres par défaut de rochester/model_training.py
N_FEATURES = 22
LGBM_PARAMS = dict(n_estimators=611, learning_rate=0.01313, max_depth=3, subsample=0.8, random_state=42)
PAPER = {"mae": 0.5802, "pearsonr": 0.6563}


def load():
    """Copie de load() dans model_training.py : mesures, note de référence, identifiant patient."""
    df = pd.read_csv(DATA)
    features = df.loc[:, "wrist_mvmnt_x_median":"acceleration_min_trimmed"]
    labels = df["Rating"]

    def parse(name: str):
        if name.startswith("NIH"):
            [ID, *_] = name.split("-")
        else:
            [*_, ID, _, _] = name.split("-")
        return ID

    return features, labels, df.filename.apply(parse)


def select(features, labels):
    """Copie de select() avec selector=BoostRFE, selector_base=LGBM, n=22."""
    from shaphypetune import BoostRFE  # import tardif : hyperopt affiche des avertissements

    selector = BoostRFE(LGBMRegressor(verbose=-1), verbose=0)
    selector.fit(features, labels)
    return list(features.columns[selector.ranking_.argsort()][:N_FEATURES])


def regressor():
    return make_pipeline(StandardScaler(), LGBMRegressor(**LGBM_PARAMS, verbose=-1))


def metrics(preds, labels):
    preds, labels = np.asarray(preds), np.asarray(labels)
    return {
        "mae": mean_absolute_error(labels, preds),
        "mse": mean_squared_error(labels, preds),
        "pearsonr": stats.pearsonr(labels, preds)[0],
        "spearmanr": stats.spearmanr(labels, preds)[0],
        "kendalltau": stats.kendalltau(labels, preds)[0],
        "accuracy": accuracy_score(np.round(labels), np.clip(np.round(preds), 0, 4)),
    }


def cross_validate(X, y, ids):
    """Validation croisée « un patient laissé de côté », comme dans l'article."""
    preds = np.zeros(len(y))
    for train, test in LeaveOneGroupOut().split(X, groups=ids):
        model = regressor().fit(X.iloc[train], y.iloc[train])
        preds[test] = model.predict(X.iloc[test])
    return preds


def main():
    features, labels, ids = load()
    print(f"Données : {len(labels)} vidéos, {ids.nunique()} participants, {features.shape[1]} mesures")

    selected = select(features, labels)
    print(f"{N_FEATURES} mesures retenues par BoostRFE :", ", ".join(selected))
    X = features[selected]

    print("Validation croisée en cours (un patient laissé de côté)…")
    cv_preds = cross_validate(X, labels, ids)
    cv = metrics(cv_preds, labels)
    print(f"  MAE      {cv['mae']:.4f}  (article : {PAPER['mae']})")
    print(f"  Pearson  {cv['pearsonr']:.4f}  (article : {PAPER['pearsonr']})")
    print(f"  Spearman {cv['spearmanr']:.4f}   exactitude après arrondi {cv['accuracy']:.1%}")

    # Repères d'interprétation : le modèle tasse l'échelle (un sujet noté 0 obtient souvent ~0,7, un noté 3 ~2,1).
    by_rating = pd.DataFrame({"rating": labels, "pred": cv_preds}).groupby("rating")["pred"]
    cv_by_rating = {int(k): {"n": int(g.size), "median": round(float(g.median()), 2),
                             "q25": round(float(g.quantile(0.25)), 2), "q75": round(float(g.quantile(0.75)), 2)}
                    for k, g in by_rating}
    print("  Note prédite médiane selon la note des neurologues :",
          ", ".join(f"{k} → {v['median']}" for k, v in cv_by_rating.items()))

    final = regressor().fit(X, labels)
    train_stats = features.describe(percentiles=[0.01, 0.05, 0.5, 0.95, 0.99]).to_dict()

    ARTIFACTS.mkdir(exist_ok=True)
    bundle = {
        "pipeline": final,
        "features": selected,               # mesures attendues par le modèle, dans l'ordre
        "all_features": list(features.columns),
        "train_stats": train_stats,          # pour repérer une vidéo hors du domaine d'entraînement
        "cv_metrics": cv,
        "cv_by_rating": cv_by_rating,        # note prédite (validation croisée) selon la note des neurologues
        "meta": {
            "source": f"github.com/ROC-HCI/finger-tapping-severity@{UPSTREAM_COMMIT}",
            "paper": "Islam et al., npj Digital Medicine 6:156 (2023), doi:10.1038/s41746-023-00905-9",
            "lgbm_params": LGBM_PARAMS,
            "trained_at": datetime.now().isoformat(timespec="seconds"),
            "versions": {"python": platform.python_version(), "lightgbm": lightgbm.__version__,
                         "scikit-learn": sklearn.__version__, "numpy": np.__version__},
        },
    }
    joblib.dump(bundle, MODEL_PATH)
    (ARTIFACTS / "severity_model.json").write_text(json.dumps(
        {k: bundle[k] for k in ("features", "cv_metrics", "cv_by_rating", "meta")}, indent=2, ensure_ascii=False,
        default=float),
        encoding="utf-8")
    print(f"Modèle final ({len(labels)} vidéos) sauvegardé : {MODEL_PATH.relative_to(HERE.parent)}")


if __name__ == "__main__":
    sys.exit(main())
