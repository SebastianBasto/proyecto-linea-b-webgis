import { API_URL, ESTILO_NORMAL, estadoApp } from './config.js';
import { cargarSesionGuardada, cerrarSesion, inicializarAccesoMapa } from './auth.js';

import {
    map,
    capaLimiteMunicipio,
    capaFarmacias,
    capaUsuario,
    inicializarControlesMapa
} from './layers.js';
import {
    limpiarCapasAnalisis,
    aplicarEstilosMarcadores,
    actualizarBufferYMasCercana,
    enrutarAFarmaciaElegida,
    trazarRutaActiva
} from './analysis.js';
import { descargarReporteCSV, cargarEstadisticasAdmin } from './audit.js';

// Expone la función para el botón dentro del popup de Leaflet
window.enrutarAFarmaciaElegida = enrutarAFarmaciaElegida;

let miniMapControl = null;

function crearTituloVisor() {
    const tituloEl = document.createElement('div');
    tituloEl.className = 'titulo-visor';
    tituloEl.textContent = 'WebGIS Red Farmacéutica - Colombia';
    document.body.appendChild(tituloEl);
}

function crearPanelFiltro() {
    const panelFiltro = L.control({ position: 'topleft' });
    panelFiltro.onAdd = function () {
        const div = L.DomUtil.create('div', 'panel-filtro');
        div.innerHTML = `
            <h3>Red Farmacéutica - Colombia</h3>
            <div id="barra-sesion" class="barra-sesion"></div>

            <label for="sel-depto">1. Departamento:</label>
            <select id="sel-depto">
                <option value="">Cargando departamentos...</option>
            </select>

            <label for="sel-mpio">2. Municipio / Ciudad:</label>
            <select id="sel-mpio" disabled>
                <option value="">Seleccione un departamento</option>
            </select>

            <div id="estado-filtro" class="estado-filtro">
                Selecciona un departamento y municipio para ver sus límites y farmacias.
            </div>

            <div class="grupo-busqueda">
                <label for="buscar-farmacia">Buscar farmacia (GeoJSON):</label>
                <input type="text" id="buscar-farmacia" placeholder="Escribe el nombre..." disabled>
                <div id="resultados-busqueda" class="resultados-busqueda" style="display:none;"></div>
            </div>

            <div class="seccion-ubicacion">
                <label>3. Tu ubicación:</label>
                <button id="btn-gps" class="btn-ubicacion">Usar mi GPS actual</button>
                <button id="btn-clic-mapa" class="btn-ubicacion secundario">Marcar punto en el mapa</button>

                <div class="grupo-buffer">
                    <label for="sel-radio">4. Área de cobertura (Búfer):</label>
                    <div class="fila-inline">
                        <select id="sel-radio">
                            <option value="0.3">300 metros</option>
                            <option value="0.5" selected>500 metros</option>
                            <option value="1">1 kilómetro</option>
                            <option value="2">2 kilómetros</option>
                        </select>
                        <button id="btn-buffer" class="btn-ubicacion">Aplicar</button>
                    </div>
                </div>

                <div id="resultado-cercana" class="resultado-cercana" style="display:none;"></div>
            </div>

            <div id="bloque-admin" class="seccion-registro" style="display: none;">
                <div style="font-weight: 700; font-size: 12px; color: #0f766e; margin-bottom: 6px;">
                    Panel de Administrador
                </div>

                <div id="panel-estadisticas" style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px; font-size: 11px; margin-bottom: 8px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                        <strong>Estadísticas de Uso</strong>
                        <button type="button" id="btn-refrescar-stats" style="font-size: 10px; padding: 2px 6px; cursor: pointer;">Actualizar</button>
                    </div>
                    <div id="contenido-estadisticas">Cargando métricas...</div>
                </div>

                <label for="filtro-usuario-csv">Exportar reporte CSV:</label>
                <select id="filtro-usuario-csv" style="margin-bottom: 6px;">
                    <option value="todos">Todos los usuarios (tabla completa)</option>
                </select>

                <button id="btn-descargar-reporte" class="btn-reporte">Descargar Reporte (CSV)</button>
                <div id="estado-registro" class="estado-registro"></div>
            </div>
        `;
        L.DomEvent.disableClickPropagation(div);
        L.DomEvent.disableScrollPropagation(div);
        return div;
    };
    panelFiltro.addTo(map);
}

