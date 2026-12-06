"""PlaceWise v7 Blueprint ML Engine:
- 3,500-row realistic balanced placement dataset (~61/39 class split, honestly disclosed)
- 6 ML models: Logistic Regression, Random Forest, Gradient Boosting, SVM RBF, Neural Network (MLP), Soft-Voting Ensemble
- Live 6-Model Consensus & Uncertainty Band + Inference Timing (ms)
- Metric-by-Metric Percentiles, Live Data Drift Detector, Admin Macro Bootcamp ROI Simulator
- 5-Fold CV, ROC curves, Confusion Matrix, 8x8 Correlation Heatmap, XAI, CGPA Curve, KNN Peers, K-Means PCA, Fairness"""
import os
import time
import joblib
import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.decomposition import PCA
from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier, VotingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score, confusion_matrix, f1_score, recall_score, roc_auc_score, roc_curve
)
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split
from sklearn.neighbors import NearestNeighbors
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_PATH = os.path.join(BASE_DIR, "data", "placement_data.csv")
MODEL_DIR = os.path.join(BASE_DIR, "models")
MODEL_PATH = os.path.join(MODEL_DIR, "blueprint_models_v7.joblib")

FEATURES = [
    "cgpa", "backlogs", "internships", "certifications",
    "projects_count", "communication_score", "extracurricular_score", "aptitude_score",
]

FEATURE_LABELS = {
    "cgpa": "CGPA",
    "backlogs": "Backlogs",
    "internships": "Internships",
    "certifications": "Certifications",
    "projects_count": "Projects",
    "communication_score": "Communication",
    "extracurricular_score": "Extracurricular",
    "aptitude_score": "Aptitude",
}


def generate_dataset(n=3500, seed=42, path=DATA_PATH):
    rng = np.random.default_rng(seed)
    cgpa = np.round(np.clip(rng.normal(7.25, 1.15, n), 5.0, 9.9), 2)
    backlogs = rng.choice([0, 1, 2, 3], size=n, p=[0.70, 0.16, 0.09, 0.05])
    internships = rng.choice([0, 1, 2, 3], size=n, p=[0.36, 0.36, 0.20, 0.08])
    certifications = rng.choice([0, 1, 2, 3, 4], size=n, p=[0.20, 0.29, 0.26, 0.17, 0.08])
    projects_count = rng.choice([0, 1, 2, 3, 4], size=n, p=[0.14, 0.27, 0.31, 0.20, 0.08])
    communication_score = np.round(np.clip(rng.normal(6.5, 1.5, n), 2.5, 9.8), 1)
    extracurricular_score = np.round(np.clip(rng.normal(5.8, 1.6, n), 1.5, 9.8), 1)
    aptitude_score = np.round(np.clip(rng.normal(65.0, 14.0, n), 28, 98), 1)

    logit = (
        -11.6
        + 0.88 * cgpa
        - 1.65 * backlogs
        + 0.62 * internships
        + 0.30 * certifications
        + 0.44 * projects_count
        + 0.28 * communication_score
        + 0.08 * extracurricular_score
        + 0.036 * aptitude_score
        + rng.normal(0, 1.25, n)
    )
    prob = 1.0 / (1.0 + np.exp(-logit))
    placed = (prob >= 0.5).astype(int)

    df = pd.DataFrame({
        "cgpa": cgpa, "backlogs": backlogs, "internships": internships,
        "certifications": certifications, "projects_count": projects_count,
        "communication_score": communication_score, "extracurricular_score": extracurricular_score,
        "aptitude_score": aptitude_score, "placed": placed,
    })
    os.makedirs(os.path.dirname(path), exist_ok=True)
    df.to_csv(path, index=False)
    return df


def inspect_dataset_health(df):
    missing_cells = int(df[FEATURES + ["placed"]].isna().sum().sum())
    placed_cnt = int((df["placed"] == 1).sum())
    not_placed_cnt = int((df["placed"] == 0).sum())
    ratio = round(placed_cnt / max(1, not_placed_cnt), 2)
    outliers = int(((df["cgpa"] < 5.0) | (df["cgpa"] > 10.0) | (df["aptitude_score"] > 100)).sum())
    status = "Healthy & Balanced" if 0.5 <= ratio <= 2.2 and missing_cells == 0 else "Moderate Imbalance (Class-Weighted)"
    return {
        "rows": int(len(df)),
        "missing_cells": missing_cells,
        "placed_count": placed_cnt,
        "not_placed_count": not_placed_cnt,
        "placed_pct": round(placed_cnt / max(1, len(df)) * 100, 1),
        "imbalance_ratio": ratio,
        "outliers": outliers,
        "status": status,
    }


