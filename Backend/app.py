from flask import Flask, request, jsonify, Response
from flask_cors import CORS
import psycopg2
from psycopg2.extras import RealDictCursor
from werkzeug.security import generate_password_hash, check_password_hash
import csv
import io
import json
import os

app = Flask(__name__)
CORS(app)

DB_CONFIG = {
    "host": os.environ.get("DB_HOST", "localhost"),
    "port": int(os.environ.get("DB_PORT", "5433")),
    "dbname": os.environ.get("DB_NAME", "webgis_farmacias"),
    "user": os.environ.get("DB_USER", "postgres"),
    "password": os.environ.get("DB_PASSWORD", "1234"),
}


def get_db():
    return psycopg2.connect(**DB_CONFIG, cursor_factory=RealDictCursor)


def normalizar_rol(rol_raw):
    r = (rol_raw or '').strip().lower()
    if r in ('administrador', 'admin'):
        return 'administrador'
    return 'usuario'


def verificar_admin(cur):
    rol_req = normalizar_rol(
        request.headers.get('X-User-Rol') or request.args.get('rol')
    )
    usuario_id = request.headers.get('X-User-Id') or request.args.get('usuario_id')

    if usuario_id and str(usuario_id).isdigit():
        cur.execute(
            "SELECT rol FROM seguridad.usuarios WHERE id = %s;",
            (int(usuario_id),)
        )
        fila = cur.fetchone()
        if not fila or normalizar_rol(fila['rol']) != 'administrador':
            return False
        return True

    return rol_req == 'administrador'


# 1. Listar departamentos desde base.departamentos
@app.route('/api/departamentos', methods=['GET'])
def get_departamentos():
    conn = get_db()
    cur = conn.cursor()
    try:
        cur.execute("""
            SELECT DISTINCT d.name
            FROM base.departamentos d
            WHERE d.name IS NOT NULL
              AND EXISTS (
                  SELECT 1
                  FROM tematica.farmacias f
                  WHERE f.geom IS NOT NULL
                    AND f.geom && d.geom
                    AND ST_Intersects(f.geom, d.geom)
              )
            ORDER BY d.name;
        """)
        rows = [r['name'] for r in cur.fetchall()]
        return jsonify(rows)
    finally:
        cur.close()
        conn.close()


# 2. Listar municipios del departamento seleccionado + su límite GeoJSON
@app.route('/api/municipios', methods=['GET'])
def get_municipios():
    depto = request.args.get('depto')
    conn = get_db()
    cur = conn.cursor()
    try:
        cur.execute("""
            SELECT
                m.name,
                ST_AsGeoJSON(m.geom)::jsonb AS limite_geojson
            FROM base.municipios m
            JOIN base.departamentos d
              ON d.geom && m.geom
             AND ST_Contains(d.geom, ST_PointOnSurface(m.geom))
            WHERE d.name = %s
              AND EXISTS (
                  SELECT 1
                  FROM tematica.farmacias f
                  WHERE f.geom IS NOT NULL
                    AND f.geom && m.geom
                    AND ST_Intersects(f.geom, m.geom)
              )
            ORDER BY m.name;
        """, (depto,))
        rows = cur.fetchall()
        return jsonify(rows)
    finally:
        cur.close()
        conn.close()


# 3. Obtener farmacias únicamente dentro del municipio elegido
@app.route('/api/farmacias', methods=['GET'])
def get_farmacias_municipio():
    depto = request.args.get('depto')
    mpio = request.args.get('mpio')
    conn = get_db()
    cur = conn.cursor()
    try:
        cur.execute("""
            SELECT jsonb_build_object(
                'type', 'FeatureCollection',
                'features', COALESCE(jsonb_agg(
                    jsonb_build_object(
                        'type', 'Feature',
                        'id', f.ogc_fid,
                        'geometry', ST_AsGeoJSON(f.geom)::jsonb,
                        'properties', jsonb_build_object(
                            'nombre', COALESCE(f.name, 'Farmacia sin nombre')
                        )
                    )
                ), '[]'::jsonb)
            ) AS geojson
            FROM tematica.farmacias f
            JOIN base.municipios m ON ST_Intersects(f.geom, m.geom)
            JOIN base.departamentos d ON ST_Contains(d.geom, ST_PointOnSurface(m.geom))
            WHERE d.name = %s AND m.name = %s;
        """, (depto, mpio))
        row = cur.fetchone()
        res = row['geojson'] if row else {"type": "FeatureCollection", "features": []}
        return jsonify(res)
    finally:
        cur.close()
        conn.close()


