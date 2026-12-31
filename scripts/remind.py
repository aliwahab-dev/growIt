import json, os, smtplib, time, urllib.parse, urllib.request
from email.message import EmailMessage
from pathlib import Path

DEFAULT_SENDER = "growit.responses@gmail.com"
IDLE_MIN_DAYS, IDLE_MAX_DAYS = 3, 14

def load_students(sender):
    students, seen = [], set()
    reg = Path("students.json")
    if reg.exists():
        for e in json.loads(reg.read_text(encoding="utf-8")):
            h, em = (e.get("handle") or "").strip(), (e.get("email") or "").strip()
            if h and em and h != "your_cf_handle":
                students.append({"handle": h, "email": em, "name": e.get("name") or h})
                seen.add(h.lower())
    h_env = (os.environ.get("CF_HANDLE") or "").strip()
    e_env = (os.environ.get("STUDENT_EMAIL") or sender).strip()
    if h_env and h_env.lower() not in seen:
        students.append({"handle": h_env, "email": e_env, "name": h_env})
    return students

def fetch_idle_days(handle):
    url = "https://codeforces.com/api/user.status?handle=" + urllib.parse.quote(handle)
    with urllib.request.urlopen(url, timeout=60) as r:
        subs = json.load(r)["result"]
    solved = [s["creationTimeSeconds"] for s in subs if s.get("verdict") == "OK"]
    day = lambda t: int((t + 5 * 3600) // 86400)
    return (IDLE_MIN_DAYS, 0) if not solved else (max(0, day(time.time()) - day(max(solved))), len(solved))

def build_email(sender, student, idle, total):
    band = "800-800" if total < 30 else "800-900"
    msg = EmailMessage()
    msg["Subject"] = "growIT: One quiet warm-up problem today?"
    msg["From"] = f"growIT <{sender}>"
    msg["To"] = student["email"]
    msg.set_content(
        f"Hi {student['name']},\n\nIt has been {idle} days since your last Codeforces solve.\n"
        f"Restart with one approachable warm-up: https://codeforces.com/problemset?tags={band}\n\n— growIT"
    )
    return msg

def main():
    sender = (os.environ.get("GROWIT_EMAIL") or DEFAULT_SENDER).strip()
    password = os.environ["GROWIT_APP_PASSWORD"]
    test = os.environ.get("TEST") == "true"
    students = load_students(sender)
    if not students:
        print("No students configured.")
        return
    with smtplib.SMTP_SSL("smtp.gmail.com", 465) as s:
        s.login(sender, password)
        for st in students:
            idle, total = fetch_idle_days(st["handle"])
            if not test and not (IDLE_MIN_DAYS <= idle <= IDLE_MAX_DAYS):
                print(f"Skip {st['handle']} (idle: {idle}d)")
                continue
            s.send_message(build_email(sender, st, idle, total))
            print(f"Sent to {st['handle']} ({st['email']}, idle: {idle}d)")

if __name__ == "__main__":
    main()