function crearMapaAuxiliar() {
    if (!map || typeof L.Control?.MiniMap !== 'function') return;
    if (miniMapControl) return;

    document.querySelectorAll('.leaflet-control-minimap').forEach((el) => el.remove());

    const miniLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap'
    });

    miniMapControl = new L.Control.MiniMap(miniLayer, {
        toggleDisplay: true,
        minimized: false,
        position: 'bottomright'
    }).addTo(map);
}

function actualizarBarraSesion() {
    const barra = document.getElementById('barra-sesion');
    const bloqueAdmin = document.getElementById('bloque-admin');
    if (!barra) return;

    if (estadoApp.usuarioActual) {
        const u = estadoApp.usuarioActual;
        const rolNormalizado = (u.rol === 'administrador' || u.rol === 'admin')
            ? 'administrador'
            : 'usuario';
        u.rol = rolNormalizado;

        barra.innerHTML = `
            <div class="sesion-chip">
                <span><b>${u.nombre}</b> (${u.rol})</span>
                <button type="button" id="btn-cerrar-sesion" class="btn-mini-salir">Salir</button>
            </div>
        `;

        const esAdmin = u.rol === 'administrador';
        if (bloqueAdmin) {
            bloqueAdmin.style.display = esAdmin ? 'block' : 'none';
        }
        if (esAdmin && typeof cargarEstadisticasAdmin === 'function') {
            cargarEstadisticasAdmin();
        }
    } else {
        barra.innerHTML = `
            <div class="botones-auth-separados">
                <a href="./auth.html" target="_blank" class="btn-auth-modo">Iniciar sesión / Registro</a>
            </div>
        `;
        if (bloqueAdmin) {
            bloqueAdmin.style.display = 'none';
        }
    }
}

async function cargarDepartamentos() {
    try {
        const res = await fetch(`${API_URL}/departamentos`);
        const deptos = await res.json();
        const selDepto = document.getElementById('sel-depto');
        selDepto.innerHTML = '<option value="">-- Elige un departamento --</option>';
        deptos.forEach(d => {
            selDepto.innerHTML += `<option value="${d}">${d}</option>`;
        });
    } catch (err) {
        console.error('Error cargando departamentos:', err);
        document.getElementById('sel-depto').innerHTML = '<option value="">Error conectando con Backend</option>';
    }
}

function fijarUbicacionUsuario(lat, lng) {
    estadoApp.ubicacionUsuario = { lat, lng };
    capaUsuario.clearLayers();

    const marcadorUsuario = L.marker([lat, lng], { draggable: true })
        .addTo(capaUsuario)
        .bindPopup('<b>Tu ubicación</b><br>(Arrastra para recalcular)')
        .openPopup();

    marcadorUsuario.on('dragend', (ev) => {
        const nuevaPos = ev.target.getLatLng();
        estadoApp.ubicacionUsuario = { lat: nuevaPos.lat, lng: nuevaPos.lng };
        actualizarBufferYMasCercana(true);
    });

    actualizarBufferYMasCercana(true);
}

