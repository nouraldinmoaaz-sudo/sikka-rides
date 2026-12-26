import hashlib
import json
import os
import random
import re
import secrets
import smtplib
import sqlite3
import time
from datetime import datetime
from email.message import EmailMessage
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "sikka.db")
PORT = int(os.environ.get("PORT", 8765))
ADMIN_KEY = os.environ.get("SIKKA_ADMIN_KEY", "SikkaAdmin@2026")


def now_str():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def hash_password(pw: str) -> str:
    salt = "sikka_kyc_salt_v1_"
    return hashlib.sha256((salt + (pw or "")).encode("utf-8")).hexdigest()


def get_conn():
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    return conn


def mask_national_id(nid: str) -> str:
    s = (nid or "").strip()
    if len(s) >= 6:
        return f"{s[:2]}••••••••{s[-4:]}"
    return "موثّق"


def mask_phone(ph: str) -> str:
    s = (ph or "").strip()
    if len(s) == 11:
        return f"{s[:3]}•••••{s[-3:]}"
    return s


def mask_email(em: str) -> str:
    s = (em or "").strip()
    if "@" in s:
        name, dom = s.split("@", 1)
        vis = name[:2] if len(name) >= 2 else name[:1]
        return f"{vis}••••@{dom}"
    return s


PHONE_RE = re.compile(r"^01[0125]\d{8}$")
NID_RE = re.compile(r"^[23]\d{13}$")
GMAIL_RE = re.compile(r"^[a-zA-Z0-9._%+-]{2,64}@gmail\.com$", re.IGNORECASE)


def validate_registration_limits(full_name, phone, email, national_id, password, address, job_title):
    if not all([full_name, phone, email, national_id, password, address, job_title]):
        return "يرجى استكمال جميع الحقول المطلوبة."
    words = [w for w in full_name.split() if len(w) >= 2]
    if len(full_name) < 6 or len(full_name) > 60 or len(words) < 3 or any(ch.isdigit() for ch in full_name):
        return "الاسم بالكامل يجب أن يكون ثلاثياً على الأقل (بدون أرقام) وبحد أقصى 60 حرفاً."
    if not PHONE_RE.match(phone):
        return "رقم التليفون يجب أن يتكون من 11 رقماً بالظبط ويبدأ بـ 010 أو 011 أو 012 أو 015."
    if not NID_RE.match(national_id):
        return "الرقم القومي يجب أن يتكون من 14 رقماً صحيحاً ويبدأ بـ 2 أو 3."
    if not GMAIL_RE.match(email):
        return "البريد الإلكتروني يجب أن يكون صحيحاً وينتهي بـ @gmail.com فقط."
    if len(password) < 6 or len(password) > 64:
        return "كلمة المرور يجب أن تتكون من 6 إلى 64 حرفاً أو رقماً."
    if len(address) < 5 or len(address) > 120:
        return "العنوان يجب أن يتكون من 5 إلى 120 حرفاً."
    if len(job_title) < 2 or len(job_title) > 60:
        return "الوظيفة / جهة العمل يجب أن تتكون من 2 إلى 60 حرفاً."
    return None


def validate_identifier_format(identifier: str):
    s = (identifier or "").strip()
    if not s:
        return "يرجى إدخال رقم التليفون (11 رقم) أو الرقم القومي (14 رقم) أو الإيميل (@gmail.com)."
    if "@" in s:
        if not GMAIL_RE.match(s):
            return "الإيميل يجب أن ينتهي بـ @gmail.com."
        return None
    if s.isdigit():
        if len(s) == 11 and PHONE_RE.match(s):
            return None
        if len(s) == 14 and NID_RE.match(s):
            return None
        return "الرقم المدخل يجب أن يكون رقم تليفون (11 رقم يبدأ بـ 01) أو رقم قومي (14 رقم)."
    return "أدخل رقم تليفون (11 رقم)، أو رقم قومي (14 رقم)، أو بريد ينتهي بـ @gmail.com."


def calc_uber_estimate(distance_km: float, vehicle_type: str) -> float:
    km = max(1.5, float(distance_km or 10.0))
    if vehicle_type == "moto":
        raw = 18 + km * 6.8
    elif vehicle_type == "scooter":
        raw = 16 + km * 6.2
    elif vehicle_type == "bike":
        raw = 14 + km * 4.8
    else:
        raw = 32 + km * 13.5
    return float(max(30, round(raw / 5) * 5))


def ensure_column(cur, table: str, col: str, definition: str):
    cols = [r["name"] for r in cur.execute(f"PRAGMA table_info({table})").fetchall()]
    if col not in cols:
        cur.execute(f"ALTER TABLE {table} ADD COLUMN {col} {definition}")


