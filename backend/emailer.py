"""Asynchronous Gmail SMTP HTML email dispatcher with automatic delivery logging."""
import smtplib
import threading
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

from backend import database as db


def _wrap_html(title, body_html):
    return f"""<!DOCTYPE html>
<html><body style="margin:0;padding:24px;background:#030816;font-family:'Segoe UI',Arial,sans-serif;color:#F1F5F9;">
  <div style="max-width:580px;margin:0 auto;background:#081124;border:1px solid #1E293B;border-radius:16px;overflow:hidden;">
    <div style="background:linear-gradient(135deg,#2563EB,#0891B2,#10B981);padding:20px 24px;">
      <div style="font-size:20px;font-weight:800;color:#FFFFFF;">PlaceWise — Placement Intelligence</div>
      <div style="font-size:12px;color:#E0F2FE;margin-top:4px;">{title}</div>
    </div>
    <div style="padding:24px;font-size:14px;line-height:1.6;color:#E2E8F0;">
      {body_html}
    </div>
    <div style="padding:14px 24px;background:#050B18;border-top:1px solid #1E293B;font-size:11px;color:#64748B;">
      Sent automatically by PlaceWise v7 Blueprint · Placement Intelligence.
    </div>
  </div>
</body></html>"""


def _deliver(recipient, subject, body_html):
    cfg = db.get_settings()
    enabled = cfg.get("smtp_enabled") == "1"
    sender = cfg.get("smtp_email", "").strip()
    app_pwd = cfg.get("smtp_password", "").strip()

    if not enabled or not sender or not app_pwd:
        db.add_email_log(recipient, subject, "Queued / Simulated (SMTP Off)")
        return

    try:
        msg = MIMEMultipart("alternative")
        msg["Subject"] = subject
        msg["From"] = f"PlaceWise Intelligence <{sender}>"
        msg["To"] = recipient
        msg.attach(MIMEText(_wrap_html(subject, body_html), "html"))

        with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=10) as server:
            server.login(sender, app_pwd)
            server.sendmail(sender, [recipient], msg.as_string())
        db.add_email_log(recipient, subject, "Sent (Gmail SMTP)")
    except Exception as exc:
        db.add_email_log(recipient, subject, "Failed", str(exc)[:180])


def send_email_async(recipient, subject, body_html):
    if not recipient or "@" not in recipient:
        return
    threading.Thread(target=_deliver, args=(recipient, subject, body_html), daemon=True).start()