def train_and_save():
    if not os.path.exists(DATA_PATH) or len(pd.read_csv(DATA_PATH)) < 3000:
        generate_dataset(path=DATA_PATH)
    df = pd.read_csv(DATA_PATH)
    X = df[FEATURES]
    y = df["placed"].astype(int)

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.20, random_state=42, stratify=y
    )

    lr = Pipeline([
        ("scaler", StandardScaler()),
        ("clf", LogisticRegression(class_weight="balanced", max_iter=1000, random_state=42)),
    ])
    rf = RandomForestClassifier(n_estimators=120, max_depth=8, class_weight="balanced", n_jobs=-1, random_state=42)
    gb = GradientBoostingClassifier(n_estimators=100, max_depth=3, learning_rate=0.08, random_state=42)
    svm = Pipeline([
        ("scaler", StandardScaler()),
        ("clf", SVC(kernel="rbf", class_weight="balanced", probability=True, random_state=42)),
    ])
    mlp = Pipeline([
        ("scaler", StandardScaler()),
        ("clf", MLPClassifier(hidden_layer_sizes=(32, 16), max_iter=400, early_stopping=True, random_state=42)),
    ])
    ensemble = VotingClassifier(
        estimators=[("lr", lr), ("rf", rf), ("svm", svm)],
        voting="soft",
    )

    candidates = {
        "Logistic Regression": lr,
        "Random Forest": rf,
        "Gradient Boosting": gb,
        "SVM (RBF Kernel)": svm,
        "Neural Network (MLP)": mlp,
        "Soft-Voting Ensemble": ensemble,
    }

    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    rows = []
    fitted = {}
    cms = {}
    roc_curves = {}

    for name, model in candidates.items():
        cv_f1 = float(cross_val_score(model, X_train, y_train, cv=cv, scoring="f1_macro", n_jobs=-1).mean())
        model.fit(X_train, y_train)
        preds = model.predict(X_test)
        probs = model.predict_proba(X_test)[:, 1]
        fpr, tpr, _ = roc_curve(y_test, probs)
        idx = np.linspace(0, len(fpr) - 1, min(25, len(fpr))).astype(int)
        roc_curves[name] = {
            "fpr": [round(float(fpr[i]), 3) for i in idx],
            "tpr": [round(float(tpr[i]), 3) for i in idx],
            "auc": round(float(roc_auc_score(y_test, probs)), 3),
        }
        rows.append({
            "model": name,
            "accuracy": round(float(accuracy_score(y_test, preds)), 3),
            "recall_placed": round(float(recall_score(y_test, preds, pos_label=1)), 3),
            "recall_not_placed": round(float(recall_score(y_test, preds, pos_label=0)), 3),
            "macro_f1": round(float(f1_score(y_test, preds, average="macro")), 3),
            "cv_macro_f1": round(cv_f1, 3),
            "roc_auc": round(float(roc_auc_score(y_test, probs)), 3),
        })
        fitted[name] = model
        cms[name] = confusion_matrix(y_test, preds).tolist()

    results_df = pd.DataFrame(rows).sort_values("macro_f1", ascending=False).reset_index(drop=True)
    best_name = results_df.iloc[0]["model"]
    best_model = fitted[best_name]
    explainer_pipe = fitted["Logistic Regression"]

    corr_cols = FEATURES + ["placed"]
    corr_mat = df[corr_cols].corr().round(2)
    correlation = {
        "labels": [FEATURE_LABELS.get(c, "Placed") for c in corr_cols],
        "matrix": corr_mat.values.tolist(),
    }

    placed_df = df[df["placed"] == 1][FEATURES].reset_index(drop=True)
    knn_scaler = StandardScaler().fit(placed_df)
    knn_model = NearestNeighbors(n_neighbors=min(3, len(placed_df))).fit(knn_scaler.transform(placed_df))

    os.makedirs(MODEL_DIR, exist_ok=True)
    artifacts = {
        "model": best_model,
        "model_name": best_name,
        "fitted_models": fitted,
        "features": FEATURES,
        "results": results_df.to_dict("records"),
        "confusion_matrices": cms,
        "confusion_matrix": cms[best_name],
        "roc_curves": roc_curves,
        "correlation": correlation,
        "health": inspect_dataset_health(df),
        "explainer": explainer_pipe,
        "knn": {"scaler": knn_scaler, "model": knn_model, "placed_df": placed_df},
        "dataset_stats": {
            "rows": int(len(df)),
            "placed_rate": round(float(y.mean() * 100), 1),
            "feature_means": {c: round(float(df[c].mean()), 2) for c in FEATURES},
            "feature_stds": {c: round(float(df[c].std()), 2) for c in FEATURES},
            "placed_means": {c: round(float(df[df["placed"] == 1][c].mean()), 2) for c in FEATURES},
        },
    }
    joblib.dump(artifacts, MODEL_PATH)
    return artifacts


