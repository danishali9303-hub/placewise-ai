"""Transparent matching engine, Counterfactual Minimum Path, Safe/Target/Dream tags,
PDF/TXT Resume ATS Tailor, JD Auto-Filler, AI Mock Interview Evaluator, Recruiter Qs, and Copilot."""
import io
import re
from backend import config


def split_skills(raw):
    if not raw:
        return []
    return [s.strip() for s in str(raw).split(",") if s.strip()]


def skill_match(cand_skills, req_skills):
    need = split_skills(req_skills)
    if not need:
        return 100.0, [], []
    have_map = {s.lower(): s for s in split_skills(cand_skills)}
    matched = [s for s in need if s.lower() in have_map]
    missing = [s for s in need if s.lower() not in have_map]
    pct = round(len(matched) / len(need) * 100, 1)
    return pct, matched, missing


def check_match(cand, job):
    checks = [
        ("CGPA", float(cand["cgpa"]) >= float(job["min_cgpa"]), f"CGPA ≥ {job['min_cgpa']:g}",
         f"Raise CGPA by +{max(0, round(float(job['min_cgpa']) - float(cand['cgpa']), 2)):g}"),
        ("Internships", int(cand["internships"]) >= int(job["min_internships"]), f"Internships ≥ {job['min_internships']}",
         f"Add +{max(0, int(job['min_internships']) - int(cand['internships']))} internship(s)"),
        ("Certifications", int(cand["certifications"]) >= int(job["min_certifications"]), f"Certifications ≥ {job['min_certifications']}",
         f"Earn +{max(0, int(job['min_certifications']) - int(cand['certifications']))} certification(s)"),
        ("Projects", int(cand["projects_count"]) >= int(job["min_projects"]), f"Projects ≥ {job['min_projects']}",
         f"Build +{max(0, int(job['min_projects']) - int(cand['projects_count']))} project(s)"),
        ("Communication", float(cand["communication_score"]) >= float(job["min_communication"]), f"Communication ≥ {job['min_communication']:g}",
         f"Raise Communication by +{max(0, round(float(job['min_communication']) - float(cand['communication_score']), 1)):g}"),
        ("Aptitude", float(cand["aptitude_score"]) >= float(job["min_aptitude"]), f"Aptitude ≥ {job['min_aptitude']:g}",
         f"Raise Aptitude by +{max(0, round(float(job['min_aptitude']) - float(cand['aptitude_score']), 1)):g}"),
    ]
    met = sum(1 for _, ok, _, _ in checks if ok)
    missing = [desc for _, ok, desc, _ in checks if not ok]
    cf_steps = [cf for _, ok, _, cf in checks if not ok]
    percent = round(met / 6 * 100, 1)
    blocked = int(cand["backlogs"]) > 0
    if blocked:
        cf_steps.insert(0, f"Clear {int(cand['backlogs'])} active backlog(s)")

    sk_pct, matched_skills, missing_skills = skill_match(cand.get("skills", ""), job.get("required_skills", ""))
    if sk_pct < config.MIN_SKILL_COVERAGE * 100 and missing_skills:
        need_more = max(1, int(len(split_skills(job.get("required_skills", ""))) * 0.5 + 0.999) - len(matched_skills))
        cf_steps.append(f"Learn {need_more} skill(s): {', '.join(missing_skills[:need_more])}")

    prob_pct = round(float(cand.get("placement_prob", 0.0)) * 100, 1)
    final_score = round(config.WEIGHT_SKILL * sk_pct + config.WEIGHT_PROB * prob_pct, 1)
    eligible = (not blocked) and (met == 6) and (sk_pct >= config.MIN_SKILL_COVERAGE * 100)

    if eligible and final_score >= 78:
        tier = "Safe"
    elif eligible:
        tier = "Target"
    elif len(cf_steps) <= 2:
        tier = "Dream"
    else:
        tier = "Stretch"

    return {
        "eligible": eligible,
        "tier": tier,
        "blocked_by_backlogs": blocked,
        "met": met,
        "percent": percent,
        "missing": missing,
        "counterfactual": cf_steps,
        "skill_percent": sk_pct,
        "matched_skills": matched_skills,
        "missing_skills": missing_skills,
        "prob_percent": prob_pct,
        "final_score": final_score,
        "formula_text": f"{config.WEIGHT_SKILL} × {sk_pct:.1f}% + {config.WEIGHT_PROB} × {prob_pct:.1f}% = {final_score:.1f}",
    }


def rank_candidates(job, cands_list):
    rows = []
    for c in cands_list or []:
        res = check_match(c, job)
        rows.append({**c, **res})
    rows.sort(key=lambda r: (r["eligible"], r["final_score"], r["percent"]), reverse=True)
    return rows


def rank_jobs(cand, jobs_list):
    rows = []
    for j in jobs_list or []:
        res = check_match(cand, j)
        rows.append({**j, **res})
    rows.sort(key=lambda r: (r["eligible"], r["final_score"], r["percent"]), reverse=True)
    return rows


