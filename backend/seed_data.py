"""Seeds the sweet-spot campus dataset: 250 diverse students (with deliberate edge-case personas),
45 companies (42 approved + 3 pending), 100 open roles, interviews, direct chats, and HMAC-signed offers."""
import json
import random
from backend import auth, config, database as db, matching as mt, ml_engine as ml

FIRST_NAMES = [
    "Aarav", "Diya", "Rohan", "Meera", "Sneha", "Kabir", "Ananya", "Vikram", "Imran", "Karthik",
    "Fatima", "Priya", "Siddharth", "Arjun", "Kavya", "Nikhil", "Pooja", "Rahul", "Shreya", "Varun",
    "Nisha", "Aditya", "Riya", "Pranav", "Tanvi", "Harsh", "Aisha", "Dev", "Neha", "Kiran",
    "Swathi", "Yash", "Deepika", "Surya", "Bhavna", "Akash", "Lakshmi", "Manish", "Sana", "Gaurav",
    "Divya", "Ishaan", "Meghna", "Tarun", "Pallavi", "Abhishek", "Ritika", "Zaid", "Nandini", "Kunal",
]
LAST_NAMES = [
    "Kumar", "Menon", "Shetty", "Iyer", "Reddy", "Verma", "Nair", "Gowda", "Khan", "Sheikh",
    "Hegde", "Rao", "Sharma", "Patel", "Desai", "Kulkarni", "Joshi", "Bhat", "Pillai", "Choudhary",
    "Sinha", "Agarwal", "Banerjee", "Chatterjee", "Kapoor", "Malhotra", "Das", "Murthy", "Kamath", "Pai",
]
BRANCHES = ["BCA (AI & ML)", "BCA Cloud & DevOps", "BCA Data Science", "BCA General"]

COMPANY_LIST = [
    ("TechNova Solutions", "Bengaluru"), ("DataBridge Analytics", "Bengaluru"), ("CloudKart Systems", "Hyderabad"),
    ("FinEdge AI Labs", "Bengaluru"), ("GreenLeaf Infotech", "Mysuru"), ("ZestStack Digital", "Bengaluru"),
    ("NexaCore Technologies", "Bengaluru"), ("QuantumLeap Software", "Pune"), ("Veritas Data Systems", "Bengaluru"),
    ("BluePeak Cloud", "Hyderabad"), ("PixelForge Interactive", "Bengaluru"), ("Synapse AI Works", "Bengaluru"),
    ("OrbitPay Fintech", "Bengaluru"), ("CyberShield Networks", "Chennai"), ("MetricPulse BI", "Bengaluru"),
    ("CodeCraft Studios", "Pune"), ("ApexGrid Systems", "Bengaluru"), ("Stratos DevOps", "Hyderabad"),
    ("NovaHealth Tech", "Bengaluru"), ("SwiftCart Logistics AI", "Bengaluru"), ("Vertex Automation", "Chennai"),
    ("Lumina Insights", "Bengaluru"), ("HyperScale Labs", "Bengaluru"), ("Kinetix Mobility Tech", "Bengaluru"),
    ("TrueNorth Consulting", "Mumbai"), ("CoreLogic India", "Bengaluru"), ("BrightWave Digital", "Mysuru"),
    ("AeroSense Analytics", "Bengaluru"), ("OmniServe Cloud", "Hyderabad"), ("Vanguard QA Labs", "Bengaluru"),
    ("PulseMatrix AI", "Bengaluru"), ("Zenith Enterprise Tech", "Bengaluru"),
    ("IndusWave Robotics", "Bengaluru"), ("Skyline FinTech", "Mumbai"), ("Deccan CloudWorks", "Hyderabad"),
    ("PrismLogic Systems", "Pune"), ("ClearSight AI", "Bengaluru"), ("Catalyst DataCorp", "Chennai"),
    ("VectorGrid Labs", "Bengaluru"), ("Helios CyberDefense", "Bengaluru"), ("Trident Digital", "Bengaluru"),
    ("CrestPoint Software", "Mysuru"),
    # 3 Pending Approval Companies for Placement Cell Governance Queue
    ("Aurora Quantum Labs", "Bengaluru"), ("NextGen Mobility AI", "Hyderabad"), ("Veloce Payments", "Mumbai"),
]