_CACHE = None


def get_artifacts(force_reload=False):
    global _CACHE
    if force_reload or _CACHE is None:
        if not os.path.exists(MODEL_PATH) or force_reload:
            _CACHE = train_and_save()
        else:
            _CACHE = joblib.load(MODEL_PATH)
    return _CACHE


def predict_probability(art, feats_dict):
    row = pd.DataFrame([{f: float(feats_dict[f]) for f in FEATURES}])
    return float(art["model"].predict_proba(row)[0, 1])


def model_consensus(art, feats_dict):
    """Runs all 6 fitted models on one student profile to quantify prediction consensus & uncertainty."""
    t0 = time.perf_counter()
    row = pd.DataFrame([{f: float(feats_dict[f]) for f in FEATURES}])
    votes = []
    probs = []
    for name, mdl in art["fitted_models"].items():
        p = round(float(mdl.predict_proba(row)[0, 1]) * 100, 1)
        probs.append(p)
        votes.append({"model": name, "prob": p, "verdict": "Ready" if p >= 50 else "Needs Boost"})
    latency_ms = round((time.perf_counter() - t0) * 1000, 1)
    ready_cnt = sum(1 for p in probs if p >= 50)
    majority = max(ready_cnt, len(probs) - ready_cnt)
    spread = round(max(probs) - min(probs), 1)
    if majority == 6 and spread <= 18:
        confidence = "High Confidence"
    elif majority >= 5:
        confidence = "Strong Consensus"
    else:
        confidence = "Split Signal"
    return {
        "votes": votes,
        "ready_votes": ready_cnt,
        "total_models": len(probs),
        "agreement_count": majority,
        "agreement_label": f"{majority}/{len(probs)} Models Agree",
        "min_prob": min(probs),
        "max_prob": max(probs),
        "spread": spread,
        "confidence": confidence,
        "inference_ms": latency_ms,
    }


def compute_percentiles(cand, all_cands):
    """Exact batch percentile bars for each numeric metric."""
    if not all_cands:
        return []
    specs = [
        ("CGPA", "cgpa", float(cand["cgpa"])),
        ("Aptitude", "aptitude_score", float(cand["aptitude_score"])),
        ("Projects", "projects_count", float(cand["projects_count"])),
        ("Internships", "internships", float(cand["internships"])),
        ("Communication", "communication_score", float(cand["communication_score"])),
        ("ML Readiness", "placement_prob", float(cand["placement_prob"])),
    ]
    out = []
    n = len(all_cands)
    for label, key, val in specs:
        below_or_eq = sum(1 for x in all_cands if float(x.get(key, 0)) <= val)
        pct = min(99, max(1, round((below_or_eq / n) * 100)))
        disp = f"{val*100:.1f}%" if key == "placement_prob" else (f"{val:g}" if key != "cgpa" else f"{val:.2f}")
        out.append({"label": label, "value": disp, "percentile": pct})
    return out


def compute_data_drift(art, cands_df):
    """Compares live SQLite batch distribution against training dataset to detect drift."""
    if cands_df is None or len(cands_df) == 0:
        return {"overall": "No Live Data", "items": []}
    train_means = art["dataset_stats"]["feature_means"]
    train_stds = art["dataset_stats"].get("feature_stds", {})
    items = []
    drifted = 0
    for f in ["cgpa", "aptitude_score", "internships", "projects_count", "communication_score", "backlogs"]:
        t_m = float(train_means[f])
        t_s = max(0.25, float(train_stds.get(f, 1.0)))
        l_m = round(float(cands_df[f].mean()), 2)
        z = abs(l_m - t_m) / t_s
        status = "Drift Alert" if z >= 0.65 else ("Mild Shift" if z >= 0.35 else "Aligned")
        if status == "Drift Alert":
            drifted += 1
        items.append({
            "feature": FEATURE_LABELS[f],
            "train_mean": t_m,
            "live_mean": l_m,
            "delta": round(l_m - t_m, 2),
            "z_shift": round(z, 2),
            "status": status,
        })
    overall = "Retrain Recommended" if drifted >= 2 else ("Healthy Distribution" if drifted == 0 else "Monitor Mild Shift")
    return {"overall": overall, "items": items}