def parse_jd_autofill(jd_text):
    """Extracts structured job criteria (role, CGPA, location, openings, skills) from raw JD text."""
    txt = (jd_text or "").strip()
    low = txt.lower()
    skills = []
    for sk in config.SKILLS:
        esc_sk = re.escape(sk.lower())
        if re.search(rf"(?<![a-z0-9]){esc_sk}(?![a-z0-9])", low):
            skills.append(sk)

    cgpa = 7.0
    m_cg = re.search(r"(\d\.\d{1,2})\s*(?:cgpa|gpa|\+)", low) or re.search(r"cgpa\s*(?:of|>=|:|at least)?\s*(\d(?:\.\d{1,2})?)", low)
    if m_cg:
        val = float(m_cg.group(1))
        if 5.0 <= val <= 10.0:
            cgpa = round(val, 1)

    openings = 5
    m_op = re.search(r"(\d{1,2})\s*(?:openings|seats|positions|vacancies|hires)", low)
    if m_op:
        openings = max(1, min(50, int(m_op.group(1))))

    location = "Bengaluru"
    for city in ["Bengaluru", "Bangalore", "Hyderabad", "Pune", "Chennai", "Mumbai", "Mysuru", "Remote"]:
        if city.lower() in low:
            location = "Bengaluru" if city == "Bangalore" else city
            break

    role = "Software Engineer Trainee"
    role_hints = [
        ("Junior ML Engineer", ["machine learning", "ml engineer", "ai engineer"]),
        ("Python Backend Developer", ["backend", "fastapi", "python developer"]),
        ("Data Analyst Trainee", ["data analyst", "power bi", "analytics"]),
        ("Full-Stack Web Developer", ["full-stack", "full stack", "react", "frontend"]),
        ("DevOps Junior Engineer", ["devops", "docker", "kubernetes", "ci/cd"]),
        ("Cloud Support Associate", ["cloud", "aws", "azure"]),
        ("Cybersecurity Analyst", ["cybersecurity", "security analyst"]),
        ("QA Automation Engineer", ["qa", "testing", "automation"]),
    ]
    for title, kws in role_hints:
        if any(k in low for k in kws):
            role = title
            break

    return {
        "role": role,
        "location": location,
        "openings": openings,
        "min_cgpa": cgpa,
        "required_skills": skills or ["Python", "SQL"],
    }


def extract_text_from_upload(filename, raw_bytes):
    if filename and filename.lower().endswith(".pdf"):
        try:
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(raw_bytes))
            return "\n".join((p.extract_text() or "") for p in reader.pages)
        except Exception:
            pass
    return raw_bytes.decode("utf-8", errors="ignore")


def parse_resume(text, target_job=None):
    if not text:
        return {"skills": [], "ats_score": 0, "sections_found": [], "word_count": 0, "job_match": None}
    lower = text.lower()
    found_skills = []
    for skill in config.SKILLS:
        escaped = re.escape(skill.lower())
        if re.search(rf"(?<![a-z0-9]){escaped}(?![a-z0-9])", lower):
            found_skills.append(skill)

    sections = []
    for sec, kw in [
        ("Education", ["education", "bca", "b.tech", "university", "cgpa"]),
        ("Projects", ["projects", "project", "github", "built"]),
        ("Experience / Internships", ["experience", "internship", "intern", "worked"]),
        ("Skills", ["skills", "technologies", "tools"]),
        ("Contact / Links", ["linkedin", "github", "@", "phone"]),
    ]:
        if any(k in lower for k in kw):
            sections.append(sec)

    words = len(re.findall(r"\w+", text))
    score = min(100, len(found_skills) * 9 + len(sections) * 10 + (12 if words >= 120 else 5))

    job_match = None
    if target_job:
        sk_pct, matched, missing = skill_match(",".join(found_skills), target_job.get("required_skills", ""))
        job_match = {
            "role": target_job["role"],
            "company": target_job["company_name"],
            "ats_job_score": round(0.7 * sk_pct + 0.3 * score, 1),
            "matched_keywords": matched,
            "missing_keywords": missing,
        }

    return {
        "skills": found_skills,
        "ats_score": int(score),
        "sections_found": sections,
        "word_count": int(words),
        "job_match": job_match,
    }