def init_db():
    conn = get_conn()
    cur = conn.cursor()

    cur.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            full_name TEXT NOT NULL,
            phone TEXT NOT NULL UNIQUE,
            email TEXT NOT NULL,
            national_id TEXT NOT NULL,
            password_hash TEXT DEFAULT '',
            session_token TEXT DEFAULT '',
            address TEXT NOT NULL,
            job_title TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'rider',
            vehicle_type TEXT NOT NULL DEFAULT 'car',
            car_model TEXT DEFAULT '',
            cancel_rate INTEGER DEFAULT 0,
            id_card_note TEXT DEFAULT 'تم التحقق من الرقم القومي',
            id_card_image TEXT DEFAULT '',
            rating REAL DEFAULT 5.0,
            verified INTEGER DEFAULT 1,
            is_banned INTEGER DEFAULT 0,
            is_seeded INTEGER DEFAULT 0,
            created_at TEXT NOT NULL
        )
    """)

    cur.execute("""
        CREATE TABLE IF NOT EXISTS rides (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            listing_type TEXT NOT NULL,
            part TEXT NOT NULL,
            vehicle_type TEXT NOT NULL DEFAULT 'car',
            from_id TEXT NOT NULL,
            from_name TEXT NOT NULL,
            from_lat REAL NOT NULL,
            from_lng REAL NOT NULL,
            to_id TEXT NOT NULL,
            to_name TEXT NOT NULL,
            to_lat REAL NOT NULL,
            to_lng REAL NOT NULL,
            distance_km REAL NOT NULL DEFAULT 13.5,
            uber_estimate REAL NOT NULL DEFAULT 205,
            seats INTEGER NOT NULL DEFAULT 1,
            proposed_price REAL NOT NULL DEFAULT 0,
            agreed_price REAL,
            payment_method TEXT NOT NULL DEFAULT 'cash_instapay',
            has_ac INTEGER NOT NULL DEFAULT 1,
            no_smoking INTEGER NOT NULL DEFAULT 1,
            women_only INTEGER NOT NULL DEFAULT 0,
            safety_pin TEXT NOT NULL DEFAULT '4829',
            note TEXT DEFAULT '',
            status TEXT NOT NULL DEFAULT 'open',
            matched_user_id INTEGER,
            created_at TEXT NOT NULL,
            FOREIGN KEY(user_id) REFERENCES users(id)
        )
    """)

    cur.execute("""
        CREATE TABLE IF NOT EXISTS offers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ride_id INTEGER NOT NULL,
            from_user_id INTEGER NOT NULL,
            to_user_id INTEGER NOT NULL,
            amount REAL NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            note TEXT DEFAULT '',
            created_at TEXT NOT NULL,
            FOREIGN KEY(ride_id) REFERENCES rides(id),
            FOREIGN KEY(from_user_id) REFERENCES users(id)
        )
    """)

    cur.execute("""
        CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            sender_id INTEGER NOT NULL,
            receiver_id INTEGER NOT NULL,
            text TEXT NOT NULL,
            gps_json TEXT DEFAULT '',
            created_at TEXT NOT NULL
        )
    """)

    cur.execute("""
        CREATE TABLE IF NOT EXISTS reviews (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ride_id INTEGER,
            reviewer_id INTEGER NOT NULL,
            target_user_id INTEGER,
            stars INTEGER NOT NULL DEFAULT 5,
            comment TEXT DEFAULT '',
            created_at TEXT NOT NULL
        )
    """)

    cur.execute("""
        CREATE TABLE IF NOT EXISTS password_resets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            identifier_used TEXT NOT NULL,
            otp_code TEXT NOT NULL,
            expires_at INTEGER NOT NULL,
            used INTEGER NOT NULL DEFAULT 0,
            attempts INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            FOREIGN KEY(user_id) REFERENCES users(id)
        )
    """)

    # Non-destructive migrations for existing sikka.db
    ensure_column(cur, "users", "password_hash", "TEXT DEFAULT ''")
    ensure_column(cur, "users", "session_token", "TEXT DEFAULT ''")
    ensure_column(cur, "users", "id_card_image", "TEXT DEFAULT ''")
    ensure_column(cur, "users", "is_banned", "INTEGER DEFAULT 0")
    ensure_column(cur, "users", "vehicle_type", "TEXT NOT NULL DEFAULT 'car'")
    ensure_column(cur, "users", "cancel_rate", "INTEGER DEFAULT 0")
    ensure_column(cur, "rides", "vehicle_type", "TEXT NOT NULL DEFAULT 'car'")
    ensure_column(cur, "rides", "distance_km", "REAL NOT NULL DEFAULT 13.5")
    ensure_column(cur, "rides", "uber_estimate", "REAL NOT NULL DEFAULT 205")
    ensure_column(cur, "rides", "payment_method", "TEXT NOT NULL DEFAULT 'cash_instapay'")
    ensure_column(cur, "rides", "has_ac", "INTEGER NOT NULL DEFAULT 1")
    ensure_column(cur, "rides", "no_smoking", "INTEGER NOT NULL DEFAULT 1")
    ensure_column(cur, "rides", "women_only", "INTEGER NOT NULL DEFAULT 0")
    ensure_column(cur, "rides", "safety_pin", "TEXT NOT NULL DEFAULT '4829'")

    # Ensure seeded users exist if DB was empty
    t = now_str()
    default_pw = hash_password("123456")
    cur.execute("SELECT COUNT(*) AS cnt FROM users")
    if cur.fetchone()["cnt"] == 0:
        seeded_users = [
            ("م. طارق المنياوي", "01011223344", "tarek@engineering.eg", "29104150102831", default_pw, "مدينة نصر - الحي الثامن", "مهندس مدني", "driver", "car", "كيا سبورتاج 2025 • سوداء (أ ط ر 482)", 0, 4.98, 1, 1, t),
            ("أحمد عبد الرحمن", "01233445566", "ahmed@fintech.eg", "29502100103375", default_pw, "عباس العقاد - مدينة نصر", "محاسب مالي ببنك", "driver", "car", "نيسان صني 2024 • رمادي (س د ع 317)", 0, 4.92, 1, 1, t),
            ("إسلام مجدي", "01077112233", "eslam@it.eg", "29704110104419", default_pw, "المهندسين - جامعة الدول", "مطور ويب", "driver", "moto", "موتوسيكل بينيللي VLR 200 • خوذة إضافية", 0, 4.97, 1, 1, t),
            ("كريم عادل", "01188223344", "karim@design.eg", "29909200103182", default_pw, "مدينة نصر - الطيران", "مصمم جرافيك", "driver", "scooter", "سكوتر SYM Symphony 2025", 0, 4.95, 1, 1, t),
            ("زياد هاني", "01299334455", "ziad@auc.edu.eg", "30203150101877", default_pw, "المعادي - دجلة", "مدرب لياقة", "driver", "bike", "عجلة كهربائية E-Bike", 0, 4.99, 1, 1, t),
            ("م. سارة المنشاوي", "01055443322", "sara@arch.eg", "29607180102944", default_pw, "مصر الجديدة - الميرغني", "مهندسة معمارية", "driver", "car", "إم جي ZS 2025 • بيضاء", 0, 5.0, 1, 1, t),
            ("يوسف حازم", "01099887766", "youssef@guc.edu.eg", "30306180105521", default_pw, "مدينة نصر - مكرم عبيد", "طالب بكلية الهندسة", "rider", "car", "", 0, 4.97, 1, 1, t),
        ]
        cur.executemany(
            """
            INSERT INTO users
            (full_name, phone, email, national_id, password_hash, address, job_title, role, vehicle_type, car_model, cancel_rate, rating, verified, is_seeded, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            seeded_users,
        )

    conn.commit()
    conn.close()