def simulate_bootcamp_roi(art, cands_df, boost_aptitude=10, boost_projects=1, clear_backlogs=False):
    """Admin Macro What-If Simulator: models readiness lift if At-Risk students complete a campus bootcamp."""
    if cands_df is None or len(cands_df) == 0:
        return {"before_avg": 0, "after_avg": 0, "delta": 0, "newly_ready": 0, "impacted": 0}
    df = cands_df.copy()
    before_probs = df["placement_prob"].astype(float).values
    before_ready = int((before_probs >= 0.5).sum())
    mask = (df["placement_prob"] < 0.65) | (df["backlogs"] > 0)
    impacted = int(mask.sum())
    if impacted == 0:
        return {"before_avg": round(float(before_probs.mean() * 100), 1), "after_avg": round(float(before_probs.mean() * 100), 1), "delta": 0.0, "newly_ready": 0, "impacted": 0}
    df.loc[mask, "aptitude_score"] = np.minimum(98.0, df.loc[mask, "aptitude_score"].astype(float) + float(boost_aptitude))
    df.loc[mask, "projects_count"] = np.minimum(5, df.loc[mask, "projects_count"].astype(int) + int(boost_projects))
    if clear_backlogs:
        df.loc[mask, "backlogs"] = 0
    after_probs = predict_batch(art, df)
    after_ready = int((after_probs >= 0.5).sum())
    b_avg = round(float(before_probs.mean() * 100), 1)
    a_avg = round(float(after_probs.mean() * 100), 1)
    return {
        "before_avg": b_avg,
        "after_avg": a_avg,
        "delta": round(a_avg - b_avg, 1),
        "before_ready": before_ready,
        "after_ready": after_ready,
        "newly_ready": max(0, after_ready - before_ready),
        "impacted": impacted,
    }


def predict_batch(art, df):
    X = df[FEATURES].astype(float)
    return art["model"].predict_proba(X)[:, 1]


def explain_prediction(art, feats_dict):
    pipe = art["explainer"]
    scaler = pipe.named_steps["scaler"]
    clf = pipe.named_steps["clf"]
    x = np.array([[float(feats_dict[f]) for f in FEATURES]])
    z = scaler.transform(x)[0]
    coefs = clf.coef_[0]
    contribs = []
    for f, zi, ci in zip(FEATURES, z, coefs):
        contribs.append({
            "feature": f,
            "label": FEATURE_LABELS[f],
            "value": float(feats_dict[f]),
            "impact": round(float(zi * ci), 3),
        })
    contribs.sort(key=lambda d: abs(d["impact"]), reverse=True)
    return contribs


def cgpa_probability_curve(art, feats_dict):
    points = []
    for cg in np.round(np.arange(5.0, 10.05, 0.5), 1):
        mod = {**feats_dict, "cgpa": float(cg)}
        p = round(predict_probability(art, mod) * 100, 1)
        points.append({"cgpa": float(cg), "prob": p})
    return points


def similar_placed_students(art, feats_dict):
    knn = art["knn"]
    x = pd.DataFrame([{f: float(feats_dict[f]) for f in FEATURES}])
    dists, indices = knn["model"].kneighbors(knn["scaler"].transform(x))
    out = []
    for rank, (dist, idx) in enumerate(zip(dists[0], indices[0]), 1):
        row = knn["placed_df"].iloc[int(idx)].to_dict()
        similarity = max(55, min(99, round((1.0 / (1.0 + float(dist) * 0.35)) * 100)))
        out.append({
            "peer_id": f"Placed Peer #{rank}",
            "similarity": similarity,
            "cgpa": round(float(row["cgpa"]), 2),
            "internships": int(row["internships"]),
            "projects_count": int(row["projects_count"]),
            "certifications": int(row["certifications"]),
            "aptitude_score": round(float(row["aptitude_score"]), 1),
            "communication_score": round(float(row["communication_score"]), 1),
        })
    return out