# 4. Registro y autenticación de usuarios (roles: usuario / administrador)
@app.route('/api/auth/registro', methods=['POST'])
def auth_registro():
    data = request.get_json(silent=True) or {}
    nombre = (data.get('nombre') or '').strip()
    email = (data.get('email') or '').strip().lower()
    password = data.get('password') or ''
    rol = 'usuario'

    if not nombre or not email or len(password) < 4:
        return jsonify({
            "ok": False,
            "error": "Nombre, correo y contraseña (mínimo 4 caracteres) son obligatorios."
        }), 400

    conn = get_db()
    cur = conn.cursor()
    try:
        cur.execute("SELECT id FROM seguridad.usuarios WHERE email = %s;", (email,))
        if cur.fetchone():
            return jsonify({"ok": False, "error": "Ese correo ya está registrado."}), 409

        pw_hash = generate_password_hash(password)
        cur.execute("""
            INSERT INTO seguridad.usuarios (nombre, email, password_hash, rol)
            VALUES (%s, %s, %s, %s)
            RETURNING id, nombre, email, rol, creado_en;
        """, (nombre, email, pw_hash, rol))
        usuario = cur.fetchone()
        conn.commit()
        return jsonify({
            "ok": True,
            "usuario": {
                "id": usuario["id"],
                "nombre": usuario["nombre"],
                "email": usuario["email"],
                "rol": normalizar_rol(usuario["rol"])
            }
        }), 201
    except Exception as e:
        conn.rollback()
        return jsonify({"ok": False, "error": str(e)}), 500
    finally:
        cur.close()
        conn.close()


@app.route('/api/auth/login', methods=['POST'])
def auth_login():
    data = request.get_json(silent=True) or {}
    email = (data.get('email') or '').strip().lower()
    password = data.get('password') or ''

    if not email or not password:
        return jsonify({"ok": False, "error": "Ingresa correo y contraseña."}), 400

    conn = get_db()
    cur = conn.cursor()
    try:
        cur.execute("""
            SELECT id, nombre, email, password_hash, rol
            FROM seguridad.usuarios
            WHERE email = %s;
        """, (email,))
        usuario = cur.fetchone()

        if not usuario or not check_password_hash(usuario["password_hash"], password):
            return jsonify({"ok": False, "error": "Credenciales inválidas."}), 401

        return jsonify({
            "ok": True,
            "usuario": {
                "id": usuario["id"],
                "nombre": usuario["nombre"],
                "email": usuario["email"],
                "rol": normalizar_rol(usuario["rol"])
            }
        }), 200
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 500
    finally:
        cur.close()
        conn.close()


# 5. Registro de consultas y eventos espaciales en seguridad.registro_consultas
@app.route('/api/consultas', methods=['POST'])
def crear_consulta():
    data = request.get_json(silent=True) or {}
    tipo_evento = (
        data.get('tipo_consulta')
        or data.get('tipo_evento')
        or 'consulta_mapa'
    ).strip()

    usuario_id = data.get('usuario_id')
    usuario_nombre = (data.get('usuario_nombre') or 'Anónimo').strip()
    departamento = (data.get('departamento') or '').strip() or None
    municipio = (data.get('municipio') or '').strip() or None

    radio_metros = data.get('radio_metros')
    radio_km = data.get('radio_km')
    if radio_km is None and radio_metros is not None:
        radio_km = float(radio_metros) / 1000.0

    farmacia_destino = (
        data.get('destino_nombre')
        or data.get('farmacia_destino')
        or ''
    ).strip() or None

    distancia_km = data.get('distancia_km')
    lat = data.get('lat')
    lng = data.get('lng')

    campos_conocidos = {
        'usuario_id', 'usuario_nombre', 'tipo_evento', 'tipo_consulta',
        'departamento', 'municipio', 'radio_km', 'radio_metros',
        'farmacia_destino', 'destino_nombre', 'distancia_km', 'lat', 'lng', 'detalle'
    }
    extra = {k: v for k, v in data.items() if k not in campos_conocidos}
    detalle_final = data.get('detalle') if isinstance(data.get('detalle'), dict) else {}
    if extra:
        detalle_final = {**detalle_final, **extra}

    geom_sql = "NULL"
    params = [
        usuario_id,
        usuario_nombre,
        tipo_evento,
        departamento,
        municipio,
        radio_km,
        farmacia_destino,
        distancia_km,
        json.dumps(detalle_final) if detalle_final else None,
    ]

    if lat is not None and lng is not None:
        geom_sql = "ST_SetSRID(ST_MakePoint(%s, %s), 4326)"
        params.extend([float(lng), float(lat)])

    conn = get_db()
    cur = conn.cursor()
    try:
        cur.execute(f"""
            INSERT INTO seguridad.registro_consultas (
                usuario_id,
                usuario_nombre,
                tipo_evento,
                departamento,
                municipio,
                radio_km,
                farmacia_destino,
                distancia_km,
                detalle,
                geom
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, {geom_sql})
            RETURNING id, creado_en;
        """, params)
        row = cur.fetchone()
        conn.commit()
        return jsonify({
            "ok": True,
            "id": row["id"],
            "creado_en": row["creado_en"].isoformat() if row["creado_en"] else None
        }), 201
    except Exception as e:
        conn.rollback()
        return jsonify({"ok": False, "error": str(e)}), 500
    finally:
        cur.close()
        conn.close()


