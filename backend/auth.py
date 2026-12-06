"""Authentication: salted PBKDF2-SHA256 (200k iterations), HMAC Bearer tokens, and OTP reset."""
import base64
import hashlib
import hmac
import json
import os
import random
import re
import time

from backend import config, database as db

ITERATIONS = 200_000


def hash_password(password, salt=None):
    salt = salt or os.urandom(16).hex()
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt), ITERATIONS)
    return digest.hex(), salt


def verify_password(password, stored_hash, salt):
    new_hash, _ = hash_password(password, salt)
    return hmac.compare_digest(new_hash, stored_hash)


def valid_email(email):
    return re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email) is not None


def create_token(user_id, role):
    payload = {"uid": int(user_id), "role": role, "exp": int(time.time()) + 86400 * 7}
    raw = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode()
    sig = hmac.new(config.TOKEN_SECRET.encode(), raw.encode(), hashlib.sha256).hexdigest()
    return f"{raw}.{sig}"


def verify_token(token):
    if not token or "." not in token:
        return None
    raw, sig = token.split(".", 1)
    expected = hmac.new(config.TOKEN_SECRET.encode(), raw.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected):
        return None
    try:
        payload = json.loads(base64.urlsafe_b64decode(raw.encode()).decode())
        if payload.get("exp", 0) < time.time():
            return None
        return get_user_public(payload["uid"])
    except Exception:
        return None


def _public(user):
    return {
        "id": int(user["id"]),
        "email": user["email"],
        "full_name": user["full_name"],
        "role": user["role"],
        "approved": bool(user["approved"]),
    }


def get_user_public(user_id):
    user = db.get_user(user_id)
    return _public(user) if user else None


def register(email, full_name, password, role):
    email, full_name = email.strip().lower(), full_name.strip()
    if role not in ("student", "company"):
        return False, "Please choose Student or Company."
    if not full_name:
        return False, "Please enter your full name or company name."
    if not valid_email(email):
        return False, "Please enter a valid email address."
    if len(password) < config.MIN_PASSWORD_LENGTH:
        return False, f"Password must be at least {config.MIN_PASSWORD_LENGTH} characters."
    if db.get_user_by_email(email):
        return False, "An account with this email already exists."
    digest, salt = hash_password(password)
    db.create_user(email, full_name, role, digest, salt, approved=(role != "company"))
    db.add_audit(full_name, "Account Registered", f"Role: {role} ({email})")
    if role == "company":
        return True, "Account created. Placement Cell approval is required before posting roles."
    return True, "Account created. You can sign in now."


def login(email, password):
    user = db.get_user_by_email(email)
    if not user or not verify_password(password, user["password_hash"], user["salt"]):
        return None, "Incorrect email or password."
    pub = _public(user)
    pub["token"] = create_token(pub["id"], pub["role"])
    return pub, "Signed in."


def request_password_otp(email):
    user = db.get_user_by_email(email)
    if not user:
        return None, "No account found with this email."
    code = f"{random.randint(100000, 999999)}"
    db.save_otp(email, code, int(time.time()) + 600)
    return code, "6-digit OTP generated."


def reset_password_with_otp(email, code, new_password):
    if len(new_password) < config.MIN_PASSWORD_LENGTH:
        return False, f"Password must be at least {config.MIN_PASSWORD_LENGTH} characters."
    rec = db.get_otp(email)
    if not rec or rec["code"] != code.strip() or rec["expires_at"] < int(time.time()):
        return False, "Invalid or expired OTP code."
    digest, salt = hash_password(new_password)
    db.update_user_password(email, digest, salt)
    db.delete_otp(email)
    db.add_audit(email, "Password Reset", "Verified via 6-digit OTP")
    return True, "Password updated. You can now sign in."


def ensure_admin():
    if db.count_role("admin") == 0:
        digest, salt = hash_password(config.ADMIN_PASSWORD)
        db.create_user(config.ADMIN_EMAIL, "Placement Cell Admin", "admin", digest, salt, approved=True)
