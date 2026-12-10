"""Pruebas contra el emulador oficial. Solo acepta localhost y un proyecto demo.

Ejecutar con: python3 tests/firestore-rules.e4.test.py
Requiere el emulador en 127.0.0.1:18787 con las reglas del repositorio.
No requiere SDK, credenciales, dependencias ni acceso al proyecto real.
"""
import base64
import json
import time
import unittest
import urllib.error
import urllib.request
import uuid

PROJECT = "demo-kpk-rules"
BASE = f"http://127.0.0.1:18787/v1/projects/{PROJECT}/databases/(default)"
assert PROJECT.startswith("demo-") and BASE.startswith("http://127.0.0.1:")
LOCAL_HTTP = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def encode(value):
    if value is None:
        return {"nullValue": None}
    if isinstance(value, bool):
        return {"booleanValue": value}
    if isinstance(value, int):
        return {"integerValue": str(value)}
    if isinstance(value, float):
        return {"doubleValue": value}
    if isinstance(value, str):
        return {"stringValue": value}
    if isinstance(value, list):
        return {"arrayValue": {"values": [encode(item) for item in value]}}
    return {"mapValue": {"fields": {key: encode(item) for key, item in value.items()}}}


def fields(data):
    return {key: encode(value) for key, value in data.items()}


def token(uid, email):
    def segment(value):
        return base64.urlsafe_b64encode(json.dumps(value).encode()).decode().rstrip("=")
    now = int(time.time())
    return segment({"alg": "none", "typ": "JWT"}) + "." + segment({
        "aud": PROJECT, "iss": f"https://securetoken.google.com/{PROJECT}",
        "sub": uid, "user_id": uid, "email": email, "email_verified": True,
        "iat": now, "exp": now + 3600, "auth_time": now,
        "firebase": {"sign_in_provider": "custom", "identities": {}},
    }) + "."


ACTORS = {
    "owner": "owner",  # Bypass administrativo exclusivo del emulador para preparar datos ficticios.
    "user": token("rules-user", "user@example.invalid"),
    "inactive": token("rules-inactive", "inactive@example.invalid"),
    "initial": token("rules-initial", "atencion@arcano33.com"),
}


def request(method, suffix, payload=None, actor="user"):
    headers = {"Content-Type": "application/json"}
    if actor is not None:
        headers["Authorization"] = "Bearer " + ACTORS[actor]
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(BASE + suffix, data=data, headers=headers, method=method)
    try:
        with LOCAL_HTTP.open(req, timeout=20) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as error:
        try:
            return error.code, json.load(error)
        finally:
            error.close()