@app.route('/api/eventos', methods=['GET'])
def listar_eventos():
    limite = request.args.get('limite', default=30, type=int)
    limite = max(1, min(limite, 200))

    conn = get_db()
    cur = conn.cursor()
    try:
        cur.execute("""
            SELECT
                id,
                usuario_id,
                usuario_nombre,
                tipo_evento,
                departamento,
                municipio,
                radio_km,
                farmacia_destino,
                distancia_km,
                detalle,
                ST_Y(geom) AS lat,
                ST_X(geom) AS lng,
                creado_en
            FROM seguridad.registro_consultas
            ORDER BY creado_en DESC, id DESC
            LIMIT %s;
        """, (limite,))
        rows = cur.fetchall()
        for r in rows:
            if r.get("creado_en"):
                r["creado_en"] = r["creado_en"].isoformat()
        return jsonify({"ok": True, "eventos": rows}), 200
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 500
    finally:
        cur.close()
        conn.close()


# 6. Estadísticas de uso (solo administrador)
@app.route('/api/estadisticas', methods=['GET'])
def obtener_estadisticas():
    conn = get_db()
    cur = conn.cursor()
    try:
        if not verificar_admin(cur):
            return jsonify({"ok": False, "error": "Acceso restringido a administradores."}), 403

        cur.execute("""
            SELECT
                COUNT(*) AS total_consultas,
                COUNT(DISTINCT COALESCE(NULLIF(TRIM(usuario_nombre), ''), 'Anónimo')) AS total_usuarios,
                ROUND(AVG(distancia_km)::numeric, 2) AS distancia_promedio_km,
                ROUND(MIN(distancia_km)::numeric, 2) AS distancia_min_km,
                ROUND(MAX(distancia_km)::numeric, 2) AS distancia_max_km,
                ROUND(AVG(radio_km)::numeric, 2) AS radio_promedio_km
            FROM seguridad.registro_consultas;
        """)
        resumen = cur.fetchone()

        cur.execute("""
            SELECT
                COALESCE(NULLIF(TRIM(municipio), ''), 'Sin municipio') AS municipio,
                COALESCE(NULLIF(TRIM(departamento), ''), 'Sin departamento') AS departamento,
                COUNT(*) AS total
            FROM seguridad.registro_consultas
            GROUP BY 1, 2
            ORDER BY total DESC, municipio ASC
            LIMIT 5;
        """)
        top_municipios = cur.fetchall()

        cur.execute("""
            SELECT
                COALESCE(NULLIF(TRIM(departamento), ''), 'Sin departamento') AS departamento,
                COUNT(*) AS total
            FROM seguridad.registro_consultas
            GROUP BY 1
            ORDER BY total DESC, departamento ASC
            LIMIT 5;
        """)
        top_departamentos = cur.fetchall()

        cur.execute("""
            SELECT
                COALESCE(NULLIF(TRIM(usuario_nombre), ''), 'Anónimo') AS usuario_nombre,
                COUNT(*) AS total
            FROM seguridad.registro_consultas
            GROUP BY 1
            ORDER BY total DESC, usuario_nombre ASC;
        """)
        por_usuario = cur.fetchall()

        cur.execute("""
            SELECT
                COALESCE(NULLIF(TRIM(farmacia_destino), ''), 'Sin destino') AS farmacia_destino,
                COUNT(*) AS total
            FROM seguridad.registro_consultas
            WHERE farmacia_destino IS NOT NULL AND TRIM(farmacia_destino) <> ''
            GROUP BY 1
            ORDER BY total DESC, farmacia_destino ASC
            LIMIT 5;
        """)
        top_farmacias = cur.fetchall()

        return jsonify({
            "ok": True,
            "resumen": {
                "total_consultas": int(resumen["total_consultas"] or 0),
                "total_usuarios": int(resumen["total_usuarios"] or 0),
                "distancia_promedio_km": float(resumen["distancia_promedio_km"]) if resumen["distancia_promedio_km"] is not None else None,
                "distancia_min_km": float(resumen["distancia_min_km"]) if resumen["distancia_min_km"] is not None else None,
                "distancia_max_km": float(resumen["distancia_max_km"]) if resumen["distancia_max_km"] is not None else None,
                "radio_promedio_km": float(resumen["radio_promedio_km"]) if resumen["radio_promedio_km"] is not None else None
            },
            "top_municipios": top_municipios,
            "top_departamentos": top_departamentos,
            "por_usuario": por_usuario,
            "top_farmacias": top_farmacias
        }), 200
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 500
    finally:
        cur.close()
        conn.close()


