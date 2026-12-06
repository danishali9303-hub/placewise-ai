"""PlaceWise v7 Blueprint — FastAPI REST API + Static SPA + PWA Manifest + Telemetry."""
import hmac
import io
import json
import os
from typing import List, Optional
import pandas as pd
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from backend import auth, config, database as db, emailer, matching as mt, ml_engine as ml, seed_data

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC_DIR = os.path.join(BASE_DIR, "static")

app = FastAPI(
    title="PlaceWise v7 Blueprint API",
    description="Placement Intelligence Platform (FastAPI + 6-Model Ensemble + HMAC Signed Offers + SQLite + Gmail SMTP)",
    version=config.APP_VERSION,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def startup():
    db.init_db()
    auth.ensure_admin()
    db.seed_past_drives()
    ml.get_artifacts()
    if db.count_role("student") == 0 and db.count_role("company") == 0:
        seed_data.seed_demo_data()


def get_current_user(authorization: Optional[str] = Header(default=None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Not authenticated")
    token = authorization.split(" ", 1)[1].strip()
    user = auth.verify_token(token)
    if not user:
        raise HTTPException(status_code=401, detail="Invalid or expired session token")
    return user


def require_role(role: str):
    def _dep(user=Depends(get_current_user)):
        if user["role"] != role:
            raise HTTPException(status_code=403, detail=f"Requires {role} role")
        return user
    return _dep


# ---- Schemas ----
class LoginReq(BaseModel):
    email: str
    password: str


class RegisterReq(BaseModel):
    email: str
    full_name: str
    password: str
    role: str


class OtpRequest(BaseModel):
    email: str


class OtpResetReq(BaseModel):
    email: str
    code: str
    new_password: str


class TamperReq(BaseModel):
    code: str
    tampered_name: str


class ProfileReq(BaseModel):
    branch: str = "BCA (AI & ML)"
    cgpa: float
    backlogs: int
    internships: int
    certifications: int
    projects_count: int
    communication_score: float
    extracurricular_score: float
    aptitude_score: float
    skills: List[str] = []


class SimulateReq(BaseModel):
    cgpa: float
    backlogs: int
    internships: int
    certifications: int
    projects_count: int
    communication_score: float
    extracurricular_score: float
    aptitude_score: float
    skills: Optional[List[str]] = None


class JobReq(BaseModel):
    role: str
    location: str = "Bengaluru"
    openings: int = 5
    min_cgpa: float = 7.0
    min_internships: int = 0
    min_certifications: int = 0
    min_projects: int = 1
    min_communication: float = 5.5
    min_aptitude: float = 55.0
    required_skills: List[str] = []
    description: str = ""
    drive_date: str = "2026-12-20"


class JDParseReq(BaseModel):
    jd_text: str


class TalentPreviewReq(BaseModel):
    min_cgpa: float = 7.0
    min_internships: int = 0
    min_certifications: int = 0
    min_projects: int = 1
    min_communication: float = 5.5
    min_aptitude: float = 55.0
    required_skills: List[str] = []


class StatusReq(BaseModel):
    status: str


class InterviewReq(BaseModel):
    application_id: int
    scheduled_date: str
    scheduled_time: str
    mode: str = "Online (Google Meet)"
    meeting_link: str = "https://meet.google.com/pw-interview"
    notes: str = ""


class MessageReq(BaseModel):
    body: str


class CopilotReq(BaseModel):
    question: str


class ResumeTextReq(BaseModel):
    text: str
    job_id: Optional[int] = None


class MockInterviewReq(BaseModel):
    role: str
    answers: List[str]


class SettingsReq(BaseModel):
    smtp_enabled: bool = False
    smtp_email: str = ""
    smtp_password: str = ""
    policy_one_offer_cap: bool = False
    policy_max_apps: int = 10


class TestEmailReq(BaseModel):
    recipient: str


class VerifyBadgeReq(BaseModel):
    verified: bool


class BootcampSimReq(BaseModel):
    boost_aptitude: int = 10
    boost_projects: int = 1
    clear_backlogs: bool = False


# ---- Public, PWA Manifest & Telemetry ----
@app.get("/manifest.json")
def pwa_manifest():
    return JSONResponse({
        "name": "PlaceWise — Placement Intelligence",
        "short_name": "PlaceWise",
        "start_url": "/",
        "display": "standalone",
        "background_color": "#030816",
        "theme_color": "#2563EB",
        "description": "AI Campus Placement Intelligence & Two-Sided Hiring Platform",
    })


@app.get("/api/meta")
def get_meta():
    art = ml.get_artifacts()
    users = db.get_all_users()
    jobs = db.get_open_jobs()
    apps = db.get_all_applications()
    total_openings = sum(int(j.get("openings", 1)) for j in jobs)
    return {
        "app_name": config.APP_NAME,
        "tagline": config.APP_TAGLINE,
        "version": config.APP_VERSION,
        "skills_catalog": config.SKILLS,
        "skill_roadmap": config.SKILL_ROADMAP,
        "weights": {"skill": config.WEIGHT_SKILL, "prob": config.WEIGHT_PROB},
        "best_model": art["model_name"],
        "models_count": len(art["results"]),
        "model_summary": [{"model": r["model"], "auc": r["roc_auc"], "f1": r["macro_f1"]} for r in art["results"]],
        "live_stats": {
            "students": sum(1 for u in users if u["role"] == "student"),
            "companies": sum(1 for u in users if u["role"] == "company"),
            "open_roles": len(jobs),
            "total_openings": total_openings,
            "applications": len(apps),
        },
    }


@app.get("/api/system/telemetry")
def system_telemetry():
    art = ml.get_artifacts()
    return {
        "version": config.APP_VERSION,
        "champion_model": art["model_name"],
        "training_rows": art["health"]["rows"],
        "models_loaded": len(art["fitted_models"]),
        "tables": db.get_table_counts(),
    }


@app.get("/api/verify/{code}")
def verify_document(code: str):
    offer = db.get_offer_by_code(code)
    if not offer:
        return {"valid": False, "message": f"No verified campus offer found for ID '{code}'."}
    return {"valid": True, "offer": offer}


@app.post("/api/verify/tamper-check")
def verify_tamper_check(req: TamperReq):
    offer = db.get_offer_by_code(req.code)
    if not offer:
        raise HTTPException(status_code=404, detail="Offer ID not found.")
    stored = offer["signature"]
    recomputed = db.compute_offer_hmac(
        offer["verify_code"], req.tampered_name, offer["company_name"], offer["role"], offer["issued_at"]
    )
    valid = hmac.compare_digest(stored, recomputed)
    return {
        "valid": valid,
        "original_name": offer["student_name"],
        "tested_name": req.tampered_name,
        "stored_hmac": stored[:24] + "...",
        "recomputed_hmac": recomputed[:24] + "...",
    }


# ---- Auth & OTP ----
@app.post("/api/auth/login")
def api_login(req: LoginReq):
    user, msg = auth.login(req.email, req.password)
    if not user:
        raise HTTPException(status_code=401, detail=msg)
    return {"user": user, "message": msg}


@app.post("/api/auth/register")
def api_register(req: RegisterReq):
    ok, msg = auth.register(req.email, req.full_name, req.password, req.role.lower())
    if not ok:
        raise HTTPException(status_code=400, detail=msg)
    emailer.send_email_async(
        req.email,
        f"Welcome to {config.APP_NAME}",
        f"<p>Hi <strong>{req.full_name}</strong>,</p><p>Your {req.role} workspace on PlaceWise has been created.</p>",
    )
    return {"ok": True, "message": msg}


@app.post("/api/auth/forgot-password")
def api_forgot_password(req: OtpRequest):
    code, msg = auth.request_password_otp(req.email)
    if not code:
        raise HTTPException(status_code=404, detail=msg)
    emailer.send_email_async(
        req.email,
        "PlaceWise Password Reset OTP",
        f"<p>Your 6-digit password reset OTP is:</p><h2 style='letter-spacing:6px;color:#38BDF8;'>{code}</h2><p>Valid for 10 minutes.</p>",
    )
    cfg = db.get_settings()
    demo_hint = None if cfg.get("smtp_enabled") == "1" else code
    return {"ok": True, "message": "6-digit OTP sent to your email.", "demo_otp": demo_hint}


@app.post("/api/auth/reset-password")
def api_reset_password(req: OtpResetReq):
    ok, msg = auth.reset_password_with_otp(req.email, req.code, req.new_password)
    if not ok:
        raise HTTPException(status_code=400, detail=msg)
    return {"ok": True, "message": msg}


@app.get("/api/auth/me")
def api_me(user=Depends(get_current_user)):
    return {"user": user, "unread": db.count_unread(user["id"])}


# ---- Notifications & Direct Chat ----
@app.get("/api/notifications")
def api_notifications(user=Depends(get_current_user)):
    return {"items": db.get_notifications(user["id"]), "unread": db.count_unread(user["id"])}


@app.post("/api/notifications/read-all")
def api_read_all(user=Depends(get_current_user)):
    db.mark_all_read(user["id"])
    return {"ok": True}


@app.get("/api/messages/{app_id}")
def api_get_messages(app_id: int, user=Depends(get_current_user)):
    return {"messages": db.get_messages(app_id)}


@app.post("/api/messages/{app_id}")
def api_post_message(app_id: int, req: MessageReq, user=Depends(get_current_user)):
    if not req.body.strip():
        raise HTTPException(status_code=400, detail="Message cannot be empty.")
    db.add_message(app_id, user["id"], user["full_name"], user["role"], req.body)
    return {"ok": True, "messages": db.get_messages(app_id)}


# ---- Student Routes ----
@app.get("/api/student/dashboard")
def student_dashboard(user=Depends(require_role("student"))):
    art = ml.get_artifacts()
    cand = db.get_candidate_by_user(user["id"])
    if not cand:
        return {"has_profile": False, "user": user}

    open_jobs = db.get_open_jobs()
    ranked_jobs = mt.rank_jobs(cand, open_jobs)
    apps = db.get_applications_for_candidate(cand["id"])
    applied_ids = {a["job_id"] for a in apps}
    for j in ranked_jobs:
        j["applied"] = j["id"] in applied_ids

    contribs = ml.explain_prediction(art, cand)
    tips = ml.what_if_tips(art, cand)
    consensus = ml.model_consensus(art, cand)
    interviews = db.get_interviews_for_candidate(cand["id"])
    cgpa_curve = ml.cgpa_probability_curve(art, cand)
    knn_peers = ml.similar_placed_students(art, cand)

    missing_set = set()
    for j in ranked_jobs[:15]:
        missing_set.update(j["missing_skills"])
    roadmap = [
        {"week": idx, "skill": sk, "plan": config.SKILL_ROADMAP.get(sk, "Build 1 hands-on project.")}
        for idx, sk in enumerate(sorted(missing_set)[:4], 1)
    ]

    checklist = [
        {"label": "CGPA recorded", "done": float(cand["cgpa"]) > 0},
        {"label": "Zero active backlogs", "done": int(cand["backlogs"]) == 0},
        {"label": "At least 1 internship", "done": int(cand["internships"]) >= 1},
        {"label": "At least 1 certification", "done": int(cand["certifications"]) >= 1},
        {"label": "At least 2 projects", "done": int(cand["projects_count"]) >= 2},
        {"label": "At least 3 technical skills", "done": len(mt.split_skills(cand["skills"])) >= 3},
    ]

    all_cands = db.get_all_candidates_list()
    batch_size = len(all_cands)
    batch_rank = next((idx + 1 for idx, x in enumerate(all_cands) if x["id"] == cand["id"]), 1)
    top_pct = max(1, round((batch_rank / max(1, batch_size)) * 100))
    percentiles = ml.compute_percentiles(cand, all_cands)

    try:
        sem_history = json.loads(cand.get("sem_history") or "[]")
    except Exception:
        sem_history = []

    return {
        "has_profile": True,
        "candidate": cand,
        "batch_rank": batch_rank,
        "batch_size": batch_size,
        "top_percent": top_pct,
        "percentiles": percentiles,
        "consensus": consensus,
        "sem_history": sem_history,
        "model_name": art["model_name"],
        "dataset_stats": art["dataset_stats"],
        "xai": contribs,
        "cgpa_curve": cgpa_curve,
        "knn_peers": knn_peers,
        "tips": tips,
        "checklist": checklist,
        "jobs": ranked_jobs,
        "applications": apps,
        "interviews": interviews,
        "roadmap": roadmap,
        "past_drives": db.get_past_drives(),
        "policies": db.get_settings(),
    }


@app.post("/api/student/profile")
def student_save_profile(req: ProfileReq, user=Depends(require_role("student"))):
    art = ml.get_artifacts()
    feats = req.model_dump()
    feats["name"] = user["full_name"]
    feats["skills"] = ",".join(req.skills)
    feats["placement_prob"] = ml.predict_probability(art, feats)
    db.upsert_candidate(user["id"], feats)
    return {"ok": True, "placement_prob": round(feats["placement_prob"] * 100, 1)}


@app.post("/api/student/simulate")
def student_simulate(req: SimulateReq, user=Depends(require_role("student"))):
    art = ml.get_artifacts()
    cand = db.get_candidate_by_user(user["id"])
    base_prob = float(cand["placement_prob"]) if cand else 0.0
    sim_dict = req.model_dump()
    if req.skills is not None:
        sim_dict["skills"] = ",".join(req.skills)
    else:
        sim_dict["skills"] = cand["skills"] if cand else ""
    new_prob = ml.predict_probability(art, sim_dict)
    sim_dict["placement_prob"] = new_prob
    consensus = ml.model_consensus(art, sim_dict)
    open_jobs = db.get_open_jobs()
    old_ranked = mt.rank_jobs(cand, open_jobs) if cand else []
    new_ranked = mt.rank_jobs(sim_dict, open_jobs)
    old_elig_ids = {j["id"] for j in old_ranked if j["eligible"]}
    newly_unlocked = [
        {"company_name": j["company_name"], "role": j["role"], "final_score": j["final_score"]}
        for j in new_ranked if j["eligible"] and j["id"] not in old_elig_ids
    ][:6]
    return {
        "new_prob": round(new_prob * 100, 1),
        "delta": round((new_prob - base_prob) * 100, 1),
        "old_eligible": len(old_elig_ids),
        "new_eligible": sum(1 for j in new_ranked if j["eligible"]),
        "newly_unlocked": newly_unlocked,
        "consensus": consensus,
        "xai": ml.explain_prediction(art, sim_dict),
    }


@app.post("/api/student/apply/{job_id}")
def student_apply(job_id: int, user=Depends(require_role("student"))):
    cand = db.get_candidate_by_user(user["id"])
    if not cand:
        raise HTTPException(status_code=400, detail="Complete your profile first.")
    cfg = db.get_settings()
    apps = db.get_applications_for_candidate(cand["id"])
    if cfg.get("policy_one_offer_cap") == "1" and any(a["status"] == "Offer" for a in apps):
        raise HTTPException(status_code=403, detail="Campus Policy: 1-Offer Cap is active — you already hold an Offer.")
    max_apps = int(cfg.get("policy_max_apps", "10"))
    active_apps = sum(1 for a in apps if a["status"] not in ("Rejected",))
    if active_apps >= max_apps:
        raise HTTPException(status_code=403, detail=f"Campus Policy: Max {max_apps} active applications reached.")

    info = db.apply_to_job(cand["id"], job_id)
    if info is None:
        raise HTTPException(status_code=400, detail="You have already applied to this role.")
    if info.get("company_email"):
        emailer.send_email_async(
            info["company_email"],
            f"New Campus Applicant: {info['student_name']} for {info['role']}",
            f"<p><strong>{info['student_name']}</strong> has applied for <strong>{info['role']}</strong> at {info['company_name']}. Open your Kanban board in PlaceWise to review.</p>",
        )
    return {"ok": True, "message": "Application submitted and recruiter notified."}


@app.post("/api/student/parse-resume")
async def student_parse_resume(
    file: UploadFile = File(...),
    job_id: Optional[int] = Form(default=None),
    user=Depends(require_role("student")),
):
    raw = await file.read()
    text = mt.extract_text_from_upload(file.filename, raw)
    target_job = db.get_job(job_id) if job_id else None
    return mt.parse_resume(text, target_job)


@app.post("/api/student/parse-resume-text")
def student_parse_resume_text(req: ResumeTextReq, user=Depends(require_role("student"))):
    target_job = db.get_job(req.job_id) if req.job_id else None
    return mt.parse_resume(req.text, target_job)


@app.post("/api/student/mock-interview")
def student_mock_interview(req: MockInterviewReq, user=Depends(require_role("student"))):
    return mt.evaluate_mock_interview(req.role, req.answers)


@app.post("/api/student/copilot")
def student_copilot(req: CopilotReq, user=Depends(require_role("student"))):
    art = ml.get_artifacts()
    cand = db.get_candidate_by_user(user["id"])
    if not cand:
        return {"reply": "Please complete your student profile first."}
    ranked = mt.rank_jobs(cand, db.get_open_jobs())
    contribs = ml.explain_prediction(art, cand)
    tips = ml.what_if_tips(art, cand)
    return {"reply": mt.career_copilot_reply(req.question, cand, ranked, contribs, tips)}


# ---- Company Routes ----
@app.get("/api/company/dashboard")
def company_dashboard(user=Depends(require_role("company"))):
    jobs = db.get_jobs_by_user(user["id"])
    apps = db.get_applications_for_company_user(user["id"])
    interviews = db.get_interviews_for_company(user["id"])
    cands = db.get_all_candidates_list()

    jobs_enriched = []
    for j in jobs:
        ranked = mt.rank_candidates(j, cands)
        job_apps = db.get_applications_for_job(j["id"])
        jobs_enriched.append({
            **j,
            "eligible_candidates": [r for r in ranked if r["eligible"]],
            "ineligible_candidates": [r for r in ranked if not r["eligible"]][:25],
            "applications": job_apps,
        })

    return {
        "approved": user["approved"],
        "total_campus_students": len(cands),
        "jobs": jobs_enriched,
        "applications": apps,
        "interviews": interviews,
    }


@app.post("/api/company/parse-jd")
def company_parse_jd(req: JDParseReq, user=Depends(require_role("company"))):
    return mt.parse_jd_autofill(req.jd_text)


@app.post("/api/company/preview-talent-pool")
def company_preview_talent_pool(req: TalentPreviewReq, user=Depends(require_role("company"))):
    cands = db.get_all_candidates_list()
    dummy_job = {**req.model_dump(), "required_skills": ",".join(req.required_skills)}
    ranked = mt.rank_candidates(dummy_job, cands)
    elig = [r for r in ranked if r["eligible"]]
    return {
        "eligible_count": len(elig),
        "total_students": len(cands),
        "pct": round(len(elig) / max(1, len(cands)) * 100, 1),
        "top_names": [r["name"] for r in elig[:5]],
    }


@app.post("/api/company/jobs")
def company_post_job(req: JobReq, user=Depends(require_role("company"))):
    if not user["approved"]:
        raise HTTPException(status_code=403, detail="Company account pending Placement Cell approval.")
    data = req.model_dump()
    data["company_name"] = user["full_name"]
    data["required_skills"] = ",".join(req.required_skills)
    job_id = db.add_job(user["id"], data)
    job = db.get_job(job_id)
    notified = 0
    for r in mt.rank_candidates(job, db.get_all_candidates_list()):
        if r["eligible"]:
            db.add_notification(r["user_id"], f"New match: {user['full_name']} is hiring {job['role']} ({job['location']}).")
            if notified < 5:
                emailer.send_email_async(
                    r["email"],
                    f"New Campus Job Match: {job['role']} at {user['full_name']}",
                    f"<p>Hi <strong>{r['name']}</strong>,</p><p>You qualify for <strong>{job['role']}</strong> at <strong>{user['full_name']}</strong> (Match Score: <strong>{r['final_score']}</strong>). Sign in to PlaceWise to apply.</p>",
                )
            notified += 1
    db.add_audit(user["full_name"], "Posted New Job", f"{job['role']} ({job['openings']} openings) — {notified} eligible")
    return {"ok": True, "job_id": job_id, "notified": notified}


@app.patch("/api/company/jobs/{job_id}/status")
def company_toggle_job(job_id: int, req: StatusReq, user=Depends(require_role("company"))):
    db.set_job_status(job_id, req.status)
    db.add_audit(user["full_name"], "Updated Job Status", f"Job #{job_id} -> {req.status}")
    return {"ok": True}


@app.patch("/api/company/applications/{app_id}/status")
def company_update_app(app_id: int, req: StatusReq, user=Depends(require_role("company"))):
    if req.status not in config.APPLICATION_STATUSES:
        raise HTTPException(status_code=400, detail="Invalid status")
    info = db.set_application_status(app_id, req.status)
    if info:
        if req.status == "Offer" and info.get("verify_code"):
            emailer.send_email_async(
                info["student_email"],
                f"Official Campus Offer Letter — {info['company_name']} ({info['role']})",
                f"<p>Congratulations <strong>{info['student_name']}</strong>,</p>"
                f"<p><strong>{info['company_name']}</strong> has extended an official signed campus offer for <strong>{info['role']}</strong> ({info['location']}).</p>"
                f"<p><strong>Verification ID:</strong> <code>{info['verify_code']}</code> (HMAC-SHA256 signed).</p>",
            )
        else:
            emailer.send_email_async(
                info["student_email"],
                f"Application Update: {info['company_name']} -> {req.status}",
                f"<p>Hi <strong>{info['student_name']}</strong>,</p><p>Your application for <strong>{info['role']}</strong> at <strong>{info['company_name']}</strong> has moved to <strong>{req.status}</strong>.</p>",
            )
        db.add_audit(user["full_name"], f"Moved Application to {req.status}", f"{info['student_name']} ({info['role']})")
    return {
        "ok": True,
        "verify_code": info.get("verify_code") if info else None,
        "prev_status": info.get("prev_status") if info else "Applied",
    }


@app.post("/api/company/interviews")
def company_schedule_interview(req: InterviewReq, user=Depends(require_role("company"))):
    info = db.schedule_interview(
        req.application_id, req.scheduled_date, req.scheduled_time,
        req.mode, req.meeting_link, req.notes,
    )
    if info.get("student_email"):
        emailer.send_email_async(
            info["student_email"],
            f"Interview Scheduled: {info['company_name']} ({info['role']})",
            f"<p>Hi <strong>{info['student_name']}</strong>,</p>"
            f"<p>Your interview with <strong>{info['company_name']}</strong> for <strong>{info['role']}</strong> is confirmed:</p>"
            f"<ul><li><strong>Date:</strong> {req.scheduled_date}</li><li><strong>Time:</strong> {req.scheduled_time}</li>"
            f"<li><strong>Mode:</strong> {req.mode}</li><li><strong>Link/Room:</strong> {req.meeting_link}</li></ul>",
        )
    db.add_audit(user["full_name"], "Scheduled Interview", f"{info.get('student_name', '')} on {req.scheduled_date}")
    return {"ok": True, "interview_id": info["id"]}


@app.get("/api/company/interview-questions/{app_id}")
def company_ai_questions(app_id: int, user=Depends(require_role("company"))):
    apps = db.get_applications_for_company_user(user["id"])
    match = next((a for a in apps if a["app_id"] == app_id), None)
    if not match:
        raise HTTPException(status_code=404, detail="Application not found.")
    job_apps = db.get_applications_for_job(match["job_id"])
    full = next((a for a in job_apps if a["app_id"] == app_id), match)
    qs = mt.generate_recruiter_questions(full["name"], full.get("skills", ""), full["role"])
    return {"candidate": full["name"], "role": full["role"], "questions": qs}


# ---- Admin Routes ----
@app.get("/api/admin/dashboard")
def admin_dashboard(user=Depends(require_role("admin"))):
    art = ml.get_artifacts()
    users = db.get_all_users()
    cands_list = db.get_all_candidates_list()
    cands_df = pd.DataFrame(cands_list) if cands_list else pd.DataFrame()
    jobs = db.get_all_jobs()
    apps = db.get_all_applications()
    pending = db.get_pending_companies()
    approved_cos = [u for u in users if u["role"] == "company" and u["approved"] == 1]

    cgpa_bands = []
    branch_stats = []
    top_students = []
    campus_readiness = 0.0
    at_risk_count = 0
    zero_backlog_count = 0

    if len(cands_df):
        campus_readiness = round(float(cands_df["placement_prob"].mean() * 100), 1)
        at_risk_count = int(((cands_df["backlogs"] > 0) | (cands_df["placement_prob"] < 0.5)).sum())
        zero_backlog_count = int((cands_df["backlogs"] == 0).sum())
        bins = [0, 6, 7, 8, 9, 10.01]
        labels = ["<6", "6-7", "7-8", "8-9", "9-10"]
        b = pd.cut(cands_df["cgpa"], bins=bins, labels=labels, right=False)
        for lbl in labels:
            sub = cands_df[b == lbl]
            cgpa_bands.append({
                "band": lbl,
                "count": int(len(sub)),
                "avg_prob": round(float(sub["placement_prob"].mean() * 100), 1) if len(sub) else 0.0,
            })
        for br, sub in cands_df.groupby("branch"):
            branch_stats.append({
                "branch": str(br),
                "students": int(len(sub)),
                "avg_prob": round(float(sub["placement_prob"].mean() * 100), 1),
                "avg_cgpa": round(float(sub["cgpa"].mean()), 2),
            })
        for _, r in cands_df.sort_values("placement_prob", ascending=False).head(15).iterrows():
            top_students.append({
                "id": int(r["id"]), "name": str(r["name"]), "roll_no": str(r["roll_no"]),
                "branch": str(r["branch"]), "cgpa": float(r["cgpa"]), "backlogs": int(r["backlogs"]),
                "prob": round(float(r["placement_prob"]) * 100, 1), "verified": bool(r["verified"]),
                "skills": str(r.get("skills", "")),
            })

    demand = {sk: 0 for sk in config.SKILLS}
    supply = {sk: 0 for sk in config.SKILLS}
    for j in jobs:
        for sk in mt.split_skills(j.get("required_skills", "")):
            if sk in demand:
                demand[sk] += 1
    for c in cands_list:
        for sk in mt.split_skills(c.get("skills", "")):
            if sk in supply:
                supply[sk] += 1
    skill_heatmap = sorted(
        [{"skill": sk, "job_demand": demand[sk], "student_supply": supply[sk]} for sk in config.SKILLS if demand[sk] > 0 or supply[sk] > 0],
        key=lambda x: x["job_demand"],
        reverse=True,
    )[:12]

    cal_events = []
    for j in jobs[:25]:
        cal_events.append({"date": j.get("drive_date", "2026-12-18"), "type": "Drive", "title": f"{j['company_name']} — {j['role']}", "meta": f"{j['openings']} seats · {j['location']}"})
    for iv in db.get_all_interviews()[:25]:
        cal_events.append({"date": iv["scheduled_date"], "type": "Interview", "title": f"Interview: {iv['candidate_name']} @ {iv['company_name']}", "meta": f"{iv['scheduled_time']} · {iv['mode']}"})
    cal_events.sort(key=lambda e: e["date"])

    stage_counts = {s: sum(1 for a in apps if a["status"] == s) for s in config.APPLICATION_STATUSES}
    applied_students = len({a["candidate_id"] for a in apps})
    interviewed_students = len({a["candidate_id"] for a in apps if a["status"] in ("Interview", "Offer")})
    offered_students = len({a["candidate_id"] for a in apps if a["status"] == "Offer"})

    sankey = [
        {"stage": "Total Cohort", "count": len(cands_list)},
        {"stage": "0-Backlog Eligible", "count": zero_backlog_count},
        {"stage": "Active Applicants", "count": applied_students},
        {"stage": "Interview Stage", "count": interviewed_students},
        {"stage": "Signed Offers", "count": offered_students},
    ]

    cfg = db.get_settings()
    safe_cfg = {
        "smtp_enabled": cfg.get("smtp_enabled") == "1",
        "smtp_email": cfg.get("smtp_email", ""),
        "smtp_password_set": bool(cfg.get("smtp_password", "")),
        "policy_one_offer_cap": cfg.get("policy_one_offer_cap") == "1",
        "policy_max_apps": int(cfg.get("policy_max_apps", "10")),
    }

    return {
        "campus_readiness": campus_readiness,
        "at_risk_count": at_risk_count,
        "sankey": sankey,
        "drift": ml.compute_data_drift(art, cands_df),
        "branch_stats": branch_stats,
        "top_students": top_students,
        "skill_heatmap": skill_heatmap,
        "calendar_events": cal_events,
        "past_drives": db.get_past_drives(),
        "offers": db.get_all_offers(),
        "audit_logs": db.get_audit_logs(50),
        "email_logs": db.get_email_logs(40),
        "settings": safe_cfg,
        "kpis": {
            "students": sum(1 for u in users if u["role"] == "student"),
            "companies": sum(1 for u in users if u["role"] == "company"),
            "jobs": len(jobs),
            "openings": sum(int(j.get("openings", 1)) for j in jobs),
            "applications": len(apps),
            "offers": stage_counts.get("Offer", 0),
        },
        "cgpa_bands": cgpa_bands,
        "stage_counts": stage_counts,
        "pending_companies": pending,
        "approved_companies": approved_cos,
        "clusters": ml.compute_clusters_pca(cands_df),
        "fairness": ml.compute_fairness(cands_df),
        "ml_lab": {
            "best_model": art["model_name"],
            "results": art["results"],
            "confusion_matrix": art["confusion_matrix"],
            "roc_curves": art["roc_curves"],
            "correlation": art["correlation"],
            "health": art["health"],
            "dataset_stats": art["dataset_stats"],
        },
    }


@app.post("/api/admin/bootcamp-sim")
def admin_bootcamp_sim(req: BootcampSimReq, user=Depends(require_role("admin"))):
    art = ml.get_artifacts()
    cands_df = db.get_all_candidates_df()
    return ml.simulate_bootcamp_roi(art, cands_df, req.boost_aptitude, req.boost_projects, req.clear_backlogs)


@app.post("/api/admin/approve/{user_id}")
def admin_approve(user_id: int, user=Depends(require_role("admin"))):
    co = db.approve_user(user_id)
    if co:
        emailer.send_email_async(
            co["email"],
            "Your PlaceWise Recruiter Workspace is Approved",
            f"<p>Hi <strong>{co['full_name']}</strong>,</p><p>The Placement Cell has approved your recruiter account. You can now post roles and review ranked shortlists.</p>",
        )
        db.add_audit(user["full_name"], "Approved Company", f"{co['full_name']} ({co['email']})")
    return {"ok": True}


@app.post("/api/admin/verify-student/{candidate_id}")
def admin_verify_student(candidate_id: int, req: VerifyBadgeReq, user=Depends(require_role("admin"))):
    db.toggle_candidate_verified(candidate_id, req.verified)
    db.add_audit(user["full_name"], "Updated Verification Badge", f"Candidate #{candidate_id} -> {'Verified' if req.verified else 'Unverified'}")
    return {"ok": True}


@app.post("/api/admin/settings")
def admin_save_settings(req: SettingsReq, user=Depends(require_role("admin"))):
    db.set_setting("smtp_enabled", "1" if req.smtp_enabled else "0")
    db.set_setting("smtp_email", req.smtp_email.strip())
    if req.smtp_password.strip():
        db.set_setting("smtp_password", req.smtp_password.strip())
    db.set_setting("policy_one_offer_cap", "1" if req.policy_one_offer_cap else "0")
    db.set_setting("policy_max_apps", str(max(1, min(50, req.policy_max_apps))))
    db.add_audit(user["full_name"], "Updated Platform Settings", f"SMTP={'ON' if req.smtp_enabled else 'OFF'}, 1-OfferCap={'ON' if req.policy_one_offer_cap else 'OFF'}")
    return {"ok": True}


@app.post("/api/admin/test-email")
def admin_test_email(req: TestEmailReq, user=Depends(require_role("admin"))):
    emailer.send_email_async(
        req.recipient,
        "PlaceWise Live Email Test",
        "<p>Success. Your PlaceWise Gmail SMTP notification engine is live and verified.</p>",
    )
    return {"ok": True, "message": f"Test email dispatched to {req.recipient}. Check Email Delivery Log below."}


@app.post("/api/admin/bulk-students")
async def admin_bulk_students(file: UploadFile = File(...), user=Depends(require_role("admin"))):
    art = ml.get_artifacts()
    raw = await file.read()
    df = pd.read_csv(io.BytesIO(raw))
    required = ["name", "email"] + ml.FEATURES
    missing = [c for c in required if c not in df.columns]
    if missing:
        raise HTTPException(status_code=400, detail="Missing columns: " + ", ".join(missing))
    created = 0
    skipped = 0
    stu_hash, stu_salt = auth.hash_password(config.DEMO_STUDENT_PASSWORD)
    for _, r in df.iterrows():
        email = str(r["email"]).strip().lower()
        if not auth.valid_email(email) or db.get_user_by_email(email):
            skipped += 1
            continue
        name = str(r["name"]).strip() or "Campus Student"
        uid = db.create_user(email, name, "student", stu_hash, stu_salt, approved=True)
        feats = {f: float(r[f]) for f in ml.FEATURES}
        prob = ml.predict_probability(art, feats)
        db.upsert_candidate(uid, {
            **feats, "name": name, "branch": str(r.get("branch", "BCA (AI & ML)")),
            "skills": str(r.get("skills", "Python,SQL")), "placement_prob": prob,
        })
        created += 1
    db.add_audit(user["full_name"], "Bulk Onboarded Students", f"{created} created, {skipped} skipped")
    return {"ok": True, "created": created, "skipped": skipped}


@app.post("/api/admin/retrain")
def admin_retrain(user=Depends(require_role("admin"))):
    art = ml.get_artifacts(force_reload=True)
    db.add_audit(user["full_name"], "Retrained 6-Model ML Lab", f"Champion: {art['model_name']}")
    return {"ok": True, "best_model": art["model_name"]}


@app.post("/api/admin/demo/load")
def admin_load_demo(user=Depends(require_role("admin"))):
    ok = seed_data.seed_demo_data(force=False)
    if not ok:
        raise HTTPException(status_code=400, detail="Database already has data. Reset first to reload.")
    return {"ok": True}


@app.post("/api/admin/demo/reset")
def admin_reset_demo(user=Depends(require_role("admin"))):
    db.reset_all()
    db.add_audit(user["full_name"], "Reset Database", "All non-admin records cleared")
    return {"ok": True}


@app.post("/api/admin/batch-predict")
async def admin_batch_predict(file: UploadFile = File(...), user=Depends(require_role("admin"))):
    art = ml.get_artifacts()
    raw = await file.read()
    df = pd.read_csv(io.BytesIO(raw))
    missing = [c for c in ml.FEATURES if c not in df.columns]
    if missing:
        raise HTTPException(status_code=400, detail="Missing columns: " + ", ".join(missing))
    df[ml.FEATURES] = df[ml.FEATURES].apply(pd.to_numeric, errors="coerce")
    df = df.dropna(subset=ml.FEATURES).reset_index(drop=True)
    if df.empty:
        raise HTTPException(status_code=400, detail="No valid numeric rows found.")
    probs = ml.predict_batch(art, df)
    rows = []
    for i, r in df.iterrows():
        p = round(float(probs[i]) * 100, 1)
        rows.append({
            **{f: float(r[f]) for f in ml.FEATURES},
            "probability_pct": p,
            "prediction": "Likely Placed" if p >= 50 else "Needs Support",
            "eligible": "Yes" if int(r["backlogs"]) == 0 else "No (Backlogs)",
        })
    likely = sum(1 for x in rows if x["probability_pct"] >= 50)
    return {"rows": rows, "total": len(rows), "likely": likely, "support": len(rows) - likely}


# ---- Serve Frontend SPA ----
if os.path.isdir(STATIC_DIR):
    app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/")
def serve_index():
    return FileResponse(os.path.join(STATIC_DIR, "index.html"))