class FirestoreRules(unittest.TestCase):
    def setUp(self):
        self.workspace = "rules-" + uuid.uuid4().hex[:12]
        self.prefix = f"workspaces/{self.workspace}/"
        self.control = "metadata/fondosCuentasControl"
        self.put("usuarios/rules-user", {"activo": True, "rol": "Usuario normal"}, "owner")
        self.put("usuarios/rules-inactive", {"activo": False, "rol": "Usuario normal"}, "owner")
        self.put("catalogos/cuentasBancos/items/bac", {"id": "bac", "nombre": "Cuenta ficticia", "activo": True}, "owner")

    def put(self, path, data, actor="user", expected=200):
        status, body = request("PATCH", "/documents/" + self.prefix + path, {"fields": fields(data)}, actor)
        self.assertEqual(status, expected, body)
        return body

    def get(self, path, actor="owner", expected=200):
        status, body = request("GET", "/documents/" + self.prefix + path, actor=actor)
        self.assertEqual(status, expected, body)
        return body

    def write(self, path, data):
        return {"update": {"name": f"projects/{PROJECT}/databases/(default)/documents/" + self.prefix + path, "fields": fields(data)}}

    def commit(self, writes, expected=200, actor="user"):
        status, body = request("POST", "/documents:commit", {"writes": writes}, actor)
        self.assertEqual(status, expected, body)

    def activate(self):
        self.put(self.control, {"version": 1, "revision": 1})

    def test_authentication_and_membership(self):
        self.put("gastos/anonymous", {"id": "anonymous"}, actor=None, expected=403)
        self.put("gastos/inactive", {"id": "inactive"}, actor="inactive", expected=403)
        self.get("catalogos/cuentasBancos/items/bac", actor=None, expected=403)
        self.get("catalogos/cuentasBancos/items/bac", actor="user")

    def test_legacy_before_activation_and_block_after(self):
        self.put("gastos/legacy", {"id": "legacy", "monto": 100})
        self.activate()
        for collection in ["cobros", "gastos", "pagosProveedores", "casaGastos", "prestamosFinancieros", "catalogos/cuentasBancos/items"]:
            self.put(collection + "/old-client", {"id": "old-client"}, expected=403)
        self.put("gastos/admin-old-client", {"id": "admin-old-client"}, actor="initial", expected=403)

    def test_protocol_version_revision_and_no_deletion(self):
        self.put(self.control, {"version": 2, "revision": 1}, expected=403)
        self.put(self.control, {"version": 1, "revision": 5}, expected=403)
        self.activate()
        self.put(self.control, {"version": 1, "revision": 1}, expected=403)
        self.put(self.control, {"version": 1, "revision": 0}, expected=403)
        self.put(self.control, {"version": 2, "revision": 2}, expected=403)
        self.put(self.control, {"version": 1, "revision": 2, "extra": "invalid"}, expected=403)
        status, _ = request("DELETE", "/documents/" + self.prefix + self.control, actor="initial")
        self.assertEqual(status, 403)

    def test_atomic_multicuenta_and_stale_attempt(self):
        self.activate()
        payment = {"id": "p1", "montoPagado": 20000, "activo": True, "financiamiento": {
            "version": 5, "moneda": "NIO", "origen": "financiero_mixto", "montoFinanciero": 12000,
            "montoPropio": 8000, "seleccionCuentas": ["bac", "usd"],
        }}
        self.commit([
            self.write("pagosProveedores/p1", payment),
            self.write("catalogos/cuentasBancos/items/bac", {"id": "bac", "fondosPropiosRevision": 1}),
            self.write(self.control, {"version": 1, "revision": 2}),
        ])
        self.commit([
            self.write("gastos/stale", {"id": "stale"}),
            self.write(self.control, {"version": 1, "revision": 2}),
        ], expected=403)
        self.get("gastos/stale", expected=404)
        self.assertEqual(self.get(self.control)["fields"]["revision"]["integerValue"], "2")
        self.commit([
            self.write("pagosProveedores/p1", {**payment, "activo": False}),
            self.write(self.control, {"version": 1, "revision": 3}),
        ])

    def test_delete_rejected_without_partial_protocol_change(self):
        self.activate()
        self.put("pagosProveedores/p1", {"id": "p1"}, "owner")
        path = f"projects/{PROJECT}/databases/(default)/documents/{self.prefix}pagosProveedores/p1"
        self.commit([{"delete": path}, self.write(self.control, {"version": 1, "revision": 2})], expected=403)
        self.get("pagosProveedores/p1")
        self.assertEqual(self.get(self.control)["fields"]["revision"]["integerValue"], "1")

    def test_income_reservation_bounds_and_atomic_operation(self):
        self.activate()
        income = {"id": "i1", "concepto": "Ingreso ficticio", "fecha": "2026-12-09", "cuentaBancoId": "bac",
                  "cuentaBancoNombre": "Cuenta ficticia", "moneda": "NIO", "ventaBruta": 500, "costo": 100,
                  "observacion": "", "activo": True, "createdAt": "2026-12-09", "updatedAt": "2026-12-09",
                  "revisionIngreso": 1, "ingresoMutationId": "test-mutation", "fondosAplicaciones": [],
                  "fondosUtilizados": 0, "revisionFinanciamiento": 0}
        self.put("ingresosFinancieros/i1", income)
        reserved = {**income, "fondosUtilizados": 100, "revisionFinanciamiento": 1,
                    "fondosAplicaciones": [{"pagoId": "p1", "monto": 100}]}
        self.commit([self.write("ingresosFinancieros/i1", reserved), self.write("gastos/g1", {"id": "g1"}),
                     self.write(self.control, {"version": 1, "revision": 2})])
        exceeded = {**reserved, "fondosUtilizados": 500, "revisionFinanciamiento": 2,
                    "fondosAplicaciones": [{"pagoId": "p1", "monto": 500}]}
        self.commit([self.write("ingresosFinancieros/i1", exceeded), self.write("gastos/g2", {"id": "g2"}),
                     self.write(self.control, {"version": 1, "revision": 3})], expected=403)
        self.get("gastos/g2", expected=404)
        self.assertEqual(self.get("ingresosFinancieros/i1")["fields"]["fondosUtilizados"]["integerValue"], "100")


if __name__ == "__main__":
    unittest.main(verbosity=2)
