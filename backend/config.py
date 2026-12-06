"""Central configuration for PlaceWise v7 Blueprint Edition."""

APP_NAME = "PlaceWise"
APP_TAGLINE = "Placement Intelligence"
APP_VERSION = "7.0 Blueprint"

SHOW_DEMO_LOGINS = True
ADMIN_EMAIL = "admin@gmail.com"
ADMIN_PASSWORD = "Admin@123"
DEMO_STUDENT_PASSWORD = "Student@123"
DEMO_COMPANY_PASSWORD = "Company@123"
MIN_PASSWORD_LENGTH = 6
TOKEN_SECRET = "placewise-blueprint-v7-session-secret-2026"
OFFER_HMAC_SECRET = "placewise-blueprint-v7-offer-hmac-key-2026"

WEIGHT_SKILL = 0.6
WEIGHT_PROB = 0.4
MIN_SKILL_COVERAGE = 0.50

APPLICATION_STAGES = ["Applied", "Shortlisted", "Interview", "Offer"]
APPLICATION_STATUSES = ["Applied", "Shortlisted", "Interview", "Offer", "Rejected"]

SKILLS = [
    "Python", "SQL", "Machine Learning", "Deep Learning", "Data Analysis",
    "Java", "C++", "JavaScript", "HTML/CSS", "Git", "Cloud Basics",
    "Docker", "Excel", "Networking", "Software Testing", "Communication",
    "FastAPI", "React", "Power BI", "Linux", "MongoDB", "Cybersecurity",
]

SKILL_ROADMAP = {
    "Python": "Solve 25 DSA + scripting problems and build 1 automation mini-project.",
    "SQL": "Master JOINs, GROUP BY, subqueries, and window functions on real schemas.",
    "Machine Learning": "Build an end-to-end scikit-learn pipeline with cross-validation & F1 tuning.",
    "Deep Learning": "Train a CNN/MLP notebook and document training vs validation loss.",
    "Data Analysis": "Clean a messy Kaggle dataset with Pandas and build 5 executive KPIs.",
    "Java": "Revise OOP pillars, Collections framework, and 15 interview coding problems.",
    "C++": "Practice pointers, STL vectors/maps, and time-complexity analysis.",
    "JavaScript": "Build an interactive async/fetch web app and master DOM manipulation.",
    "HTML/CSS": "Build a responsive flexbox/grid dashboard layout with semantic tags.",
    "Git": "Practice branching, pull requests, merge conflict resolution, and clean READMEs.",
    "Cloud Basics": "Learn IAM, VMs, object storage, and deploy 1 sample web API.",
    "Docker": "Write a Dockerfile for a Python API and run it in a local container.",
    "Excel": "Master Pivot Tables, XLOOKUP, and KPI dashboard charts.",
    "Networking": "Review OSI model, TCP/IP, DNS, HTTP status codes, and subnetting.",
    "Software Testing": "Write automated unit tests with pytest and create a test-case matrix.",
    "Communication": "Record three 2-minute STAR-method mock answers and refine clarity.",
    "FastAPI": "Build a typed REST API with Pydantic validation and Swagger docs.",
    "React": "Build reusable components with state hooks and API integration.",
    "Power BI": "Build an interactive multi-page KPI dashboard with DAX measures.",
    "Linux": "Master shell navigation, permissions, systemd services, and grep/awk.",
    "MongoDB": "Practice document schema design, aggregation pipelines, and indexing.",
    "Cybersecurity": "Learn OWASP Top 10, hashing/salting, TLS basics, and network scanning.",
}
