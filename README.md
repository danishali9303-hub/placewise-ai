PlaceWise v7 Blueprint — Placement Intelligence Platform
An explainable, multi-model machine learning and two-sided campus placement intelligence platform built with FastAPI, Scikit-Learn, SQLite (12 normalized tables), and 
a dual-theme Midnight Blueprint / Executive Light Single Page Application (SPA) featuring zero-refresh multi-tab synchronization.

Core Capabilities:
*6-Model ML Benchmarking & Auto-Champion: Trains and evaluates Logistic Regression, Random Forest, Gradient Boosting, SVM (RBF Kernel), MLP Neural Network, and
a Soft-Voting Ensemble using 5-fold stratified cross-validation on a balanced 3,500-row dataset (62.3% Placed / 37.7% Not Placed).
Live 6-Model Consensus & Explainable AI (XAI): Quantifies prediction certainty (6/6 High Confidence vs. 3/6 Split Signal), probability spread, and inference latency alongside diverging local log-odds impact bars, batch percentiles, and KNN placed-peer benchmarks.Transparent Matching & Counterfactual Unlock Paths: Scores 100 open campus roles via 0.6 × Skill% + 0.4 × ML_Prob% across Safe / Target / Dream / Stretch tiers, providing exact Counterfactual Minimum Unlock Paths and an interactive skill-toggle Trajectory Sandbox.Two-Sided Recruiter Studio: Features a Paste-JD Auto-Filler, live Reverse What-If Talent Pool preview, 5-stage drag-and-drop Kanban board (with 5-second Undo), Slide-Over Candidate Inspector, AI-generated technical interview questions, direct chat, and HMAC-SHA256 cryptographically signed Offer Letters with live tamper detection.Placement Cell MLOps & Governance: Delivers a Campus Flow Sankey funnel, unsupervised K-Means (k = 3) + 2D PCA cohort clustering across 250 students, z-score Data Drift monitoring, a Macro Bootcamp ROI Simulator, fairness parity auditing, Gmail SMTP HTML alerts, and a live System Internals SQLite/network telemetry drawer.Zero-Refresh 4-Tab Live Sync: Uses per-tab sessionStorage + BroadcastChannel so Main, Student, Recruiter, and Placement Cell portals operate simultaneously in one browser window and synchronize in real time.ML Benchmark Summary (3,500 Rows · 20% Stratified Test Split)ModelAccuracyPlaced RecallNot-Placed RecallMacro-F15-Fold CV F1ROC-AUCRandom Forest (Champion)0.8210.8440.7840.8110.8110.895SVM (RBF Kernel)0.8170.8140.8220.8100.8120.891Soft-Voting Ensemble0.8170.8330.7920.8080.8180.902Gradient Boosting0.8200.8670.7420.8070.8020.894Logistic Regression0.8140.8210.8030.8060.8210.909Neural Network (MLP)0.8060.8530.7270.7920.8150.891Technology StackBackend: Python 3.11+, FastAPI, Uvicorn, PydanticMachine Learning & Data: Scikit-Learn, Pandas, NumPy, Joblib, PyPDFDatabase & Security: SQLite 3 (12 normalized 3NF tables with foreign-key constraints), PBKDF2-SHA256 (200,000 iterations), HMAC-SHA256 tokens & offer signing, Gmail SMTPFrontend: HTML5, Custom Midnight Blueprint / Executive Light CSS (View Transitions API), ES6 JavaScript, Chart.js 4.6, Lucide Icons, PWA Manifest, BroadcastChannel APIQuick Start (Windows / VS Code)Clone the repositoryPowerShellgit clone https://github.com/danishali9303-hub/placewise-ai.git
cd placewise-ai
Create a virtual environment and install dependenciesPowerShellSet-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
Launch PlaceWisePowerShellpython run.py
(Or double-click START_PLACEWISE.bat on subsequent runs.)Web Application: http://127.0.0.1:8000Interactive Swagger API Docs: http://127.0.0.1:8000/docsFirst startup takes ~25 seconds to train all 6 models on the 3,500-row dataset and seed 250 students, 45 companies (42 approved + 3 pending), 100 open roles, 22 past drives (2022–2025), interviews, chats, and HMAC-signed offers.Demo Workspace CredentialsRoleEmailPasswordHighlightsStudent (Topper)s1@gmail.comStudent@1236/6 High Confidence, Verified, Signed Offer & ChatStudent (Backlog Gate)s4@gmail.comStudent@123CGPA 8.1 with 1 Backlog — demonstrates Counterfactual UnlockStudent (Borderline Split)s6@gmail.comStudent@123Genuine 3/6 Split Signal across the 6 ML modelsStudent Cohort (All)s1..s250@gmail.comStudent@123Full 250-student multi-branch campus batchRecruiter (Approved)c1..c42@gmail.comCompany@123100 open roles, Kanban board, JD Auto-Fill & InspectorRecruiter (Pending)c43..c45@gmail.comCompany@123Pending approval in Placement Cell Governance queuePlacement Cell Adminadmin@gmail.comAdmin@123Sankey, 6-Model Lab, K-Means PCA, Drift, Bootcamp ROI, SMTPProject StructurePlaintextplacewise-ai/
├── run.py                  # One-command Uvicorn server & browser launcher
├── START_PLACEWISE.bat     # Windows double-click launcher
├── requirements.txt        # Python dependencies
├── data/
│   └── placement_data.csv  # 3,500-row balanced training dataset
├── backend/
│   ├── config.py           # Weights, skills catalog, roadmaps & secrets
│   ├── database.py         # 12-table SQLite DDL, CRUD & HMAC-SHA256 offer signing
│   ├── auth.py             # PBKDF2-SHA256 (200k), Bearer tokens & OTP reset
│   ├── ml_engine.py        # 6 models, 5-Fold CV, Consensus, XAI, KNN, PCA, Drift, ROI
│   ├── matching.py         # Hybrid scoring, Counterfactuals, JD Auto-Fill, ATS, Copilot
│   ├── emailer.py          # Async Gmail SMTP HTML dispatcher & delivery log
│   ├── seed_data.py        # 250 students, 45 companies, 100 roles & signed offers
│   └── main.py             # 35+ FastAPI REST endpoints, RBAC & SPA mount
└── static/
    ├── index.html          # Midnight Blueprint SPA shell, modals & drawers
    ├── app.css             # Dark/Light Blueprint theme & A4 print stylesheet
    └── app.js              # Interactive dashboards, Chart.js, Kanban & BroadcastChannel sync
