"""Copia local cifrada del historial de ubicación (location_points), para poder aligerar la base de datos.

  python agent/archive_locations.py export            baja los días completos que falten (o cuya copia esté incompleta)
  python agent/archive_locations.py verify            descifra todo y lo compara con la huella que calculó la base
  python agent/archive_locations.py restore DIA FICH  escribe un día (AAAA-MM-DD, UTC) descifrado en un CSV
  python agent/archive_locations.py thin [--yes]      quita de la base los puntos repetidos en reposo de los días guardados
  python agent/archive_locations.py key               enseña la clave de recuperación, para guardarla aparte

Un fichero por día UTC en LIFEDECK_ARCHIVE (por defecto C:\\Proyectos\\LifeDeck-archivo): CSV comprimido y cifrado con
AES-256-GCM. La clave es aleatoria y se guarda protegida con DPAPI: solo la abre tu usuario de Windows en este PC, así
que sin la clave de recuperación un PC roto o reinstalado deja la copia ilegible.

Solo lee de la base (supabase db query --read-only, con la sesión de la CLI), salvo `thin --yes`, que borra: usa
thin_location_points (migración 0072), que no toca un día si no tiene justo los puntos de la copia.
Un día ya guardado no se pisa con una versión que tenga menos puntos (la base ya aligerada).
"""
import base64
import ctypes
import gzip
import hashlib
import json
import os
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from ctypes import wintypes
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

REPO = Path(__file__).resolve().parent.parent
ARCHIVE = Path(os.environ.get("LIFEDECK_ARCHIVE", r"C:\Proyectos\LifeDeck-archivo"))
KEY_FILE = ARCHIVE / "clave.dpapi"
MAGIC = b"LDLOC1\n"
HEADER = "id,user_id,t_us,lat,lon,acc,alt,speed,motion,battery"
PARALLEL = 4

ROW = "concat(id, ',', user_id, ',', (extract(epoch from t) * 1000000)::bigint, ',', lat, ',', lon, ',', acc, ',', alt, ',', speed, ',', replace(motion, ',', ';'), ',', battery)"


# ---------- clave ----------

class _Blob(ctypes.Structure):
    _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]


def _dpapi(func: str, data: bytes) -> bytes:
    buf = ctypes.create_string_buffer(data, len(data))
    src = _Blob(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))
    out = _Blob()
    fn = getattr(ctypes.windll.crypt32, func)
    if not fn(ctypes.byref(src), None, None, None, None, 0, ctypes.byref(out)):
        raise ctypes.WinError()
    try:
        return ctypes.string_at(out.pbData, out.cbData)
    finally:
        free = ctypes.windll.kernel32.LocalFree
        free.argtypes = [ctypes.c_void_p]
        free(out.pbData)


def load_key(create: bool = False) -> bytes:
    if KEY_FILE.exists():
        return _dpapi("CryptUnprotectData", KEY_FILE.read_bytes())
    # Con copias hechas y sin clave, crear otra nueva mezclaría ficheros que no se abren con la misma.
    if not create or any(ARCHIVE.glob("*.ldloc")):
        sys.exit(f"No está la clave ({KEY_FILE}).")
    ARCHIVE.mkdir(parents=True, exist_ok=True)
    key = AESGCM.generate_key(bit_length=256)
    write_atomic(KEY_FILE, _dpapi("CryptProtectData", key))
    return key


# ---------- ficheros ----------

def write_atomic(path: Path, data: bytes) -> None:
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "wb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def day_file(day: str) -> Path:
    return ARCHIVE / f"{day}.ldloc"


def seal(key: bytes, day: str, meta: dict, body: str) -> bytes:
    plain = json.dumps(meta).encode() + b"\n" + body.encode()
    nonce = os.urandom(12)
    return MAGIC + nonce + AESGCM(key).encrypt(nonce, gzip.compress(plain, 9), day.encode())


def unseal(key: bytes, day: str) -> tuple[dict, str]:
    raw = day_file(day).read_bytes()
    if not raw.startswith(MAGIC):
        raise ValueError("formato desconocido")
    raw = raw[len(MAGIC):]
    # El día va autenticado: un fichero renombrado a otro día no se abre.
    plain = gzip.decompress(AESGCM(key).decrypt(raw[:12], raw[12:], day.encode()))
    head, body = plain.split(b"\n", 1)
    return json.loads(head), body.decode()


def check(meta: dict, body: str) -> bool:
    n = len(body.split("\n")) if body else 0
    return n == meta["n"] and hashlib.md5(body.encode()).hexdigest() == meta["md5"]


# ---------- base de datos ----------

def query(sql: str, write: bool = False) -> list[dict]:
    fd, name = tempfile.mkstemp(suffix=".sql")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(sql)
        r = subprocess.run(
            ["npx.cmd", "-y", "supabase", "db", "query", "--remote", "--yes" if write else "--read-only", "--agent", "yes", "--file", name],
            cwd=REPO, capture_output=True, timeout=300,
        )
    finally:
        os.unlink(name)
    out = r.stdout.decode("utf-8")
    if r.returncode != 0 or "{" not in out:
        raise RuntimeError(f"supabase db query: {r.stderr.decode('utf-8', 'replace')[-400:]}")
    return json.loads(out[out.index("{"):])["rows"]


