"""Normalized 12-table SQLite database layer for PlaceWise v7 Blueprint Edition."""
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
from datetime import datetime
import pandas as pd

from backend import config

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.path.join(BASE_DIR, "placewise_v7.db")


def _conn():
    con = sqlite3.connect(DB_PATH, timeout=15)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON;")
    return con


def _now():
    return datetime.now().strftime("%Y-%m-%d %H:%M")


def compute_offer_hmac(verify_code, student_name, company_name, role, issued_at):
    payload = f"{verify_code}|{student_name}|{company_name}|{role}|{issued_at}"
    return hmac.new(config.OFFER_HMAC_SECRET.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).hexdigest()


def init_db():
    with _conn() as con:
        con.executescript("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT UNIQUE NOT NULL,
            full_name TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('student', 'company', 'admin')),
            password_hash TEXT NOT NULL,
            salt TEXT NOT NULL,
            approved INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS candidates (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER UNIQUE NOT NULL,
            name TEXT NOT NULL,
            roll_no TEXT NOT NULL DEFAULT '',
            branch TEXT NOT NULL DEFAULT 'BCA (AI & ML)',
            cgpa REAL NOT NULL,
            backlogs INTEGER NOT NULL,
            internships INTEGER NOT NULL,
            certifications INTEGER NOT NULL,
            projects_count INTEGER NOT NULL,
            communication_score REAL NOT NULL,
            extracurricular_score REAL NOT NULL,
            aptitude_score REAL NOT NULL,
            skills TEXT NOT NULL DEFAULT '',
            placement_prob REAL NOT NULL DEFAULT 0.0,
            verified INTEGER NOT NULL DEFAULT 0,
            sem_history TEXT NOT NULL DEFAULT '[]',
            updated_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS jobs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            company_user_id INTEGER NOT NULL,
            company_name TEXT NOT NULL,
            role TEXT NOT NULL,
            location TEXT NOT NULL,
            openings INTEGER NOT NULL DEFAULT 1,
            min_cgpa REAL NOT NULL,
            min_internships INTEGER NOT NULL,
            min_certifications INTEGER NOT NULL,
            min_projects INTEGER NOT NULL,
            min_communication REAL NOT NULL,
            min_aptitude REAL NOT NULL,
            required_skills TEXT NOT NULL DEFAULT '',
            description TEXT NOT NULL DEFAULT '',
            drive_date TEXT NOT NULL DEFAULT '2026-12-15',
            status TEXT NOT NULL DEFAULT 'Open',
            created_at TEXT NOT NULL,
            FOREIGN KEY (company_user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS applications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            candidate_id INTEGER NOT NULL,
            job_id INTEGER NOT NULL,
            status TEXT NOT NULL DEFAULT 'Applied',
            applied_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            UNIQUE(candidate_id, job_id),
            FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
            FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS interviews (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            application_id INTEGER NOT NULL,
            scheduled_date TEXT NOT NULL,
            scheduled_time TEXT NOT NULL,
            mode TEXT NOT NULL DEFAULT 'Online (Google Meet)',
            meeting_link TEXT NOT NULL DEFAULT '',
            notes TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            application_id INTEGER NOT NULL,
            sender_user_id INTEGER NOT NULL,
            sender_name TEXT NOT NULL,
            sender_role TEXT NOT NULL,
            body TEXT NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS offers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            application_id INTEGER UNIQUE NOT NULL,
            verify_code TEXT UNIQUE NOT NULL,
            student_name TEXT NOT NULL,
            student_email TEXT NOT NULL,
            company_name TEXT NOT NULL,
            role TEXT NOT NULL,
            location TEXT NOT NULL,
            signature TEXT NOT NULL DEFAULT '',
            issued_at TEXT NOT NULL,
            FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            message TEXT NOT NULL,
            is_read INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            actor TEXT NOT NULL,
            action TEXT NOT NULL,
            details TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS email_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            recipient TEXT NOT NULL,
            subject TEXT NOT NULL,
            status TEXT NOT NULL,
            error TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS otp_codes (
            email TEXT PRIMARY KEY,
            code TEXT NOT NULL,
            expires_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS past_drives (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            year INTEGER NOT NULL,
            company_name TEXT NOT NULL,
            role TEXT NOT NULL,
            min_cgpa REAL NOT NULL,
            rounds TEXT NOT NULL,
            selected_count INTEGER NOT NULL,
            key_skills TEXT NOT NULL
        );
        """)
        defaults = {
            "smtp_enabled": "0",
            "smtp_email": "",
            "smtp_password": "",
            "policy_one_offer_cap": "0",
            "policy_max_apps": "10",
        }
        for k, v in defaults.items():
            con.execute("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", (k, v))


def get_table_counts():
    tables = [
        "users", "candidates", "jobs", "applications", "interviews",
        "messages", "offers", "notifications", "audit_logs", "email_logs",
        "settings", "past_drives",
    ]
    out = {}
    with _conn() as con:
        for t in tables:
            out[t] = int(con.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0])
    return out


# ---- Settings & Audit ----
def get_settings():
    with _conn() as con:
        rows = con.execute("SELECT key, value FROM settings").fetchall()
        return {r["key"]: r["value"] for r in rows}


def set_setting(key, value):
    with _conn() as con:
        con.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (key, str(value)))


def add_audit(actor, action, details=""):
    with _conn() as con:
        con.execute(
            "INSERT INTO audit_logs (actor, action, details, created_at) VALUES (?, ?, ?, ?)",
            (actor, action, details, _now()),
        )


def get_audit_logs(limit=60):
    with _conn() as con:
        rows = con.execute("SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
        return [dict(r) for r in rows]


def add_email_log(recipient, subject, status, error=""):
    with _conn() as con:
        con.execute(
            "INSERT INTO email_logs (recipient, subject, status, error, created_at) VALUES (?, ?, ?, ?, ?)",
            (recipient, subject, status, error, _now()),
        )


def get_email_logs(limit=50):
    with _conn() as con:
        rows = con.execute("SELECT * FROM email_logs ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
        return [dict(r) for r in rows]


# ---- OTP Codes ----
def save_otp(email, code, expires_at):
    with _conn() as con:
        con.execute(
            "INSERT OR REPLACE INTO otp_codes (email, code, expires_at) VALUES (?, ?, ?)",
            (email.strip().lower(), code, int(expires_at)),
        )


def get_otp(email):
    with _conn() as con:
        row = con.execute("SELECT * FROM otp_codes WHERE email = ?", (email.strip().lower(),)).fetchone()
        return dict(row) if row else None


def delete_otp(email):
    with _conn() as con:
        con.execute("DELETE FROM otp_codes WHERE email = ?", (email.strip().lower(),))


# ---- Users ----
def create_user(email, full_name, role, password_hash, salt, approved=True):
    with _conn() as con:
        cur = con.execute(
            "INSERT INTO users (email, full_name, role, password_hash, salt, approved, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            (email.strip().lower(), full_name.strip(), role, password_hash, salt, int(bool(approved)), _now()),
        )
        return int(cur.lastrowid)


def update_user_password(email, password_hash, salt):
    with _conn() as con:
        con.execute(
            "UPDATE users SET password_hash = ?, salt = ? WHERE email = ?",
            (password_hash, salt, email.strip().lower()),
        )


def get_user(user_id):
    with _conn() as con:
        row = con.execute("SELECT * FROM users WHERE id = ?", (int(user_id),)).fetchone()
        return dict(row) if row else None


def get_user_by_email(email):
    with _conn() as con:
        row = con.execute("SELECT * FROM users WHERE email = ?", (email.strip().lower(),)).fetchone()
        return dict(row) if row else None


def count_role(role):
    with _conn() as con:
        return int(con.execute("SELECT COUNT(*) FROM users WHERE role = ?", (role,)).fetchone()[0])


def get_all_users():
    with _conn() as con:
        rows = con.execute("SELECT id, email, full_name, role, approved, created_at FROM users ORDER BY id").fetchall()
        return [dict(r) for r in rows]


def get_pending_companies():
    with _conn() as con:
        rows = con.execute(
            "SELECT id, email, full_name, created_at FROM users WHERE role='company' AND approved=0 ORDER BY id DESC"
        ).fetchall()
        return [dict(r) for r in rows]


def approve_user(user_id):
    with _conn() as con:
        con.execute("UPDATE users SET approved = 1 WHERE id = ?", (int(user_id),))
        row = con.execute("SELECT email, full_name FROM users WHERE id = ?", (int(user_id),)).fetchone()
    add_notification(user_id, "Your company account has been approved by the Placement Cell. You can now post roles.")
    return dict(row) if row else None


# ---- Candidates ----
def upsert_candidate(user_id, data):
    now = _now()
    existing = get_candidate_by_user(user_id)
    branch = data.get("branch", "BCA (AI & ML)")
    roll_no = data.get("roll_no", existing["roll_no"] if existing else f"20241BCI{int(user_id):04d}")
    verified = int(data.get("verified", existing["verified"] if existing else 0))
    sem_hist = data.get("sem_history")
    if sem_hist is None:
        if existing:
            sem_hist = existing["sem_history"]
        else:
            p = round(float(data.get("placement_prob", 0.5)) * 100, 1)
            sem_hist = json.dumps([
                {"sem": "Sem 3", "prob": max(20, round(p - 16, 1))},
                {"sem": "Sem 4", "prob": max(25, round(p - 10, 1))},
                {"sem": "Sem 5", "prob": max(30, round(p - 4, 1))},
                {"sem": "Sem 6", "prob": p},
            ])
    elif not isinstance(sem_hist, str):
        sem_hist = json.dumps(sem_hist)

    with _conn() as con:
        if existing:
            con.execute(
                """UPDATE candidates SET name=?, roll_no=?, branch=?, cgpa=?, backlogs=?, internships=?,
                   certifications=?, projects_count=?, communication_score=?, extracurricular_score=?,
                   aptitude_score=?, skills=?, placement_prob=?, verified=?, sem_history=?, updated_at=?
                   WHERE user_id=?""",
                (
                    data["name"], roll_no, branch, float(data["cgpa"]), int(data["backlogs"]), int(data["internships"]),
                    int(data["certifications"]), int(data["projects_count"]), float(data["communication_score"]),
                    float(data["extracurricular_score"]), float(data["aptitude_score"]),
                    data.get("skills", ""), float(data.get("placement_prob", 0.0)), verified, sem_hist, now, int(user_id),
                ),
            )
            return int(existing["id"])
        cur = con.execute(
            """INSERT INTO candidates (user_id, name, roll_no, branch, cgpa, backlogs, internships, certifications,
               projects_count, communication_score, extracurricular_score, aptitude_score,
               skills, placement_prob, verified, sem_history, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                int(user_id), data["name"], roll_no, branch, float(data["cgpa"]), int(data["backlogs"]),
                int(data["internships"]), int(data["certifications"]), int(data["projects_count"]),
                float(data["communication_score"]), float(data["extracurricular_score"]),
                float(data["aptitude_score"]), data.get("skills", ""), float(data.get("placement_prob", 0.0)),
                verified, sem_hist, now,
            ),
        )
        return int(cur.lastrowid)


def toggle_candidate_verified(candidate_id, verified):
    with _conn() as con:
        con.execute("UPDATE candidates SET verified = ? WHERE id = ?", (int(bool(verified)), int(candidate_id)))


def get_candidate_by_user(user_id):
    with _conn() as con:
        row = con.execute(
            "SELECT c.*, u.email FROM candidates c JOIN users u ON u.id = c.user_id WHERE c.user_id = ?",
            (int(user_id),),
        ).fetchone()
        return dict(row) if row else None


def get_all_candidates_list():
    with _conn() as con:
        rows = con.execute(
            "SELECT c.*, u.email FROM candidates c JOIN users u ON u.id = c.user_id ORDER BY c.placement_prob DESC"
        ).fetchall()
        return [dict(r) for r in rows]


def get_all_candidates_df():
    rows = get_all_candidates_list()
    return pd.DataFrame(rows) if rows else pd.DataFrame()


# ---- Jobs ----
def add_job(company_user_id, data):
    with _conn() as con:
        cur = con.execute(
            """INSERT INTO jobs (company_user_id, company_name, role, location, openings,
               min_cgpa, min_internships, min_certifications, min_projects, min_communication,
               min_aptitude, required_skills, description, drive_date, status, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Open', ?)""",
            (
                int(company_user_id), data["company_name"], data["role"], data["location"],
                int(data["openings"]), float(data["min_cgpa"]), int(data["min_internships"]),
                int(data["min_certifications"]), int(data["min_projects"]), float(data["min_communication"]),
                float(data["min_aptitude"]), data.get("required_skills", ""), data.get("description", ""),
                data.get("drive_date", "2026-12-18"), _now(),
            ),
        )
        return int(cur.lastrowid)


def get_job(job_id):
    with _conn() as con:
        row = con.execute("SELECT * FROM jobs WHERE id = ?", (int(job_id),)).fetchone()
        return dict(row) if row else None


def get_jobs_by_user(company_user_id):
    with _conn() as con:
        rows = con.execute(
            "SELECT * FROM jobs WHERE company_user_id = ? ORDER BY id DESC", (int(company_user_id),)
        ).fetchall()
        return [dict(r) for r in rows]


def get_open_jobs():
    with _conn() as con:
        rows = con.execute("SELECT * FROM jobs WHERE status = 'Open' ORDER BY id DESC").fetchall()
        return [dict(r) for r in rows]


def get_all_jobs():
    with _conn() as con:
        rows = con.execute("SELECT * FROM jobs ORDER BY id DESC").fetchall()
        return [dict(r) for r in rows]


def set_job_status(job_id, status):
    with _conn() as con:
        con.execute("UPDATE jobs SET status = ? WHERE id = ?", (status, int(job_id)))


# ---- Applications & Signed Offers ----
def apply_to_job(candidate_id, job_id):
    now = _now()
    with _conn() as con:
        try:
            con.execute(
                "INSERT INTO applications (candidate_id, job_id, status, applied_at, updated_at) VALUES (?, ?, 'Applied', ?, ?)",
                (int(candidate_id), int(job_id), now, now),
            )
        except sqlite3.IntegrityError:
            return None
        cand = con.execute("SELECT name, user_id FROM candidates WHERE id = ?", (int(candidate_id),)).fetchone()
        job = con.execute(
            "SELECT j.company_user_id, j.role, j.company_name, u.email AS company_email "
            "FROM jobs j JOIN users u ON u.id = j.company_user_id WHERE j.id = ?",
            (int(job_id),),
        ).fetchone()
    if cand and job:
        add_notification(job["company_user_id"], f"New application: {cand['name']} applied for {job['role']}.")
        return {"student_name": cand["name"], "company_email": job["company_email"], "company_name": job["company_name"], "role": job["role"]}
    return {}


def get_applications_for_candidate(candidate_id):
    with _conn() as con:
        rows = con.execute(
            """SELECT a.id AS app_id, a.job_id, a.status, a.applied_at, a.updated_at,
                      j.company_name, j.role, j.location, j.required_skills,
                      o.verify_code, o.signature
               FROM applications a
               JOIN jobs j ON j.id = a.job_id
               LEFT JOIN offers o ON o.application_id = a.id
               WHERE a.candidate_id = ? ORDER BY a.id DESC""",
            (int(candidate_id),),
        ).fetchall()
        return [dict(r) for r in rows]


def get_applications_for_job(job_id):
    with _conn() as con:
        rows = con.execute(
            """SELECT a.id AS app_id, a.candidate_id, a.job_id, a.status, a.applied_at, a.updated_at,
                      c.name, c.cgpa, c.backlogs, c.internships, c.projects_count, c.aptitude_score,
                      c.communication_score, c.placement_prob, c.skills, c.user_id, c.verified, c.branch,
                      u.email, o.verify_code, o.signature
               FROM applications a
               JOIN candidates c ON c.id = a.candidate_id
               JOIN users u ON u.id = c.user_id
               LEFT JOIN offers o ON o.application_id = a.id
               WHERE a.job_id = ? ORDER BY c.placement_prob DESC""",
            (int(job_id),),
        ).fetchall()
        return [dict(r) for r in rows]


def get_applications_for_company_user(company_user_id):
    with _conn() as con:
        rows = con.execute(
            """SELECT a.id AS app_id, a.job_id, a.status, a.applied_at, j.role, c.name, c.cgpa,
                      c.placement_prob, c.verified, u.email
               FROM applications a
               JOIN jobs j ON j.id = a.job_id
               JOIN candidates c ON c.id = a.candidate_id
               JOIN users u ON u.id = c.user_id
               WHERE j.company_user_id = ? ORDER BY a.id DESC""",
            (int(company_user_id),),
        ).fetchall()
        return [dict(r) for r in rows]


def get_all_applications():
    with _conn() as con:
        rows = con.execute(
            """SELECT a.id AS app_id, a.candidate_id, a.job_id, a.status, a.applied_at,
                      j.company_name, j.role, c.name AS candidate_name
               FROM applications a
               JOIN jobs j ON j.id = a.job_id
               JOIN candidates c ON c.id = a.candidate_id
               ORDER BY a.id DESC"""
        ).fetchall()
        return [dict(r) for r in rows]


def set_application_status(app_id, status):
    now = _now()
    with _conn() as con:
        prev_row = con.execute("SELECT status FROM applications WHERE id = ?", (int(app_id),)).fetchone()
        prev_status = prev_row["status"] if prev_row else "Applied"
        con.execute("UPDATE applications SET status = ?, updated_at = ? WHERE id = ?", (status, now, int(app_id)))
        row = con.execute(
            """SELECT c.user_id, c.name AS student_name, u.email AS student_email,
                      j.company_name, j.role, j.location
               FROM applications a
               JOIN candidates c ON c.id = a.candidate_id
               JOIN users u ON u.id = c.user_id
               JOIN jobs j ON j.id = a.job_id
               WHERE a.id = ?""",
            (int(app_id),),
        ).fetchone()
        offer_code = None
        if row and status == "Offer":
            existing_offer = con.execute("SELECT verify_code FROM offers WHERE application_id = ?", (int(app_id),)).fetchone()
            if existing_offer:
                offer_code = existing_offer["verify_code"]
            else:
                offer_code = f"PW-{datetime.now().year}-{secrets.token_hex(3).upper()}"
                sig = compute_offer_hmac(offer_code, row["student_name"], row["company_name"], row["role"], now)
                con.execute(
                    """INSERT INTO offers (application_id, verify_code, student_name, student_email,
                       company_name, role, location, signature, issued_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (int(app_id), offer_code, row["student_name"], row["student_email"],
                     row["company_name"], row["role"], row["location"], sig, now),
                )
    if row:
        msg = f"Application update: {row['company_name']} ({row['role']}) moved to {status}."
        if offer_code:
            msg += f" Signed Offer Letter issued (ID: {offer_code})."
        add_notification(row["user_id"], msg)
        return {**dict(row), "status": status, "prev_status": prev_status, "verify_code": offer_code}
    return None


def get_offer_by_code(code):
    with _conn() as con:
        row = con.execute("SELECT * FROM offers WHERE UPPER(verify_code) = ?", (code.strip().upper(),)).fetchone()
        if not row:
            return None
        d = dict(row)
        expected = compute_offer_hmac(d["verify_code"], d["student_name"], d["company_name"], d["role"], d["issued_at"])
        d["hmac_valid"] = hmac.compare_digest(d.get("signature", ""), expected)
        return d


def get_all_offers():
    with _conn() as con:
        rows = con.execute("SELECT * FROM offers ORDER BY id DESC").fetchall()
        return [dict(r) for r in rows]


# ---- Interviews ----
def schedule_interview(app_id, date_str, time_str, mode, meeting_link, notes=""):
    with _conn() as con:
        cur = con.execute(
            """INSERT INTO interviews (application_id, scheduled_date, scheduled_time, mode, meeting_link, notes, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (int(app_id), date_str, time_str, mode, meeting_link, notes, _now()),
        )
        con.execute("UPDATE applications SET status = 'Interview', updated_at = ? WHERE id = ?", (_now(), int(app_id)))
        row = con.execute(
            """SELECT c.user_id, c.name AS student_name, u.email AS student_email, j.company_name, j.role
               FROM applications a
               JOIN candidates c ON c.id = a.candidate_id
               JOIN users u ON u.id = c.user_id
               JOIN jobs j ON j.id = a.job_id
               WHERE a.id = ?""",
            (int(app_id),),
        ).fetchone()
    if row:
        add_notification(
            row["user_id"],
            f"Interview scheduled: {row['company_name']} ({row['role']}) on {date_str} at {time_str} ({mode}).",
        )
        return {"id": int(cur.lastrowid), **dict(row)}
    return {"id": int(cur.lastrowid)}


def get_interviews_for_candidate(candidate_id):
    with _conn() as con:
        rows = con.execute(
            """SELECT i.*, j.company_name, j.role, j.location
               FROM interviews i
               JOIN applications a ON a.id = i.application_id
               JOIN jobs j ON j.id = a.job_id
               WHERE a.candidate_id = ?
               ORDER BY i.scheduled_date ASC, i.scheduled_time ASC""",
            (int(candidate_id),),
        ).fetchall()
        return [dict(r) for r in rows]


def get_interviews_for_company(company_user_id):
    with _conn() as con:
        rows = con.execute(
            """SELECT i.*, j.role, c.name AS candidate_name, u.email AS candidate_email
               FROM interviews i
               JOIN applications a ON a.id = i.application_id
               JOIN jobs j ON j.id = a.job_id
               JOIN candidates c ON c.id = a.candidate_id
               JOIN users u ON u.id = c.user_id
               WHERE j.company_user_id = ?
               ORDER BY i.scheduled_date ASC, i.scheduled_time ASC""",
            (int(company_user_id),),
        ).fetchall()
        return [dict(r) for r in rows]


def get_all_interviews():
    with _conn() as con:
        rows = con.execute(
            """SELECT i.*, j.company_name, j.role, c.name AS candidate_name
               FROM interviews i
               JOIN applications a ON a.id = i.application_id
               JOIN jobs j ON j.id = a.job_id
               JOIN candidates c ON c.id = a.candidate_id
               ORDER BY i.scheduled_date ASC"""
        ).fetchall()
        return [dict(r) for r in rows]


# ---- Direct Chat Messages ----
def add_message(app_id, sender_user_id, sender_name, sender_role, body):
    with _conn() as con:
        cur = con.execute(
            """INSERT INTO messages (application_id, sender_user_id, sender_name, sender_role, body, created_at)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (int(app_id), int(sender_user_id), sender_name, sender_role, body.strip(), _now()),
        )
        return int(cur.lastrowid)


def get_messages(app_id):
    with _conn() as con:
        rows = con.execute(
            "SELECT * FROM messages WHERE application_id = ? ORDER BY id ASC", (int(app_id),)
        ).fetchall()
        return [dict(r) for r in rows]


# ---- Past Drives Archive ----
def seed_past_drives():
    with _conn() as con:
        cnt = con.execute("SELECT COUNT(*) FROM past_drives").fetchone()[0]
        if cnt > 0:
            return
        rows = [
            (2025, "Infosys", "Systems Engineer", 6.5, "Aptitude + Technical + HR", 28, "Python,Java,SQL"),
            (2025, "TCS Digital", "Graduate Trainee", 7.0, "NQT + Technical + Managerial", 22, "Python,SQL,Data Analysis"),
            (2025, "Wipro", "Project Engineer", 6.0, "Online Test + Technical + HR", 31, "Java,HTML/CSS,SQL"),
            (2025, "Accenture", "Associate Software Engineer", 6.5, "Cognitive + Coding + HR", 25, "Python,Cloud Basics,Git"),
            (2025, "Capgemini", "Analyst", 6.5, "Pseudocode + Game + Technical", 19, "Java,SQL,Software Testing"),
            (2025, "Deloitte USI", "Associate Analyst", 7.5, "Aptitude + Case + Technical", 14, "SQL,Excel,Power BI,Communication"),
            (2025, "Zoho Corp", "Software Developer", 7.0, "C/Python Coding + Low-Level Design + HR", 9, "Python,C++,Java,SQL"),
            (2025, "EY GDS", "Technology Risk Analyst", 7.0, "Aptitude + Group Case + Technical", 15, "SQL,Excel,Cybersecurity,Communication"),
            (2024, "Cognizant", "Programmer Analyst", 6.5, "GenC Test + Technical + HR", 24, "Python,SQL,Java"),
            (2024, "IBM India", "Associate Developer", 7.0, "Coding + Technical + HR", 16, "Python,Cloud Basics,Linux,Git"),
            (2024, "LTIMindtree", "Graduate Engineer", 6.5, "Online Test + 2 Interviews", 18, "Java,JavaScript,HTML/CSS"),
            (2024, "Mu Sigma", "Trainee Decision Scientist", 7.2, "Aptitude + Video + Case", 11, "Python,Data Analysis,SQL,Excel"),
            (2024, "Oracle India", "Associate Applications Dev", 7.8, "Coding + DBMS + Technical + HR", 8, "SQL,Java,Python,Cloud Basics"),
            (2024, "KPMG India", "Data & Analytics Trainee", 7.2, "Aptitude + Case Study + Panel", 12, "SQL,Power BI,Excel,Data Analysis"),
            (2024, "Freshworks", "Junior Frontend Engineer", 7.0, "JS Coding + UI Round + Cultural", 7, "JavaScript,React,HTML/CSS,Git"),
            (2023, "SAP Labs India", "Scholar Associate", 8.0, "Coding + Algorithms + 2 Tech Rounds", 6, "Python,Java,Machine Learning,SQL"),
            (2023, "Bosch Global", "Associate Software Engineer", 7.0, "Aptitude + Embedded/CS + HR", 14, "C++,Python,Linux,Networking"),
            (2023, "PwC Acceleration", "Junior Tech Consultant", 7.0, "Case + Technical + Partner Round", 13, "SQL,Cloud Basics,Power BI,Communication"),
            (2023, "HCLTech", "Graduate Engineer Trainee", 6.5, "Online Test + Technical + HR", 26, "Java,Networking,Linux,SQL"),
            (2023, "Persistent Systems", "Software Engineer", 7.2, "Coding + System Basics + HR", 11, "Python,FastAPI,React,Git"),
            (2022, "Tech Mahindra", "Associate Software Engineer", 6.0, "Aptitude + Essay + Technical + HR", 29, "Java,SQL,Software Testing"),
            (2022, "Mphasis", "Associate Software Engineer", 6.5, "AMCAT + Technical + HR", 17, "Python,SQL,Cloud Basics,Git"),
        ]
        con.executemany(
            "INSERT INTO past_drives (year, company_name, role, min_cgpa, rounds, selected_count, key_skills) VALUES (?, ?, ?, ?, ?, ?, ?)",
            rows,
        )


def get_past_drives():
    with _conn() as con:
        rows = con.execute("SELECT * FROM past_drives ORDER BY year DESC, selected_count DESC").fetchall()
        return [dict(r) for r in rows]


# ---- Notifications ----
def add_notification(user_id, message):
    with _conn() as con:
        con.execute(
            "INSERT INTO notifications (user_id, message, is_read, created_at) VALUES (?, ?, 0, ?)",
            (int(user_id), message, _now()),
        )


def get_notifications(user_id):
    with _conn() as con:
        rows = con.execute(
            "SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 40",
            (int(user_id),),
        ).fetchall()
        return [dict(r) for r in rows]


def count_unread(user_id):
    with _conn() as con:
        return int(
            con.execute("SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = 0", (int(user_id),)).fetchone()[0]
        )


def mark_all_read(user_id):
    with _conn() as con:
        con.execute("UPDATE notifications SET is_read = 1 WHERE user_id = ?", (int(user_id),))


def reset_all():
    with _conn() as con:
        for tbl in ["messages", "offers", "interviews", "notifications", "applications", "jobs", "candidates", "audit_logs", "email_logs"]:
            con.execute(f"DELETE FROM {tbl}")
        con.execute("DELETE FROM users WHERE role != 'admin'")