def what_if_tips(art, feats_dict):
    base = predict_probability(art, feats_dict)
    scenarios = []
    if int(feats_dict.get("backlogs", 0)) > 0:
        scenarios.append(("Clear all active backlogs (unlocks campus hiring)", {**feats_dict, "backlogs": 0}))
    if float(feats_dict.get("cgpa", 0)) < 9.5:
        nxt = min(10.0, round(float(feats_dict["cgpa"]) + 0.5, 2))
        scenarios.append((f"Raise CGPA to {nxt:g}", {**feats_dict, "cgpa": nxt}))
    if int(feats_dict.get("internships", 0)) < 3:
        nxt = int(feats_dict["internships"]) + 1
        scenarios.append((f"Complete 1 more internship (total {nxt})", {**feats_dict, "internships": nxt}))
    if int(feats_dict.get("projects_count", 0)) < 4:
        nxt = int(feats_dict["projects_count"]) + 1
        scenarios.append((f"Build 1 more portfolio project (total {nxt})", {**feats_dict, "projects_count": nxt}))
    if float(feats_dict.get("aptitude_score", 0)) < 90:
        nxt = min(100.0, float(feats_dict["aptitude_score"]) + 10)
        scenarios.append((f"Boost aptitude score to {nxt:g}/100", {**feats_dict, "aptitude_score": nxt}))
    if float(feats_dict.get("communication_score", 0)) < 9.0:
        nxt = min(10.0, round(float(feats_dict["communication_score"]) + 1.0, 1))
        scenarios.append((f"Improve communication score to {nxt:g}/10", {**feats_dict, "communication_score": nxt}))

    tips = []
    for label, mod in scenarios:
        new_p = predict_probability(art, mod)
        delta = round((new_p - base) * 100, 1)
        if delta > 0 or "backlogs" in label.lower():
            tips.append({"action": label, "new_prob": round(new_p * 100, 1), "delta": delta})
    tips.sort(key=lambda t: t["delta"], reverse=True)
    return tips[:5]


def compute_clusters_pca(cands_df):
    if cands_df is None or len(cands_df) < 3:
        return {"points": [], "summary": [], "at_risk": [], "variance": [0, 0]}
    scaled = StandardScaler().fit_transform(cands_df[FEATURES])
    labels = KMeans(n_clusters=3, n_init=10, random_state=42).fit_predict(scaled)
    df = cands_df.copy()
    df["cluster"] = labels
    order = df.groupby("cluster")["placement_prob"].mean().sort_values(ascending=False).index.tolist()
    names = {order[0]: "High-potential", order[1]: "Borderline", order[2]: "At-risk"}
    df["group"] = df["cluster"].map(names)

    pca = PCA(n_components=2, random_state=42)
    coords = pca.fit_transform(scaled)
    var = [round(float(v * 100), 1) for v in pca.explained_variance_ratio_]

    points = []
    for i, row in df.reset_index(drop=True).iterrows():
        points.append({
            "name": row["name"],
            "email": row["email"],
            "branch": row.get("branch", ""),
            "group": row["group"],
            "cgpa": float(row["cgpa"]),
            "backlogs": int(row["backlogs"]),
            "prob": round(float(row["placement_prob"]) * 100, 1),
            "x": round(float(coords[i, 0]), 3),
            "y": round(float(coords[i, 1]), 3),
        })

    summary = []
    for grp in ["High-potential", "Borderline", "At-risk"]:
        sub = df[df["group"] == grp]
        summary.append({
            "group": grp,
            "students": int(len(sub)),
            "avg_cgpa": round(float(sub["cgpa"].mean()), 2) if len(sub) else 0,
            "avg_prob": round(float(sub["placement_prob"].mean() * 100), 1) if len(sub) else 0,
        })

    at_risk = [p for p in points if p["group"] == "At-risk"]
    return {"points": points, "summary": summary, "at_risk": at_risk, "variance": var}


def compute_fairness(cands_df):
    if cands_df is None or len(cands_df) == 0:
        return {"by_cgpa": [], "by_backlog": []}
    bins = [0, 6, 7, 8, 9, 10.01]
    labels = ["< 6.0", "6.0 - 7.0", "7.0 - 8.0", "8.0 - 9.0", "9.0 - 10.0"]

    def build(series):
        out = []
        grouped = cands_df.assign(grp=series).groupby("grp", observed=False)
        for g, sub in grouped:
            if len(sub) == 0:
                continue
            out.append({
                "group": str(g),
                "students": int(len(sub)),
                "avg_prob": round(float(sub["placement_prob"].mean() * 100), 1),
                "predicted_placed": round(float((sub["placement_prob"] >= 0.5).mean() * 100), 1),
            })
        return out

    return {
        "by_cgpa": build(pd.cut(cands_df["cgpa"], bins=bins, labels=labels, right=False)),
        "by_backlog": build(np.where(cands_df["backlogs"] == 0, "No Backlogs", "Has Backlogs")),
    }
