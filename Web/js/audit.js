import { API_URL, estadoApp } from './config.js';

export function registrarConsulta(datos = {}) {
    const u = estadoApp.usuarioActual || {};
    const selDepto = document.getElementById('sel-depto');
    const selMpio = document.getElementById('sel-mpio');
    const mpioObj =
        selMpio && selMpio.value !== '' && Array.isArray(estadoApp.municipiosCache)
            ? estadoApp.municipiosCache[Number(selMpio.value)]
            : null;

    const payload = {
        usuario_id: u.id || null,
        usuario_nombre: u.nombre || 'Anónimo',
        departamento: selDepto ? selDepto.value : '',
        municipio: mpioObj ? mpioObj.name : '',
        ...datos
    };

    fetch(`${API_URL}/consultas`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    })
        .then(() => {
            if (u.rol === 'administrador') {
                cargarEstadisticasAdmin();
            }
        })
        .catch((err) => {
            console.warn('No se pudo registrar la consulta:', err);
        });
}

export async function cargarEstadisticasAdmin() {
    const u = estadoApp.usuarioActual;
    const contenedor = document.getElementById('contenido-estadisticas');
    const selectFiltro = document.getElementById('filtro-usuario-csv');
    if (!u || u.rol !== 'administrador' || !contenedor) return;

    try {
        const params = new URLSearchParams({
            usuario_id: u.id ?? '',
            rol: u.rol
        });

        const resp = await fetch(`${API_URL}/estadisticas?${params.toString()}`, {
            headers: {
                'X-User-Id': String(u.id ?? ''),
                'X-User-Rol': String(u.rol)
            }
        });
        const data = await resp.json();

        if (!resp.ok || !data.ok) {
            contenedor.innerHTML = `<span style="color:#b91c1c;">${data.error || 'Error cargando estadísticas'}</span>`;
            return;
        }

        const r = data.resumen || {};
        const topMpios = (data.top_municipios || [])
            .map(m => `<li>${m.municipio} (${m.departamento}): <b>${m.total}</b></li>`)
            .join('') || '<li>Sin registros</li>';

        const topUsuarios = (data.por_usuario || [])
            .map(us => `<li>${us.usuario_nombre}: <b>${us.total}</b></li>`)
            .join('') || '<li>Sin registros</li>';

        const distProm = r.distancia_promedio_km !== null && r.distancia_promedio_km !== undefined
            ? `${r.distancia_promedio_km} km (mín ${r.distancia_min_km} / máx ${r.distancia_max_km})`
            : 'Sin rutas medidas aún';

        contenedor.innerHTML = `
            <div>• <b>Total consultas:</b> ${r.total_consultas} (${r.total_usuarios} usuarios)</div>
            <div>• <b>Distancia prom. farmacia:</b> ${distProm}</div>
            <div>• <b>Radio búfer promedio:</b> ${r.radio_promedio_km ?? '-'} km</div>
            <div style="margin-top:4px;"><b>Municipios más consultados:</b></div>
            <ul style="margin:2px 0 4px 14px; padding:0;">${topMpios}</ul>
            <div><b>Consultas por usuario:</b></div>
            <ul style="margin:2px 0 0 14px; padding:0;">${topUsuarios}</ul>
        `;

        if (selectFiltro) {
            const valorPrevio = selectFiltro.value || 'todos';
            selectFiltro.innerHTML = `<option value="todos">Todos los usuarios (tabla completa)</option>`;
            (data.por_usuario || []).forEach(us => {
                const opt = document.createElement('option');
                opt.value = us.usuario_nombre;
                opt.textContent = `Usuario: ${us.usuario_nombre} (${us.total})`;
                selectFiltro.appendChild(opt);
            });
            selectFiltro.value = valorPrevio;
        }
    } catch (_) {
        contenedor.innerHTML = `<span style="color:#b91c1c;">Error conectando con backend</span>`;
    }
}

export async function descargarReporteCSV() {
    const u = estadoApp.usuarioActual;
    const estadoEl = document.getElementById('estado-registro');

    if (!u || u.rol !== 'administrador') {
        if (estadoEl) {
            estadoEl.textContent = 'Acceso restringido: solo administradores pueden descargar reportes.';
        }
        alert('Solo el rol Administrador puede descargar reportes CSV.');
        return;
    }

    const filtroUsuario = document.getElementById('filtro-usuario-csv')?.value || 'todos';
    const params = new URLSearchParams({
        usuario_id: u.id ?? '',
        rol: u.rol,
        usuario_nombre: filtroUsuario
    });

    if (estadoEl) {
        estadoEl.textContent = filtroUsuario === 'todos'
            ? 'Generando CSV completo...'
            : `Generando CSV de ${filtroUsuario}...`;
    }

    try {
        const resp = await fetch(`${API_URL}/reportes/csv?${params.toString()}`, {
            headers: {
                'X-User-Id': String(u.id ?? ''),
                'X-User-Rol': String(u.rol)
            }
        });

        if (!resp.ok) {
            let errMsg = 'No se pudo generar el reporte CSV.';
            try {
                const errBody = await resp.json();
                if (errBody?.error) errMsg = errBody.error;
            } catch (_) {}
            if (estadoEl) estadoEl.textContent = errMsg;
            return;
        }

        const blob = await resp.blob();
        const disposition = resp.headers.get('Content-Disposition') || '';
        const match = disposition.match(/filename="?([^"]+)"?/i);
        const filename = match ? match[1] : 'reporte_consultas_webgis.csv';

        const urlBlob = URL.createObjectURL(blob);
        const enlace = document.createElement('a');
        enlace.href = urlBlob;
        enlace.download = filename;
        document.body.appendChild(enlace);
        enlace.click();
        enlace.remove();
        URL.revokeObjectURL(urlBlob);

        if (estadoEl) estadoEl.textContent = `Descargado: ${filename}`;
    } catch (_) {
        if (estadoEl) estadoEl.textContent = 'Error de red al descargar el CSV.';
    }
}