ROLE_TEMPLATES = [
    ("Python Backend Developer", 7.0, 1, 1, 2, 6.0, 60, "Python,SQL,Git,FastAPI"),
    ("Junior ML Engineer", 8.0, 2, 2, 3, 7.2, 72, "Python,Machine Learning,SQL,Git"),
    ("Data Analyst Trainee", 7.2, 1, 1, 2, 6.5, 64, "Python,SQL,Data Analysis,Excel,Power BI"),
    ("Cloud Support Associate", 6.5, 0, 1, 1, 5.5, 55, "Cloud Basics,Networking,Linux"),
    ("Full-Stack Web Developer", 7.3, 1, 1, 2, 6.5, 65, "JavaScript,React,HTML/CSS,Python"),
    ("QA Automation Engineer", 6.0, 0, 0, 1, 5.2, 50, "Software Testing,Java,Git"),
    ("DevOps Junior Engineer", 7.4, 1, 2, 2, 6.2, 62, "Docker,Linux,Cloud Basics,Git"),
    ("AI Research Intern", 8.4, 2, 2, 3, 7.5, 76, "Python,Machine Learning,Deep Learning"),
    ("Database & BI Developer", 6.8, 0, 1, 2, 6.0, 58, "SQL,Power BI,Excel,MongoDB"),
    ("Cybersecurity Analyst", 7.1, 1, 1, 2, 6.2, 63, "Cybersecurity,Networking,Linux"),
]