# 7. Exportar reporte CSV completo o filtrado por usuario (solo administrador)
@app.route('/api/reportes/csv', methods=['GET'])
def exportar_reporte_csv():
    usuario_filtro = (request.args.get('usuario_nombre') or '').strip()
    conn = get_db()
    cur = conn.cursor()
    try:
        if not verificar_admin(cur):
            return jsonify({"ok": False, "error": "Acceso restringido a administradores."}), 403

        if usuario_filtro and usuario_filtro.lower() != 'todos':
            cur.execute("""
                SELECT
                    id,
                    usuario_id,
                    usuario_nombre,
                    tipo_evento,
                    departamento,
                    municipio,
                    radio_km,
                    farmacia_destino,
                    distancia_km,
                    detalle,
                    ST_Y(geom) AS lat,
                    ST_X(geom) AS lng,
                    creado_en
                FROM seguridad.registro_consultas
                WHERE LOWER(TRIM(usuario_nombre)) = LOWER(%s)
                ORDER BY creado_en DESC, id DESC;
            """, (usuario_filtro,))
            sufijo = usuario_filtro.replace(" ", "_").lower()
            nombre_archivo = f"reporte_webgis_{sufijo}.csv"
        else:
            cur.execute("""
                SELECT
                    id,
                    usuario_id,
                    usuario_nombre,
                    tipo_evento,
                    departamento,
                    municipio,
                    radio_km,
                    farmacia_destino,
                    distancia_km,
                    detalle,
                    ST_Y(geom) AS lat,
                    ST_X(geom) AS lng,
                    creado_en
                FROM seguridad.registro_consultas
                ORDER BY usuario_nombre ASC, creado_en DESC, id DESC;
            """)
            nombre_archivo = "reporte_consultas_webgis_completo.csv"

        filas = cur.fetchall()

        salida = io.StringIO()
        writer = csv.writer(salida)
        writer.writerow([
            "id",
            "usuario_id",
            "usuario_nombre",
            "tipo_evento",
            "departamento",
            "municipio",
            "radio_km",
            "farmacia_destino",
            "distancia_km",
            "detalle",
            "lat",
            "lng",
            "creado_en"
        ])

        for r in filas:
            detalle_texto = json.dumps(r["detalle"], ensure_ascii=False) if r.get("detalle") is not None else ""
            creado_texto = r["creado_en"].isoformat() if r.get("creado_en") else ""
            writer.writerow([
                r.get("id"),
                r.get("usuario_id"),
                r.get("usuario_nombre"),
                r.get("tipo_evento"),
                r.get("departamento"),
                r.get("municipio"),
                r.get("radio_km"),
                r.get("farmacia_destino"),
                r.get("distancia_km"),
                detalle_texto,
                r.get("lat"),
                r.get("lng"),
                creado_texto
            ])

        csv_bytes = salida.getvalue().encode("utf-8-sig")
        return Response(
            csv_bytes,
            mimetype="text/csv; charset=utf-8",
            headers={
                "Content-Disposition": f"attachment; filename={nombre_archivo}"
            }
        )
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 500
    finally:
        cur.close()
        conn.close()


if __name__ == "__main__":
    debug_mode = os.environ.get("FLASK_DEBUG", "false").lower() == "true"
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "5000")), debug=debug_mode)