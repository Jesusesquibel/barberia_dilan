import json
import hmac
import os
import re
import secrets
import sqlite3
from contextlib import closing
from datetime import date, datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlsplit


ROOT = Path(__file__).resolve().parent
DATABASE = ROOT / "reservations.sqlite3"
SCHEMA = ROOT / "schema.sql"
GALLERY = ROOT / "gallery"
GALLERY_IMAGE_EXTENSIONS = {".avif", ".gif", ".jpeg", ".jpg", ".png", ".webp"}
AVAILABLE_TIMES = tuple(
    f"{((hour - 1) % 12) + 1:02d}:{minute:02d} {'PM' if hour >= 12 else 'AM'}"
    for hour in range(10, 20)
    for minute in (0, 30)
)
SERVICES = {
    "Corte de Cabello ($180)",
    "Arreglo de Barba ($130)",
    "Afeitado Tradicional ($150)",
    "Combo Corte + Ritual de Barba ($280)",
}
"""Se agregan las credenciales de administrador a través de variables de entorno para mayor seguridad."""
MAX_REQUEST_BYTES = 16_384
ADMIN_USER = os.getenv("BARBER_ADMIN_USER", "admin")
ADMIN_PASSWORD = os.getenv("BARBER_ADMIN_PASSWORD", "barber123")
ADMIN_SESSIONS = set()