def bounds(day: str) -> str:
    nxt = (date.fromisoformat(day) + timedelta(days=1)).isoformat()
    return f"t >= '{day} 00:00:00+00' and t < '{nxt} 00:00:00+00'"


# ---------- órdenes ----------

def export_day(key: bytes, day: str) -> str:
    row = query(
        f"select count(*) as n, md5(coalesce(string_agg(l, E'\\n' order by id), '')) as md5, "
        f"coalesce(string_agg(l, E'\\n' order by id), '') as body "
        f"from (select id, {ROW} as l from public.location_points where {bounds(day)}) s"
    )[0]
    body = row.pop("body")
    meta = {"day": day, "n": int(row["n"]), "md5": row["md5"], "columns": HEADER, "exported_at": datetime.now(timezone.utc).isoformat()}
    if not check(meta, body):
        raise RuntimeError(f"{day}: lo recibido no coincide con la huella de la base")
    write_atomic(day_file(day), seal(key, day, meta, body))
    back, again = unseal(key, day)
    if back != meta or again != body:
        raise RuntimeError(f"{day}: la copia escrita no se lee igual")
    return f"{day}  {meta['n']:>6} puntos  {day_file(day).stat().st_size / 1024:>6.0f} KB"


def export() -> int:
    key = load_key(create=True)
    today = datetime.now(timezone.utc).date().isoformat()
    remote = query("select (t at time zone 'UTC')::date::text as day, count(*) as n from public.location_points group by 1 order by 1")
    todo = []
    for r in remote:
        if r["day"] >= today:  # el día en curso aún está entrando
            continue
        if day_file(r["day"]).exists() and unseal(key, r["day"])[0]["n"] >= int(r["n"]):
            continue
        todo.append(r["day"])
    failed = 0
    with ThreadPoolExecutor(PARALLEL) as pool:
        for day, job in [(d, pool.submit(export_day, key, d)) for d in todo]:
            try:
                print(job.result(), flush=True)
            except Exception as e:  # noqa: BLE001 — un día que falla no para los demás
                failed += 1
                print(f"{day}  FALLO: {e}", flush=True)
    print(f"{len(todo) - failed} días guardados, {failed} fallidos, {len(remote)} días en la base.")
    return 1 if failed else 0


def verify() -> int:
    key = load_key()
    bad = total = 0
    files = sorted(ARCHIVE.glob("*.ldloc"))
    for f in files:
        try:
            meta, body = unseal(key, f.stem)
            ok = meta["day"] == f.stem and check(meta, body)
            total += meta["n"]
        except Exception:  # noqa: BLE001
            ok = False
        if not ok:
            bad += 1
            print(f"{f.stem}  DAÑADO")
    print(f"{len(files)} días, {total} puntos, {bad} dañados, {sum(f.stat().st_size for f in files) / 1e6:.1f} MB en disco.")
    return 1 if bad else 0


def thin(yes: bool) -> int:
    key = load_key()
    days = []
    for f in sorted(ARCHIVE.glob("*.ldloc")):
        meta, body = unseal(key, f.stem)
        users = {line.split(",", 2)[1] for line in body.split("\n")}
        if not check(meta, body) or len(users) != 1:
            print(f"{f.stem}  se salta: copia dañada o de varios usuarios")
            continue
        days.append((f.stem, users.pop(), meta["n"]))
    remote = {r["day"]: int(r["n"]) for r in query("select (t at time zone 'UTC')::date::text as day, count(*) as n from public.location_points group by 1")}
    todo = [d for d in days if remote.get(d[0]) == d[2]]
    print(f"{len(todo)} de {len(days)} días guardados coinciden con la base ({sum(d[2] for d in todo)} puntos).")
    if not yes:
        print("No se ha borrado nada. Con --yes se aligeran.")
        return 0
    gone = failed = 0
    for day, user, n in todo:
        try:
            got = query(f"select public.thin_location_points('{user}'::uuid, '{day}'::date, {n}) as gone", write=True)[0]["gone"]
            print(f"{day}  {n:>6} -> {n - got if got is not None else 'sin tocar'}", flush=True)
            gone += got or 0
        except Exception as e:  # noqa: BLE001 — cada día es una transacción aparte
            failed += 1
            print(f"{day}  FALLO: {e}", flush=True)
    print(f"{gone} puntos borrados, {failed} días fallidos. Para devolver el espacio: vacuum full public.location_points;")
    return 1 if failed else 0


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    match sys.argv[1:]:
        case ["export"]:
            return export()
        case ["verify"]:
            return verify()
        case ["restore", day, target]:
            meta, body = unseal(load_key(), day)
            if not check(meta, body):
                sys.exit("La copia de ese día está dañada.")
            Path(target).write_text(f"{HEADER}\n{body}\n", encoding="utf-8")
            print(f"{meta['n']} puntos en {target} (sin cifrar: bórralo al terminar).")
            return 0
        case ["thin"]:
            return thin(False)
        case ["thin", "--yes"]:
            return thin(True)
        case ["key"]:
            print(base64.b64encode(load_key()).decode())
            return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main())