def seed_demo_data(force=False):
    db.init_db()
    auth.ensure_admin()
    db.seed_past_drives()
    if not force and (db.count_role("student") or db.count_role("company")):
        return False
    if force:
        db.reset_all()

    art = ml.get_artifacts()
    rng = random.Random(2026)

    stu_hash, stu_salt = auth.hash_password(config.DEMO_STUDENT_PASSWORD)
    co_hash, co_salt = auth.hash_password(config.DEMO_COMPANY_PASSWORD)

    # 8 Deliberate Viva Personas covering strong, backlog-blocked, split-signal borderline, builder, and soft-skill edge cases
    featured = [
        # s1: Flagship AI & ML Topper (High Confidence 6/6)
        ("Aarav Kumar", "BCA (AI & ML)", 8.6, 0, 2, 3, 3, 8.3, 7.4, 85, "Python,SQL,Machine Learning,Git,Data Analysis,FastAPI", 1),
        # s2: Solid Data Science Profile
        ("Diya Menon", "BCA Data Science", 7.8, 0, 1, 2, 2, 7.4, 6.5, 74, "Python,SQL,Excel,Power BI,Data Analysis,Communication", 1),
        # s3: Developing General Track
        ("Rohan Shetty", "BCA General", 6.6, 0, 0, 1, 1, 5.6, 4.8, 56, "Java,HTML/CSS,Software Testing,Git", 0),
        # s4: High-CGPA Backlog Blocker (shows eligibility gate + counterfactual unlock)
        ("Meera Iyer", "BCA (AI & ML)", 8.1, 1, 1, 2, 2, 7.6, 6.8, 76, "Python,Data Analysis,Excel,SQL,Machine Learning", 0),
        # s5: #1 Batch Rank Flagship Student
        ("Sneha Reddy", "BCA (AI & ML)", 9.3, 0, 3, 4, 4, 8.9, 8.2, 93, "Python,Machine Learning,Deep Learning,SQL,Git,Docker,FastAPI", 1),
        # s6: Borderline Split-Signal Case (models split around 50% threshold)
        ("Kabir Verma", "BCA Cloud & DevOps", 6.8, 0, 0, 1, 2, 6.5, 5.5, 62, "Python,Linux,Cloud Basics,Git,SQL", 0),
        # s7: Low-CGPA Practical Builder (projects + internships lift readiness)
        ("Ananya Nair", "BCA (AI & ML)", 6.3, 0, 3, 3, 4, 7.8, 7.2, 82, "Python,FastAPI,Docker,React,Git,SQL", 1),
        # s8: High-CGPA Low-Soft-Skills Case (shows CGPA alone isn't enough)
        ("Vikram Gowda", "BCA Data Science", 8.7, 0, 0, 1, 1, 4.2, 3.8, 52, "Python,Excel,SQL", 0),
    ]

    skill_pools = {
        "BCA (AI & ML)": ["Python", "Machine Learning", "Deep Learning", "SQL", "Data Analysis", "Git", "FastAPI", "Docker"],
        "BCA Cloud & DevOps": ["Cloud Basics", "Linux", "Docker", "Networking", "Python", "Git", "Cybersecurity"],
        "BCA Data Science": ["Python", "SQL", "Data Analysis", "Power BI", "Excel", "Machine Learning", "MongoDB"],
        "BCA General": ["Java", "HTML/CSS", "JavaScript", "React", "SQL", "Software Testing", "C++", "Git", "Communication"],
    }

    used_names = {f[0] for f in featured}
    for i in range(1, 251):
        if i <= len(featured):
            name, branch, cg, bl, it, ce, pj, cm, ex, ap, skills, ver = featured[i - 1]
        else:
            # Generate natural varied Indian names
            fn = FIRST_NAMES[(i * 7 + i // 5) % len(FIRST_NAMES)]
            ln = LAST_NAMES[(i * 11 + i // 3) % len(LAST_NAMES)]
            name = f"{fn} {ln}"
            if name in used_names:
                name = f"{FIRST_NAMES[(i * 13 + 3) % len(FIRST_NAMES)]} {LAST_NAMES[(i * 5 + 7) % len(LAST_NAMES)]}"
            used_names.add(name)

            branch = BRANCHES[i % len(BRANCHES)]
            tier_roll = rng.random()
            if tier_roll < 0.28:
                cg = round(rng.uniform(8.0, 9.6), 2)
                bl = 0
                it = rng.choice([1, 2, 3])
                ce = rng.choice([2, 3, 4])
                pj = rng.choice([2, 3, 4])
                cm = round(rng.uniform(7.2, 9.2), 1)
                ex = round(rng.uniform(6.0, 8.8), 1)
                ap = round(rng.uniform(74, 95), 1)
                ver = 1 if rng.random() < 0.45 else 0
            elif tier_roll < 0.68:
                cg = round(rng.uniform(6.6, 8.1), 2)
                bl = 0 if rng.random() < 0.82 else 1
                it = rng.choice([0, 1, 2])
                ce = rng.choice([1, 2, 3])
                pj = rng.choice([1, 2, 3])
                cm = round(rng.uniform(5.6, 7.8), 1)
                ex = round(rng.uniform(4.6, 7.4), 1)
                ap = round(rng.uniform(55, 78), 1)
                ver = 1 if rng.random() < 0.14 else 0
            else:
                cg = round(rng.uniform(5.3, 6.8), 2)
                bl = rng.choice([0, 1, 1, 2])
                it = rng.choice([0, 0, 1])
                ce = rng.choice([0, 1])
                pj = rng.choice([0, 1, 2])
                cm = round(rng.uniform(3.9, 6.1), 1)
                ex = round(rng.uniform(3.2, 5.9), 1)
                ap = round(rng.uniform(36, 59), 1)
                ver = 0
            pool = skill_pools[branch]
            chosen = rng.sample(pool, k=rng.randint(3, min(6, len(pool))))
            skills = ",".join(chosen)

        uid = db.create_user(f"s{i}@gmail.com", name, "student", stu_hash, stu_salt, approved=True)
        feats = {
            "cgpa": cg, "backlogs": bl, "internships": it, "certifications": ce,
            "projects_count": pj, "communication_score": cm, "extracurricular_score": ex,
            "aptitude_score": float(ap),
        }
        prob = ml.predict_probability(art, feats)
        p_pct = round(prob * 100, 1)
        sem_hist = json.dumps([
            {"sem": "Sem 3", "prob": max(15, round(p_pct - rng.uniform(10, 18), 1))},
            {"sem": "Sem 4", "prob": max(20, round(p_pct - rng.uniform(6, 12), 1))},
            {"sem": "Sem 5", "prob": max(25, round(p_pct - rng.uniform(2, 6), 1))},
            {"sem": "Sem 6", "prob": p_pct},
        ])
        db.upsert_candidate(uid, {
            **feats, "name": name, "roll_no": f"20241BCI{i:04d}", "branch": branch,
            "skills": skills, "placement_prob": prob, "verified": ver, "sem_history": sem_hist,
        })

    drive_dates = [
        "2026-12-08", "2026-12-10", "2026-12-12", "2026-12-14", "2026-12-16",
        "2026-12-18", "2026-12-20", "2026-12-22", "2026-12-24", "2026-12-28",
    ]
    # 42 approved companies -> 16*3 + 26*2 = 100 exact open roles; 3 pending companies
    job_count = 0
    for idx, (cname, loc) in enumerate(COMPANY_LIST, 1):
        approved = idx <= 42
        uid = db.create_user(f"c{idx}@gmail.com", cname, "company", co_hash, co_salt, approved=approved)
        if not approved:
            continue
        roles_for_co = 3 if idx <= 16 else 2
        picked_templates = rng.sample(ROLE_TEMPLATES, k=roles_for_co)
        for r_idx, (role, cg, it, ce, pj, cm, ap, sk) in enumerate(picked_templates):
            openings = rng.choice([3, 4, 5, 6, 8, 10])
            ddate = drive_dates[(idx + r_idx) % len(drive_dates)]
            db.add_job(uid, {
                "company_name": cname, "role": role, "location": loc, "openings": openings,
                "min_cgpa": round(max(5.8, cg + rng.choice([-0.3, 0.0, 0.2])), 1),
                "min_internships": it, "min_certifications": ce, "min_projects": pj,
                "min_communication": cm, "min_aptitude": float(ap),
                "required_skills": sk, "drive_date": ddate,
                "description": f"Campus hiring drive at {cname} ({loc}) for {role}. Structured onboarding and engineering mentorship.",
            })
            job_count += 1

    cands = db.get_all_candidates_list()
    all_jobs = db.get_all_jobs()
    first_app_ids = []

    # Ensure s1 (Aarav Kumar) has live applications, an interview, chat, and a signed offer in c1's jobs
    s1_cand = next((c for c in cands if c["email"] == "s1@gmail.com"), None)
    c1_jobs = [j for j in all_jobs if j["company_name"] == "TechNova Solutions"]
    if s1_cand and len(c1_jobs) >= 2:
        db.apply_to_job(s1_cand["id"], c1_jobs[0]["id"])
        s1_app0 = db.get_applications_for_job(c1_jobs[0]["id"])[0]
        db.set_application_status(s1_app0["app_id"], "Offer")
        db.apply_to_job(s1_cand["id"], c1_jobs[1]["id"])
        s1_app1 = db.get_applications_for_job(c1_jobs[1]["id"])[0]
        db.schedule_interview(
            s1_app1["app_id"], "2026-12-10", "11:00 AM",
            "Online (Google Meet)", "https://meet.google.com/pw-technova-r1",
            "Technical Round 1: Python, SQL & Architecture Walkthrough",
        )
        first_app_ids.append((s1_app1["app_id"], s1_cand["name"], c1_jobs[1]["company_name"], c1_jobs[1]["company_user_id"]))

    app_cap = {}
    if s1_cand:
        app_cap[s1_cand["id"]] = 2
    for j_idx, job in enumerate(all_jobs[:65]):
        eligible = [r for r in mt.rank_candidates(job, cands) if r["eligible"] and app_cap.get(r["id"], 0) < 3]
        pool = eligible[:30]
        k = min(len(pool), rng.randint(4, 6))
        chosen = rng.sample(pool, k=k) if k > 0 else []
        for r in chosen:
            if db.apply_to_job(r["id"], job["id"]) is not None:
                app_cap[r["id"]] = app_cap.get(r["id"], 0) + 1
        apps = db.get_applications_for_job(job["id"])
        for a_idx, a in enumerate(apps):
            if a["status"] != "Applied":
                continue
            aid = a["app_id"]
            if a_idx == 0 and j_idx < 28:
                db.set_application_status(aid, "Offer")
            elif a_idx == 1 and j_idx < 48:
                db.schedule_interview(
                    aid, drive_dates[j_idx % len(drive_dates)],
                    rng.choice(["10:30 AM", "11:30 AM", "02:00 PM", "04:00 PM"]),
                    rng.choice(["Online (Google Meet)", "On-Campus (Placement Block)"]),
                    "https://meet.google.com/pw-campus-round1",
                    "Technical Round 1: Core CS, SQL & Project Walkthrough",
                )
                first_app_ids.append((aid, a["name"], job["company_name"], job["company_user_id"]))
            elif a_idx == 2:
                db.set_application_status(aid, "Shortlisted")
            elif a_idx == 4:
                db.set_application_status(aid, "Rejected")

    for aid, sname, cname, cuid in first_app_ids[:12]:
        db.add_message(aid, cuid, cname, "company", f"Hi {sname.split()[0]}, we reviewed your project portfolio. Please join 5 minutes early for your technical round.")
        db.add_message(aid, cuid, sname, "student", "Thank you. I have my architecture walkthrough ready and will join on time.")

    db.add_audit("System", "Sweet-Spot Campus Dataset Seeded", f"250 students, 45 companies, {job_count} open roles, 22 past drives & signed offers initialized.")
    return True