def generate_recruiter_questions(cand_name, skills_csv, role):
    skills = split_skills(skills_csv)
    bank = {
        "Python": "Walk me through how Python handles memory management and when you would choose generators over lists.",
        "SQL": "Explain the difference between INNER JOIN, LEFT JOIN, and window functions like ROW_NUMBER().",
        "Machine Learning": "Why is Macro-F1 preferred over raw accuracy on imbalanced classification datasets?",
        "Deep Learning": "How do you diagnose and fix overfitting when validation loss diverges from training loss?",
        "Data Analysis": "Describe a messy dataset you cleaned in Pandas — how did you handle missing values and outliers?",
        "Java": "Compare abstract classes vs interfaces in Java and explain HashMap collision resolution.",
        "JavaScript": "Explain the JavaScript event loop and how async/await handles rejected promises.",
        "React": "How do useEffect dependencies work, and how do you prevent unnecessary re-renders?",
        "FastAPI": "How does FastAPI validate request payloads using Pydantic and handle dependency injection?",
        "Docker": "Explain the difference between a Docker image and a container, and how multi-stage builds shrink image size.",
        "Cloud Basics": "What is the principle of least privilege in IAM, and how would you host a stateless REST API?",
        "Software Testing": "Compare unit testing, integration testing, and regression testing with an example from your project.",
    }
    qs = []
    for sk in skills:
        if sk in bank and len(qs) < 3:
            qs.append({"topic": sk, "question": bank[sk]})
    while len(qs) < 3:
        qs.append({"topic": "Core CS", "question": f"Walk us through the architecture and biggest technical challenge in your flagship project for the {role} role."})
    qs.append({"topic": "Behavioral (STAR)", "question": f"Tell us about a tight deadline on a team project — how did {cand_name.split()[0]} resolve blockers?"})
    return qs


def evaluate_mock_interview(role, answers):
    tech_kw = ["python", "sql", "model", "data", "api", "database", "test", "project", "accuracy", "f1", "cloud", "docker", "git", "time complexity", "scalable", "optimized", "result"]
    total_score = 0
    feedback = []
    for idx, ans in enumerate(answers, 1):
        txt = (ans or "").strip()
        words = len(re.findall(r"\w+", txt))
        low = txt.lower()
        hits = [k for k in tech_kw if k in low]
        sc = min(100, (45 if words >= 25 else words * 1.8) + min(35, len(hits) * 9) + (20 if any(w in low for w in ["because", "therefore", "result", "improved", "built"]) else 8))
        sc = int(round(sc))
        total_score += sc
        tip = "Strong technical depth and clear structure." if sc >= 75 else "Add concrete metrics, technical keywords, and a STAR outcome (Situation -> Action -> Result)."
        feedback.append({"q_num": idx, "score": sc, "words": words, "keywords_hit": hits[:4], "tip": tip})
    overall = int(round(total_score / max(1, len(answers))))
    return {"role": role, "overall_score": overall, "items": feedback}


def career_copilot_reply(question, cand, ranked_jobs, contribs, tips):
    q = (question or "").lower()
    prob = round(float(cand["placement_prob"]) * 100, 1)
    elig = [j for j in ranked_jobs if j["eligible"]]
    dream = [j for j in ranked_jobs if j["tier"] == "Dream"]
    top_neg = [c for c in contribs if c["impact"] < 0][:2]
    top_pos = [c for c in contribs if c["impact"] > 0][:2]

    if any(w in q for w in ["backlog", "eligible", "eligibility"]):
        if int(cand["backlogs"]) > 0:
            return f"You have {cand['backlogs']} active backlog(s), which blocks campus hiring. Clearing them immediately unlocks matching across open roles."
        return f"You have 0 active backlogs and pass the eligibility gate. You are currently eligible for {len(elig)} out of {len(ranked_jobs)} open campus roles."

    if any(w in q for w in ["why", "score", "explain", "xai"]):
        pos_txt = ", ".join(f"{c['label']} ({c['impact']:+.2f})" for c in top_pos) or "none yet"
        neg_txt = ", ".join(f"{c['label']} ({c['impact']:+.2f})" for c in top_neg) or "none — strong across all features."
        return f"Your ML placement readiness is {prob}%.\n- Top strengths: {pos_txt}\n- Main drags: {neg_txt}\nOpen the Trajectory Sandbox to test exact gains."

    if any(w in q for w in ["improve", "boost", "fast", "tip", "plan", "unlock"]):
        if tips:
            lines = "\n".join(f"- {t['action']} -> {t['new_prob']}% ({t['delta']:+.1f}%)" for t in tips[:3])
            return f"Your highest-ROI improvements calculated by the ML ensemble:\n{lines}"
        return f"You are already at {prob}% — focus on mock interviews and applying to your Safe/Target roles."

    if any(w in q for w in ["company", "job", "apply", "target", "dream", "safe"]):
        if elig:
            top3 = "\n".join(f"- [{j['tier']}] {j['company_name']} — {j['role']} (Match Score {j['final_score']})" for j in elig[:3])
            return f"Your top matched campus roles:\n{top3}"
        if dream:
            nxt = dream[0]
            return f"Closest Dream role to unlock: {nxt['company_name']} ({nxt['role']}). Minimum path: {' + '.join(nxt['counterfactual'])}."
        return "Open Role Matches & Unlock Paths to see exact steps needed to unlock your first campus role."

    top_tip = f"{tips[0]['action']} ({tips[0]['delta']:+.1f}%)" if tips else "Practice in the AI Mock Interview Room"
    return (
        f"Hi {cand['name'].split()[0]}. Live snapshot:\n"
        f"- ML Readiness: {prob}% ({len(elig)}/{len(ranked_jobs)} roles eligible)\n"
        f"- Top Priority: {top_tip}\n"
        f"Ask me about 'why is my score this way', 'which companies should I target', or 'how to improve fastest'."
    )