def parse_date(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise ValueError("La fecha debe tener el formato AAAA-MM-DD.")
    return date.fromisoformat(value)


class BookingHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def send_json_with_cookie(self, status, payload, cookie=None):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        self.wfile.write(body)

    def get_session_token(self):
        cookie = self.headers.get("Cookie", "")
        for item in cookie.split(";"):
            name, separator, value = item.strip().partition("=")
            if separator and name == "barber_admin":
                return value
        return None

    def is_admin_authenticated(self):
        token = self.get_session_token()
        return bool(token and token in ADMIN_SESSIONS)

    def do_GET(self):
        request = urlsplit(self.path)
        if request.path == "/admin":
            self.send_response(302)
            self.send_header("Location", "/admin.html")
            self.end_headers()
            return
        if request.path == "/api/gallery":
            photos = []
            if GALLERY.is_dir():
                for image in sorted(GALLERY.iterdir(), key=lambda item: item.name.lower()):
                    if (
                        not image.is_file()
                        or image.is_symlink()
                        or image.suffix.lower() not in GALLERY_IMAGE_EXTENSIONS
                    ):
                        continue
                    category_match = re.match(r"^(fade|barba)[-_ ]", image.stem, re.IGNORECASE)
                    category = category_match.group(1).lower() if category_match else "all"
                    title = image.stem
                    if category_match:
                        title = title[category_match.end():]
                    title = re.sub(r"[-_]+", " ", title).strip().title() or "Corte"
                    photos.append({
                        "src": f"/gallery/{quote(image.name)}",
                        "title": title,
                        "category": category,
                    })
            self.send_json(200, {"photos": photos})
            return
        if request.path.startswith("/gallery/"):
            filename = unquote(request.path[len("/gallery/"):])
            image = GALLERY / filename
            if (
                not filename
                or Path(filename).name != filename
                or image.suffix.lower() not in GALLERY_IMAGE_EXTENSIONS
                or image.is_symlink()
                or not image.is_file()
            ):
                self.send_error(404)
                return
            super().do_GET()
            return
        if request.path == "/api/admin/reservations":
            if not self.is_admin_authenticated():
                self.send_json(401, {"error": "Debes iniciar sesión."})
                return
            with closing(sqlite3.connect(DATABASE)) as connection:
                rows = connection.execute(
                    """
                    SELECT id, client_name, client_phone, service, notes,
                           appointment_date, appointment_time, created_at
                    FROM appointments
                    ORDER BY id ASC
                    """
                ).fetchall()
            reservations = [
                {
                    "id": row[0],
                    "name": row[1],
                    "phone": row[2],
                    "service": row[3],
                    "notes": row[4],
                    "date": row[5],
                    "time": row[6],
                    "createdAt": row[7],
                }
                for row in rows
            ]
            self.send_json(200, {"reservations": reservations})
            return
        if request.path != "/api/availability":
            if request.path.startswith("/api/"):
                self.send_json(404, {"error": "La ruta solicitada no existe."})
                return
            if request.path not in (
                "/", "/index.html", "/script.js", "/styles.css",
                "/admin", "/admin.html",
            ):
                self.send_error(404)
                return
            super().do_GET()
            return

        requested_date = parse_qs(request.query).get("date", [""])[0]
        try:
            parse_date(requested_date)
        except ValueError as error:
            self.send_json(400, {"error": str(error)})
            return

        with closing(sqlite3.connect(DATABASE)) as connection:
            rows = connection.execute(
                "SELECT appointment_time FROM appointments WHERE appointment_date = ?",
                (requested_date,),
            ).fetchall()
        booked_times = [row[0] for row in rows]
        self.send_json(200, {
            "bookedTimes": booked_times,
            "availableTimes": [time for time in AVAILABLE_TIMES if time not in booked_times],
        })

    def do_POST(self):
        request_path = urlsplit(self.path).path
        if request_path == "/api/admin/login":
            content_length = int(self.headers.get("Content-Length", "0"))
            try:
                payload = json.loads(self.rfile.read(content_length).decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError, ValueError):
                payload = {}
            user = payload.get("username", "")
            password = payload.get("password", "")
            if not hmac.compare_digest(str(user), ADMIN_USER) or not hmac.compare_digest(str(password), ADMIN_PASSWORD):
                self.send_json(401, {"error": "Usuario o contraseña incorrectos."})
                return
            token = secrets.token_urlsafe(32)
            ADMIN_SESSIONS.add(token)
            self.send_json_with_cookie(
                200,
                {"message": "Sesión iniciada."},
                f"barber_admin={token}; HttpOnly; SameSite=Strict; Path=/",
            )
            return

        if request_path == "/api/admin/logout":
            token = self.get_session_token()
            if token:
                ADMIN_SESSIONS.discard(token)
            self.send_json_with_cookie(
                200,
                {"message": "Sesión cerrada."},
                "barber_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
            )
            return

        if request_path != "/api/appointments":
            self.send_json(404, {"error": "La ruta solicitada no existe."})
            return

        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_json(400, {"error": "La solicitud no es válida."})
            return
        if content_length <= 0 or content_length > MAX_REQUEST_BYTES:
            self.send_json(413, {"error": "La solicitud está vacía o es demasiado grande."})
            return

        try:
            payload = json.loads(self.rfile.read(content_length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self.send_json(400, {"error": "El contenido de la solicitud no es JSON válido."})
            return
        if not isinstance(payload, dict):
            self.send_json(400, {"error": "Los datos de la reservación no son válidos."})
            return

        name = payload.get("name")
        phone = payload.get("phone")
        service = payload.get("service")
        notes = payload.get("notes", "")
        appointment_time = payload.get("time")
        requested_date = payload.get("date")

        if not isinstance(name, str) or not name.strip() or len(name.strip()) > 100:
            self.send_json(400, {"error": "Escribe un nombre de hasta 100 caracteres."})
            return
        if not isinstance(phone, str) or not phone.strip() or len(phone.strip()) > 30:
            self.send_json(400, {"error": "Escribe un teléfono válido de hasta 30 caracteres."})
            return
        if not isinstance(service, str) or service not in SERVICES:
            self.send_json(400, {"error": "Selecciona un servicio válido."})
            return
        if not isinstance(notes, str) or len(notes) > 500:
            self.send_json(400, {"error": "Las notas no pueden superar 500 caracteres."})
            return
        if appointment_time not in AVAILABLE_TIMES:
            self.send_json(400, {"error": "Selecciona un horario válido."})
            return
        try:
            parsed_date = parse_date(requested_date)
        except ValueError as error:
            self.send_json(400, {"error": str(error)})
            return
        if parsed_date < date.today():
            self.send_json(400, {"error": "No se pueden reservar fechas pasadas."})
            return
        now = datetime.now().astimezone()
        appointment_time_value = datetime.strptime(appointment_time, "%I:%M %p").time()
        appointment_datetime = datetime.combine(
            parsed_date,
            appointment_time_value,
            tzinfo=now.tzinfo,
        )
        if appointment_datetime <= now:
            self.send_json(400, {"error": "No se puede reservar un horario que ya pasó."})
            return

        try:
            with closing(sqlite3.connect(DATABASE, timeout=10)) as connection:
                with connection:
                    cursor = connection.execute(
                        """
                        INSERT INTO appointments
                            (client_name, client_phone, service, notes, appointment_date, appointment_time)
                        VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        (
                            name.strip(),
                            phone.strip(),
                            service,
                            notes.strip(),
                            requested_date,
                            appointment_time,
                        ),
                    )
                    appointment_id = cursor.lastrowid
        except sqlite3.IntegrityError:
            self.send_json(409, {"error": "Ese horario ya fue reservado. Elige otro horario o fecha."})
            return

        self.send_json(201, {"id": appointment_id, "message": "Reservación guardada."})


def initialize_database():
    with closing(sqlite3.connect(DATABASE)) as connection:
        connection.executescript(SCHEMA.read_text(encoding="utf-8"))


if __name__ == "__main__":
    initialize_database()
    server = ThreadingHTTPServer(("127.0.0.1", 8000), BookingHandler)
    print("Barber Dilan disponible en http://127.0.0.1:8000")
    print("Administración disponible en http://127.0.0.1:8000/admin.html")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServidor detenido.")
    finally:
        server.server_close()