def serialize_user(row, include_private=False):
    if not row:
        return None
    d = dict(row)
    d["masked_national_id"] = mask_national_id(d.get("national_id", ""))
    d.pop("password_hash", None)
    if not include_private:
        d.pop("national_id", None)
        d.pop("id_card_image", None)
        d.pop("session_token", None)
    return d


class SikkaRequestHandler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".webmanifest": "application/manifest+json",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Admin-Key")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def _send_json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self):
        length = int(self.headers.get("Content-Length", 0))
        if length <= 0:
            return {}
        raw = self.rfile.read(length).decode("utf-8")
        return json.loads(raw) if raw else {}

    def _is_admin(self):
        key = self.headers.get("X-Admin-Key", "")
        return secrets.compare_digest(key, ADMIN_KEY)

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)

        # Clean routes: /admin -> admin.html, /web -> web.html, /app -> index.html
        if path in ("/admin", "/admin/", "/database"):
            self.path = "/admin.html"
            return super().do_GET()
        if path in ("/web", "/web/"):
            self.path = "/web.html"
            return super().do_GET()
        if path in ("/app", "/app/"):
            self.path = "/index.html"
            return super().do_GET()

        if path == "/api/me":
            uid = int(qs.get("user_id", ["0"])[0] or 0)
            token = (qs.get("token", [""])[0] or "").strip()
            conn = get_conn()
            row = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
            conn.close()
            if not row or row["is_banned"] == 1:
                return self._send_json({"error": "الجلسة غير صالحة"}, 401)
            if row["session_token"] and token and row["session_token"] != token:
                return self._send_json({"error": "انتهت الجلسة، سجل الدخول مجدداً"}, 401)
            return self._send_json({"user": serialize_user(row, include_private=False)})

        if path == "/api/rides":
            viewer_id = int(qs.get("user_id", ["0"])[0] or 0)
            conn = get_conn()
            rides_rows = conn.execute(
                """
                SELECT r.*, u.full_name, u.job_title, u.national_id,
                       u.car_model, u.cancel_rate, u.rating, u.verified, u.is_seeded
                FROM rides r
                JOIN users u ON r.user_id = u.id
                WHERE u.is_banned = 0 AND r.status != 'cancelled'
                ORDER BY r.id DESC
                """
            ).fetchall()

            offers_rows = conn.execute(
                """
                SELECT o.*, u.full_name AS from_name, u.job_title AS from_job,
                       u.car_model AS from_car, u.national_id AS from_nid, u.rating AS from_rating
                FROM offers o
                JOIN users u ON o.from_user_id = u.id
                WHERE u.is_banned = 0
                ORDER BY o.id DESC
                """
            ).fetchall()
            conn.close()

            offers_by_ride = {}
            for off in offers_rows:
                od = dict(off)
                od["from_masked_nid"] = mask_national_id(od.pop("from_nid", ""))
                offers_by_ride.setdefault(od["ride_id"], []).append(od)

            rides = []
            for r in rides_rows:
                rd = dict(r)
                rd["masked_national_id"] = mask_national_id(rd.pop("national_id", ""))
                if not rd.get("uber_estimate"):
                    rd["uber_estimate"] = calc_uber_estimate(rd.get("distance_km", 13.0), rd.get("vehicle_type", "car"))
                # Only expose safety_pin to the ride owner or matched partner!
                is_participant = viewer_id in (rd["user_id"], rd.get("matched_user_id"))
                if not is_participant:
                    rd["safety_pin"] = "••••"
                rd["offers"] = offers_by_ride.get(rd["id"], [])
                rd["is_mine"] = rd["user_id"] == viewer_id
                rides.append(rd)

            return self._send_json({"rides": rides})

        if path == "/api/messages":
            u1 = int(qs.get("user1", ["0"])[0] or 0)
            u2 = int(qs.get("user2", ["0"])[0] or 0)
            conn = get_conn()
            rows = conn.execute(
                """
                SELECT m.*, s.full_name AS sender_name
                FROM messages m
                JOIN users s ON m.sender_id = s.id
                WHERE (m.sender_id = ? AND m.receiver_id = ?)
                   OR (m.sender_id = ? AND m.receiver_id = ?)
                ORDER BY m.id ASC
                """,
                (u1, u2, u2, u1),
            ).fetchall()
            conn.close()
            return self._send_json({"messages": [dict(x) for x in rows]})

        # ================= PROTECTED OWNER DATABASE API =================
        if path == "/api/admin/overview":
            if not self._is_admin():
                return self._send_json({"error": "غير مصرح — كلمة مرور الإدارة غير صحيحة"}, 403)

            conn = get_conn()
            users = [
                {k: v for k, v in dict(r).items() if k not in ("password_hash", "session_token")}
                for r in conn.execute("SELECT * FROM users ORDER BY id DESC").fetchall()
            ]
            rides = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT r.*, u.full_name AS owner_name, u.phone AS owner_phone
                    FROM rides r JOIN users u ON r.user_id = u.id
                    ORDER BY r.id DESC LIMIT 100
                    """
                ).fetchall()
            ]
            offers = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT o.*, u1.full_name AS sender_name, u2.full_name AS receiver_name
                    FROM offers o
                    JOIN users u1 ON o.from_user_id = u1.id
                    JOIN users u2 ON o.to_user_id = u2.id
                    ORDER BY o.id DESC LIMIT 100
                    """
                ).fetchall()
            ]
            reviews = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT rv.*, u1.full_name AS reviewer_name,
                           COALESCE(u2.full_name, 'تقييم عام للتطبيق') AS target_name
                    FROM reviews rv
                    JOIN users u1 ON rv.reviewer_id = u1.id
                    LEFT JOIN users u2 ON rv.target_user_id = u2.id
                    ORDER BY rv.id DESC LIMIT 100
                    """
                ).fetchall()
            ]
            messages = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT m.*, u1.full_name AS sender_name, u2.full_name AS receiver_name
                    FROM messages m
                    JOIN users u1 ON m.sender_id = u1.id
                    JOIN users u2 ON m.receiver_id = u2.id
                    ORDER BY m.id DESC LIMIT 100
                    """
                ).fetchall()
            ]
            conn.close()
            return self._send_json(
                {
                    "db_file": DB_PATH,
                    "counts": {
                        "users": len(users),
                        "real_users": sum(1 for u in users if not u.get("is_seeded")),
                        "rides": len(rides),
                        "offers": len(offers),
                        "reviews": len(reviews),
                        "messages": len(messages),
                    },
                    "users": users,
                    "rides": rides,
                    "offers": offers,
                    "reviews": reviews,
                    "messages": messages,
                }
            )

        if path == "/api/admin/download-db":
            key_q = (qs.get("key", [""])[0] or "").strip()
            if not secrets.compare_digest(key_q, ADMIN_KEY):
                return self._send_json({"error": "غير مصرح"}, 403)
            with open(DB_PATH, "rb") as f:
                raw = f.read()
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Disposition", 'attachment; filename="sikka_backup.db"')
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return

        # Block direct HTTP download of sikka.db or server.py from public static handler!
        if path.lower() in ("/sikka.db", "/server.py"):
            return self._send_json({"error": "محمي"}, 403)

        return super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path
        data = self._read_json()

        if path == "/api/register":
            full_name = (data.get("full_name") or "").strip()
            phone = (data.get("phone") or "").strip()
            email = (data.get("email") or "").strip().lower()
            national_id = (data.get("national_id") or "").strip()
            password = (data.get("password") or "").strip()
            address = (data.get("address") or "").strip()
            job_title = (data.get("job_title") or "").strip()
            role = data.get("role") if data.get("role") in ("rider", "driver") else "rider"
            vehicle_type = data.get("vehicle_type") if data.get("vehicle_type") in ("car", "moto", "scooter", "bike") else "car"
            car_model = (data.get("car_model") or "").strip()[:60]
            id_card_image = (data.get("id_card_image") or "").strip()
            id_card_note = "تم إرفاق صورة البطاقة القومية" if id_card_image else "تم تسجيل الرقم القومي (14 رقم)"

            err_msg = validate_registration_limits(
                full_name, phone, email, national_id, password, address, job_title
            )
            if err_msg:
                return self._send_json({"error": err_msg}, 400)

            conn = get_conn()
            dup = conn.execute(
                "SELECT id FROM users WHERE phone = ? OR national_id = ? OR LOWER(email) = LOWER(?)",
                (phone, national_id, email),
            ).fetchone()
            if dup:
                conn.close()
                return self._send_json(
                    {"error": "رقم الموبايل أو الرقم القومي أو الإيميل مسجل بالفعل! انتقل لتبويب «تسجيل الدخول»."},
                    409,
                )

            t = now_str()
            pw_hash = hash_password(password)
            token = secrets.token_hex(16)
            cur = conn.execute(
                """
                INSERT INTO users
                (full_name, phone, email, national_id, password_hash, session_token, address, job_title,
                 role, vehicle_type, car_model, cancel_rate, id_card_note, id_card_image, rating, verified, is_banned, is_seeded, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 5.0, 1, 0, 0, ?)
                """,
                (full_name, phone, email, national_id, pw_hash, token, address, job_title, role, vehicle_type, car_model, id_card_note, id_card_image, t),
            )
            uid = cur.lastrowid
            conn.commit()
            user_row = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
            conn.close()
            u_obj = serialize_user(user_row, include_private=False)
            u_obj["token"] = token
            return self._send_json({"user": u_obj})

        if path == "/api/login":
            identifier = (data.get("identifier") or "").strip()
            password = (data.get("password") or "").strip()
            if not identifier or not password:
                return self._send_json({"error": "يرجى إدخال بيانات الحساب وكلمة المرور."}, 400)

            id_err = validate_identifier_format(identifier)
            if id_err:
                return self._send_json({"error": id_err}, 400)

            conn = get_conn()
            row = conn.execute(
                "SELECT * FROM users WHERE phone = ? OR LOWER(email) = LOWER(?) OR national_id = ?",
                (identifier, identifier, identifier),
            ).fetchone()
            if not row:
                conn.close()
                return self._send_json({"error": "الحساب غير موجود، تأكد من البيانات أو أنشئ حساباً جديداً."}, 404)
            if row["is_banned"] == 1:
                conn.close()
                return self._send_json({"error": "تم إيقاف هذا الحساب من قبل إدارة سِكَّة."}, 403)

            expected_hash = row["password_hash"]
            if expected_hash and expected_hash != hash_password(password):
                conn.close()
                return self._send_json({"error": "كلمة المرور غير صحيحة."}, 401)

            token = secrets.token_hex(16)
            conn.execute("UPDATE users SET session_token=?, password_hash=COALESCE(NULLIF(password_hash,''), ?) WHERE id=?", (token, hash_password(password), row["id"]))
            conn.commit()
            conn.close()
            u_obj = serialize_user(row, include_private=False)
            u_obj["token"] = token
            return self._send_json({"user": u_obj})

        if path == "/api/forgot-password/request":
            identifier = (data.get("identifier") or "").strip()
            id_err = validate_identifier_format(identifier)
            if id_err:
                return self._send_json({"error": id_err}, 400)

            conn = get_conn()
            row = conn.execute(
                "SELECT * FROM users WHERE phone = ? OR LOWER(email) = LOWER(?) OR national_id = ?",
                (identifier, identifier, identifier),
            ).fetchone()
            if not row:
                conn.close()
                return self._send_json(
                    {"error": "لم يتم العثور على أي حساب مرتبط بهذا البيان."},
                    404,
                )

            otp_code = f"{secrets.randbelow(900000) + 100000}"
            expires_at = int(time.time()) + 600  # صالح لمدة 10 دقائق
            conn.execute("UPDATE password_resets SET used = 1 WHERE user_id = ? AND used = 0", (row["id"],))
            conn.execute(
                """
                INSERT INTO password_resets (user_id, identifier_used, otp_code, expires_at, used, attempts, created_at)
                VALUES (?, ?, ?, ?, 0, 0, ?)
                """,
                (row["id"], identifier, otp_code, expires_at, now_str()),
            )
            conn.commit()
            conn.close()

            # Attempt optional real SMTP Gmail delivery if configured
            smtp_user = os.environ.get("SIKKA_SMTP_GMAIL")
            smtp_pass = os.environ.get("SIKKA_SMTP_APP_PASSWORD")
            sent_via_smtp = False
            if smtp_user and smtp_pass and row["email"].endswith("@gmail.com"):
                try:
                    msg = EmailMessage()
                    msg["Subject"] = f"كود استعادة كلمة المرور في سِكَّة: {otp_code}"
                    msg["From"] = smtp_user
                    msg["To"] = row["email"]
                    msg.set_content(f"مرحباً {row['full_name']}،\nكود التحقق لاستعادة كلمة المرور الخاصة بك في تطبيق سِكَّة هو: {otp_code}\nصالح لمدة 10 دقائق.")
                    with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=6) as smtp:
                        smtp.login(smtp_user, smtp_pass)
                        smtp.send_message(msg)
                    sent_via_smtp = True
                except Exception:
                    pass

            return self._send_json(
                {
                    "ok": True,
                    "masked_phone": mask_phone(row["phone"]),
                    "masked_email": mask_email(row["email"]),
                    "sent_via_smtp": sent_via_smtp,
                    "otp_notification": otp_code,
                    "expires_in_minutes": 10,
                }
            )

        if path == "/api/forgot-password/reset":
            identifier = (data.get("identifier") or "").strip()
            otp_code = (data.get("otp_code") or "").strip()
            new_password = (data.get("new_password") or "").strip()

            if not otp_code.isdigit() or len(otp_code) != 6:
                return self._send_json({"error": "كود التحقق يجب أن يتكون من 6 أرقام."}, 400)
            if len(new_password) < 6 or len(new_password) > 64:
                return self._send_json({"error": "كلمة المرور الجديدة يجب أن تتكون من 6 إلى 64 حرفاً أو رقماً."}, 400)

            conn = get_conn()
            user_row = conn.execute(
                "SELECT * FROM users WHERE phone = ? OR LOWER(email) = LOWER(?) OR national_id = ?",
                (identifier, identifier, identifier),
            ).fetchone()
            if not user_row:
                conn.close()
                return self._send_json({"error": "الحساب غير موجود."}, 404)

            reset_row = conn.execute(
                """
                SELECT * FROM password_resets
                WHERE user_id = ? AND used = 0
                ORDER BY id DESC LIMIT 1
                """,
                (user_row["id"],),
            ).fetchone()

            if not reset_row:
                conn.close()
                return self._send_json({"error": "لا يوجد طلب استعادة نشط، اطلب كود جديد."}, 400)
            if int(time.time()) > reset_row["expires_at"]:
                conn.execute("UPDATE password_resets SET used = 1 WHERE id = ?", (reset_row["id"],))
                conn.commit()
                conn.close()
                return self._send_json({"error": "انتهت صلاحية الكود (10 دقائق)، اطلب كوداً جديداً."}, 400)
            if reset_row["attempts"] >= 5:
                conn.execute("UPDATE password_resets SET used = 1 WHERE id = ?", (reset_row["id"],))
                conn.commit()
                conn.close()
                return self._send_json({"error": "تم تجاوز الحد الأقصى للمحاولات، اطلب كوداً جديداً."}, 429)

            if not secrets.compare_digest(reset_row["otp_code"], otp_code):
                conn.execute(
                    "UPDATE password_resets SET attempts = attempts + 1 WHERE id = ?",
                    (reset_row["id"],),
                )
                conn.commit()
                rem = max(0, 4 - reset_row["attempts"])
                conn.close()
                return self._send_json({"error": f"كود التحقق غير صحيح (متبقي {rem} محاولات)."}, 400)

            new_hash = hash_password(new_password)
            new_tok = secrets.token_hex(16)
            conn.execute(
                "UPDATE users SET password_hash = ?, session_token = ? WHERE id = ?",
                (new_hash, new_tok, user_row["id"]),
            )
            conn.execute("UPDATE password_resets SET used = 1 WHERE id = ?", (reset_row["id"],))
            conn.commit()
            conn.close()
            return self._send_json({"ok": True, "message": "تم إعادة تعيين كلمة المرور بنجاح! سجل دخولك الآن."})

        if path == "/api/role":
            uid = int(data.get("user_id") or 0)
            role = data.get("role") if data.get("role") in ("rider", "driver") else "rider"
            conn = get_conn()
            conn.execute("UPDATE users SET role=? WHERE id=?", (role, uid))
            conn.commit()
            row = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
            conn.close()
            return self._send_json({"user": serialize_user(row, include_private=False)})

        if path == "/api/rides":
            uid = int(data.get("user_id") or 0)
            listing_type = data.get("listing_type") or "rider_request"
            part = data.get("part") if data.get("part") in ("free", "paid") else "paid"
            vehicle_type = data.get("vehicle_type") if data.get("vehicle_type") in ("car", "moto", "scooter", "bike") else "car"
            distance_km = max(1.2, float(data.get("distance_km") or 13.0))
            uber_estimate = calc_uber_estimate(distance_km, vehicle_type)
            proposed_price = 0.0 if part == "free" else max(0.0, float(data.get("proposed_price") or 0))
            if part == "paid" and (proposed_price < 5 or proposed_price > 2500):
                return self._send_json({"error": "السعر في المشاوير المدفوعة يجب أن يكون بين 5 ج.م و 2500 ج.م."}, 400)
            max_seats = 4 if vehicle_type == "car" else 1
            seats = max(1, min(max_seats, int(data.get("seats") or 1)))
            payment_method = data.get("payment_method") or "cash_instapay"
            has_ac = 1 if (vehicle_type == "car" and data.get("has_ac", True)) else 0
            no_smoking = 1 if data.get("no_smoking", True) else 0
            women_only = 1 if data.get("women_only", False) else 0
            safety_pin = str(random.randint(1000, 9999))
            note = (data.get("note") or "").strip()[:180]
            t = now_str()

            conn = get_conn()
            cur = conn.execute(
                """
                INSERT INTO rides
                (user_id, listing_type, part, vehicle_type, from_id, from_name, from_lat, from_lng,
                 to_id, to_name, to_lat, to_lng, distance_km, uber_estimate, seats, proposed_price,
                 payment_method, has_ac, no_smoking, women_only, safety_pin, note, status, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
                """,
                (
                    uid,
                    listing_type,
                    part,
                    vehicle_type,
                    data.get("from_id", "custom"),
                    data.get("from_name", "نقطة انطلاق"),
                    float(data.get("from_lat", 30.0561)),
                    float(data.get("from_lng", 31.3394)),
                    data.get("to_id", "custom"),
                    data.get("to_name", "وجهة الوصول"),
                    float(data.get("to_lat", 30.0169)),
                    float(data.get("to_lng", 31.4342)),
                    distance_km,
                    uber_estimate,
                    seats,
                    proposed_price,
                    payment_method,
                    has_ac,
                    no_smoking,
                    women_only,
                    safety_pin,
                    note or (
                        "مشوار مجاني في طريقي"
                        if part == "free"
                        else f"مشاركة طريق بسعر {proposed_price:g} ج.م (أوفر من أوبر {uber_estimate:g} ج.م)"
                    ),
                    t,
                ),
            )
            ride_id = cur.lastrowid
            conn.commit()
            conn.close()
            return self._send_json({"ok": True, "ride_id": ride_id})

        if path == "/api/rides/cancel":
            ride_id = int(data.get("ride_id") or 0)
            uid = int(data.get("user_id") or 0)
            conn = get_conn()
            conn.execute("UPDATE rides SET status='cancelled' WHERE id=? AND user_id=?", (ride_id, uid))
            conn.commit()
            conn.close()
            return self._send_json({"ok": True})

        if path == "/api/offers":
            ride_id = int(data.get("ride_id") or 0)
            from_uid = int(data.get("from_user_id") or 0)
            amount = max(0.0, float(data.get("amount") or 0))
            note = (data.get("note") or "").strip()
            t = now_str()

            conn = get_conn()
            ride = conn.execute("SELECT * FROM rides WHERE id = ?", (ride_id,)).fetchone()
            if not ride:
                conn.close()
                return self._send_json({"error": "الرحلة غير موجودة"}, 404)

            target_uid = int(data.get("to_user_id") or ride["user_id"])
            owner = conn.execute("SELECT * FROM users WHERE id = ?", (target_uid,)).fetchone()
            uber_est = float(ride["uber_estimate"] or 180)

            cur = conn.execute(
                """
                INSERT INTO offers (ride_id, from_user_id, to_user_id, amount, status, note, created_at)
                VALUES (?, ?, ?, ?, 'pending', ?, ?)
                """,
                (
                    ride_id,
                    from_uid,
                    target_uid,
                    amount,
                    note or (f"عرض بمبلغ {amount:g} ج.م" if amount > 0 else "توصيلة مجانية في طريقي (0 ج.م)"),
                    t,
                ),
            )
            offer_id = cur.lastrowid

            # Smart response ONLY when interacting with seeded demo drivers/riders; real users respond themselves!
            auto_feedback = None
            if owner and owner["is_seeded"] == 1 and target_uid != from_uid:
                asked = float(ride["proposed_price"] or 0)
                if (amount == 0 and ride["listing_type"] == "rider_request") or (asked == 0 and amount == 0):
                    conn.execute("UPDATE offers SET status='accepted' WHERE id=?", (offer_id,))
                    conn.execute(
                        "UPDATE rides SET status='accepted', agreed_price=0, matched_user_id=? WHERE id=?",
                        (from_uid, ride_id),
                    )
                    auto_feedback = "accepted"
                elif asked > 0 and amount >= asked * 0.85:
                    conn.execute("UPDATE offers SET status='accepted' WHERE id=?", (offer_id,))
                    conn.execute(
                        "UPDATE rides SET status='accepted', agreed_price=?, matched_user_id=? WHERE id=?",
                        (amount, from_uid, ride_id),
                    )
                    auto_feedback = "accepted"
                else:
                    conn.execute("UPDATE offers SET status='rejected' WHERE id=?", (offer_id,))
                    base_target = asked if asked > 0 else uber_est * 0.4
                    mid_price = min(uber_est - 15, max(15.0, round(((base_target + amount) / 2) / 5) * 5))
                    if mid_price == amount:
                        mid_price = amount + 10
                    save_diff = max(5.0, uber_est - mid_price)
                    conn.execute(
                        """
                        INSERT INTO offers (ride_id, from_user_id, to_user_id, amount, status, note, created_at)
                        VALUES (?, ?, ?, ?, 'pending', ?, ?)
                        """,
                        (
                            ride_id,
                            target_uid,
                            from_uid,
                            mid_price,
                            f"إيه رأيك نخليها {mid_price:g} ج.م؟ برضه أوفر من أوبر بـ {save_diff:g} ج.م!",
                            t,
                        ),
                    )
                    auto_feedback = "countered"

            conn.commit()
            conn.close()
            return self._send_json({"ok": True, "offer_id": offer_id, "auto_feedback": auto_feedback})

        if path == "/api/offers/respond":
            offer_id = int(data.get("offer_id") or 0)
            action = data.get("action")
            conn = get_conn()
            off = conn.execute("SELECT * FROM offers WHERE id = ?", (offer_id,)).fetchone()
            if not off:
                conn.close()
                return self._send_json({"error": "العرض غير موجود"}, 404)

            if action == "accept":
                conn.execute("UPDATE offers SET status='accepted' WHERE id=?", (offer_id,))
                conn.execute(
                    "UPDATE offers SET status='rejected' WHERE ride_id=? AND id != ? AND status='pending'",
                    (off["ride_id"], offer_id),
                )
                ride = conn.execute("SELECT * FROM rides WHERE id=?", (off["ride_id"],)).fetchone()
                matched_uid = off["from_user_id"] if off["from_user_id"] != ride["user_id"] else off["to_user_id"]
                conn.execute(
                    "UPDATE rides SET status='accepted', agreed_price=?, matched_user_id=? WHERE id=?",
                    (off["amount"], matched_uid, off["ride_id"]),
                )
                conn.execute(
                    "INSERT INTO messages (sender_id, receiver_id, text, gps_json, created_at) VALUES (?, ?, ?, '', ?)",
                    (
                        off["to_user_id"],
                        off["from_user_id"],
                        f"✅ تم الاتفاق على المشوار بمبلغ {off['amount']:g} ج.م! كود الأمان للركوب: ({ride['safety_pin']}).",
                        now_str(),
                    ),
                )
            else:
                conn.execute("UPDATE offers SET status='rejected' WHERE id=?", (offer_id,))

            conn.commit()
            conn.close()
            return self._send_json({"ok": True, "action": action})

        if path == "/api/reviews":
            reviewer_id = int(data.get("reviewer_id") or 0)
            target_uid = int(data.get("target_user_id") or 0) or None
            ride_id = int(data.get("ride_id") or 0) or None
            stars = max(1, min(5, int(data.get("stars") or 5)))
            comment = (data.get("comment") or "").strip()
            if not reviewer_id:
                return self._send_json({"error": "تسجيل الدخول مطلوب"}, 400)

            conn = get_conn()
            conn.execute(
                "INSERT INTO reviews (ride_id, reviewer_id, target_user_id, stars, comment, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (ride_id, reviewer_id, target_uid, stars, comment, now_str()),
            )
            if target_uid:
                avg_row = conn.execute(
                    "SELECT AVG(stars) AS avg_s FROM reviews WHERE target_user_id = ?",
                    (target_uid,),
                ).fetchone()
                if avg_row and avg_row["avg_s"]:
                    conn.execute("UPDATE users SET rating = ? WHERE id = ?", (round(avg_row["avg_s"], 2), target_uid))
            if ride_id:
                conn.execute("UPDATE rides SET status='completed' WHERE id=?", (ride_id,))
            conn.commit()
            conn.close()
            return self._send_json({"ok": True})

        if path == "/api/messages":
            sender_id = int(data.get("sender_id") or 0)
            receiver_id = int(data.get("receiver_id") or 0)
            text = (data.get("text") or "").strip()
            gps_obj = data.get("gps")
            gps_json = json.dumps(gps_obj, ensure_ascii=False) if gps_obj else ""
            if not text or not sender_id or not receiver_id:
                return self._send_json({"error": "بيانات الرسالة ناقصة"}, 400)

            t = now_str()
            conn = get_conn()
            conn.execute(
                "INSERT INTO messages (sender_id, receiver_id, text, gps_json, created_at) VALUES (?, ?, ?, ?, ?)",
                (sender_id, receiver_id, text, gps_json, t),
            )

            rec = conn.execute("SELECT * FROM users WHERE id = ?", (receiver_id,)).fetchone()
            if rec and rec["is_seeded"] == 1:
                reply_text = (
                    "وصلني موقع الـ GPS بتاعك بدقة، أنا في الطريق إليك حالاً 🎯"
                    if gps_obj
                    else f"تمام معاك {rec['full_name']}، متابع معاك على الخريطة وفي الطريق 👍"
                )
                conn.execute(
                    "INSERT INTO messages (sender_id, receiver_id, text, gps_json, created_at) VALUES (?, ?, ?, '', ?)",
                    (receiver_id, sender_id, reply_text, now_str()),
                )

            conn.commit()
            conn.close()
            return self._send_json({"ok": True})

        # ================= PROTECTED ADMIN ACTIONS =================
        if path.startswith("/api/admin/"):
            if not self._is_admin():
                return self._send_json({"error": "غير مصرح"}, 403)

            conn = get_conn()
            if path == "/api/admin/toggle-ban":
                uid = int(data.get("user_id") or 0)
                ban = 1 if data.get("ban") else 0
                conn.execute("UPDATE users SET is_banned=? WHERE id=?", (ban, uid))
                conn.commit()
                conn.close()
                return self._send_json({"ok": True})

            if path == "/api/admin/delete-ride":
                rid = int(data.get("ride_id") or 0)
                conn.execute("DELETE FROM offers WHERE ride_id=?", (rid,))
                conn.execute("DELETE FROM rides WHERE id=?", (rid,))
                conn.commit()
                conn.close()
                return self._send_json({"ok": True})

            if path == "/api/admin/clear-seeded":
                conn.execute("DELETE FROM offers WHERE from_user_id IN (SELECT id FROM users WHERE is_seeded=1) OR ride_id IN (SELECT id FROM rides WHERE user_id IN (SELECT id FROM users WHERE is_seeded=1))")
                conn.execute("DELETE FROM rides WHERE user_id IN (SELECT id FROM users WHERE is_seeded=1)")
                conn.execute("DELETE FROM users WHERE is_seeded=1")
                conn.commit()
                conn.close()
                return self._send_json({"ok": True})

            conn.close()

        return self._send_json({"error": "مسار غير موجود"}, 404)


if __name__ == "__main__":
    init_db()
    server = ThreadingHTTPServer(("0.0.0.0", PORT), SikkaRequestHandler)
    print(f"SIKKA Production Server running on http://0.0.0.0:{PORT} | Admin: /admin", flush=True)
    server.serve_forever()