function registrarEventos() {
    document.addEventListener('change', async (e) => {
        if (e.target.id === 'sel-depto') {
            const depto = e.target.value;
            const selMpio = document.getElementById('sel-mpio');
            const inputBuscar = document.getElementById('buscar-farmacia');
            limpiarCapasAnalisis();
            capaLimiteMunicipio.clearLayers();
            capaFarmacias.clearLayers();
            estadoApp.farmaciasActuales = [];
            estadoApp.farmaciaMasCercanaId = null;
            estadoApp.destinoRutaId = null;

            if (inputBuscar) {
                inputBuscar.disabled = true;
                inputBuscar.value = '';
            }
            const boxResultados = document.getElementById('resultados-busqueda');
            if (boxResultados) {
                boxResultados.style.display = 'none';
                boxResultados.innerHTML = '';
            }

            if (!depto) {
                selMpio.disabled = true;
                selMpio.innerHTML = '<option value="">Seleccione un departamento</option>';
                return;
            }

            selMpio.disabled = true;
            selMpio.innerHTML = '<option value="">Cargando municipios...</option>';

            const res = await fetch(`${API_URL}/municipios?depto=${encodeURIComponent(depto)}`);
            estadoApp.municipiosCache = await res.json();

            selMpio.disabled = false;
            selMpio.innerHTML = '<option value="">-- Elige un municipio --</option>';
            estadoApp.municipiosCache.forEach((m, index) => {
                selMpio.innerHTML += `<option value="${index}">${m.name}</option>`;
            });
        }

        if (e.target.id === 'sel-mpio') {
            const index = e.target.value;
            const depto = document.getElementById('sel-depto').value;
            if (index === '') return;

            const mpioObj = estadoApp.municipiosCache[index];
            limpiarCapasAnalisis();
            capaLimiteMunicipio.clearLayers();
            capaFarmacias.clearLayers();
            estadoApp.farmaciasActuales = [];
            estadoApp.farmaciaMasCercanaId = null;
            estadoApp.destinoRutaId = null;

            const poligonoLimite = L.geoJSON(mpioObj.limite_geojson, {
                style: {
                    color: '#1E293B',
                    weight: 2.5,
                    fillOpacity: 0,
                    dashArray: '6, 4'
                }
            }).addTo(capaLimiteMunicipio);

            map.fitBounds(poligonoLimite.getBounds());

            const res = await fetch(`${API_URL}/farmacias?depto=${encodeURIComponent(depto)}&mpio=${encodeURIComponent(mpioObj.name)}`);
            const geojsonFarmacias = await res.json();

            const capaGeo = L.geoJSON(geojsonFarmacias, {
                pointToLayer: (feature, latlng) => {
                    const idFarm = estadoApp.farmaciasActuales.length;
                    const nombre = feature.properties.nombre || 'Farmacia sin nombre';
                    const marker = L.circleMarker(latlng, ESTILO_NORMAL);

                    marker.bindPopup(`
                        <b>${nombre}</b><br>
                        <button class="btn-popup-ruta" onclick="enrutarAFarmaciaElegida(${idFarm})">
                            Trazar ruta hasta aquí
                        </button>
                    `);

                    estadoApp.farmaciasActuales.push({
                        id: idFarm,
                        nombre,
                        lat: latlng.lat,
                        lng: latlng.lng,
                        marker
                    });

                    return marker;
                }
            });

            capaFarmacias.addLayer(capaGeo);

            const inputBuscar = document.getElementById('buscar-farmacia');
            if (inputBuscar) {
                inputBuscar.disabled = estadoApp.farmaciasActuales.length === 0;
                inputBuscar.value = '';
            }
            const boxResultados = document.getElementById('resultados-busqueda');
            if (boxResultados) {
                boxResultados.style.display = 'none';
                boxResultados.innerHTML = '';
            }

            document.getElementById('estado-filtro').innerHTML = `
                <b>${mpioObj.name} (${depto})</b><br>
                Farmacias encontradas: <b>${geojsonFarmacias.features.length}</b>
            `;

            if (estadoApp.ubicacionUsuario) {
                actualizarBufferYMasCercana(true);
            }
        }
    });

    document.addEventListener('input', (e) => {
        if (e.target.id !== 'buscar-farmacia') return;

        const texto = e.target.value.trim().toLowerCase();
        const boxResultados = document.getElementById('resultados-busqueda');
        if (!boxResultados) return;

        if (!texto || estadoApp.farmaciasActuales.length === 0) {
            boxResultados.style.display = 'none';
            boxResultados.innerHTML = '';
            return;
        }

        const coincidencias = estadoApp.farmaciasActuales
            .filter(f => f.nombre.toLowerCase().includes(texto))
            .slice(0, 15);

        if (coincidencias.length === 0) {
            boxResultados.style.display = 'block';
            boxResultados.innerHTML = '<div class="item-busqueda">Sin coincidencias</div>';
            return;
        }

        boxResultados.style.display = 'block';
        boxResultados.innerHTML = coincidencias
            .map(f => `<div class="item-busqueda" data-farm-id="${f.id}">${f.nombre}</div>`)
            .join('');
    });

    document.addEventListener('click', (e) => {
        if (e.target.closest('#btn-cerrar-sesion')) {
            cerrarSesion();
            window.location.href = './auth.html';
            return;
        }

        if (e.target.id === 'btn-refrescar-stats') {
            cargarEstadisticasAdmin();
            return;
        }

        const item = e.target.closest('.item-busqueda');
        if (item && item.dataset.farmId) {
            const farm = estadoApp.farmaciasActuales.find(f => f.id === Number(item.dataset.farmId));
            if (farm) {
                map.setView([farm.lat, farm.lng], 17);
                if (typeof capaFarmacias.zoomToShowLayer === 'function') {
                    capaFarmacias.zoomToShowLayer(farm.marker, () => {
                        farm.marker.openPopup();
                    });
                } else {
                    farm.marker.openPopup();
                }
                const boxResultados = document.getElementById('resultados-busqueda');
                if (boxResultados) boxResultados.style.display = 'none';
            }
            return;
        }

        if (e.target.id === 'btn-descargar-reporte') {
            descargarReporteCSV();
            return;
        }

        if (e.target.id === 'btn-gps') {
            if (!navigator.geolocation) {
                alert('Tu navegador no soporta geolocalización.');
                return;
            }
            e.target.textContent = 'Obteniendo GPS...';
            navigator.geolocation.getCurrentPosition(
                (pos) => {
                    e.target.textContent = 'Usar mi GPS actual';
                    fijarUbicacionUsuario(pos.coords.latitude, pos.coords.longitude);
                },
                () => {
                    e.target.textContent = 'Usar mi GPS actual';
                    alert('No se pudo obtener el GPS. Usa "Marcar punto en el mapa".');
                },
                { enableHighAccuracy: true }
            );
        }

        if (e.target.id === 'btn-clic-mapa') {
            estadoApp.modoClicMapa = !estadoApp.modoClicMapa;
            const btn = e.target;
            if (estadoApp.modoClicMapa) {
                btn.classList.add('activo');
                btn.textContent = 'Haz clic en el mapa (Cancelar)';
                map.getContainer().style.cursor = 'crosshair';
            } else {
                btn.classList.remove('activo');
                btn.textContent = 'Marcar punto en el mapa';
                map.getContainer().style.cursor = '';
            }
        }

        if (e.target.id === 'btn-buffer') {
            if (!estadoApp.ubicacionUsuario) {
                alert('Primero fija tu ubicación (con GPS o marcando un punto en el mapa).');
                return;
            }
            actualizarBufferYMasCercana(false);
        }

        if (e.target.id === 'btn-volver-cercana') {
            if (estadoApp.farmaciaMasCercanaId !== null) {
                estadoApp.destinoRutaId = estadoApp.farmaciaMasCercanaId;
                aplicarEstilosMarcadores(estadoApp.ultimoIdsEnBuffer);
                trazarRutaActiva();
            }
        }
    });

    window.addEventListener('storage', (e) => {
        if (e.key === 'webgis_usuario_sesion') {
            cargarSesionGuardada();
            actualizarBarraSesion();
        }
    });

    map.on('click', (e) => {
        if (!estadoApp.modoClicMapa) return;
        estadoApp.modoClicMapa = false;
        const btn = document.getElementById('btn-clic-mapa');
        btn.classList.remove('activo');
        btn.textContent = 'Marcar punto en el mapa';
        map.getContainer().style.cursor = '';

        fijarUbicacionUsuario(e.latlng.lat, e.latlng.lng);
    });
}

cargarSesionGuardada();
crearTituloVisor();
crearPanelFiltro();
actualizarBarraSesion();
inicializarControlesMapa();
crearMapaAuxiliar();
registrarEventos();
cargarDepartamentos();
inicializarAccesoMapa(actualizarBarraSesion);