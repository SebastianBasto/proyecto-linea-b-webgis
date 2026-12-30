import {
    ESTILO_NORMAL,
    ESTILO_EN_BUFFER,
    ESTILO_CERCANA,
    ESTILO_DESTINO_ELEGIDO,
    estadoApp
} from './config.js';
import { map, capaBuffer, capaRuta } from './layers.js';
import { registrarConsulta } from './audit.js';

export function limpiarCapasAnalisis() {
    capaBuffer.clearLayers();
    capaRuta.clearLayers();
    estadoApp.ultimoIdsEnBuffer = new Set();
    const boxResultado = document.getElementById('resultado-cercana');
    if (boxResultado) boxResultado.style.display = 'none';
}

export function aplicarEstilosMarcadores(idsEnBuffer = estadoApp.ultimoIdsEnBuffer) {
    estadoApp.farmaciasActuales.forEach(f => {
        if (f.id === estadoApp.destinoRutaId && f.id === estadoApp.farmaciaMasCercanaId) {
            f.marker.setStyle(ESTILO_CERCANA);
            f.marker.bringToFront();
        } else if (f.id === estadoApp.destinoRutaId) {
            f.marker.setStyle(ESTILO_DESTINO_ELEGIDO);
            f.marker.bringToFront();
        } else if (f.id === estadoApp.farmaciaMasCercanaId) {
            f.marker.setStyle(ESTILO_CERCANA);
            f.marker.bringToFront();
        } else if (idsEnBuffer.has(f.id)) {
            f.marker.setStyle(ESTILO_EN_BUFFER);
        } else {
            f.marker.setStyle(ESTILO_NORMAL);
        }
    });
}

export async function actualizarBufferYMasCercana(forzarDestinoCercana) {
    const boxResultado = document.getElementById('resultado-cercana');
    boxResultado.style.display = 'block';
    capaBuffer.clearLayers();

    if (estadoApp.farmaciasActuales.length === 0) {
        capaRuta.clearLayers();
        estadoApp.ultimoIdsEnBuffer = new Set();
        boxResultado.innerHTML = 'Selecciona primero un municipio con farmacias registradas.';
        return;
    }

    const puntoOrigen = turf.point([estadoApp.ubicacionUsuario.lng, estadoApp.ubicacionUsuario.lat]);
    const radioKm = parseFloat(document.getElementById('sel-radio').value);
    const poligonoBuffer = turf.buffer(puntoOrigen, radioKm, { units: 'kilometers' });

    L.geoJSON(poligonoBuffer, {
        style: {
            color: '#7C3AED',
            weight: 2,
            fillColor: '#8B5CF6',
            fillOpacity: 0.12
        }
    }).addTo(capaBuffer);

    let conteo = 0;
    let masCercana = null;
    let menorDistKm = Infinity;
    const idsEnBuffer = new Set();

    estadoApp.farmaciasActuales.forEach(f => {
        const ptFarm = turf.point([f.lng, f.lat]);
        if (turf.booleanPointInPolygon(ptFarm, poligonoBuffer)) {
            conteo++;
            idsEnBuffer.add(f.id);
        }

        const dist = turf.distance(puntoOrigen, ptFarm, { units: 'kilometers' });
        if (dist < menorDistKm) {
            menorDistKm = dist;
            masCercana = f;
        }
    });

    estadoApp.ultimoIdsEnBuffer = idsEnBuffer;
    estadoApp.ultimoConteoBuffer = conteo;
    estadoApp.ultimoRadioTexto = radioKm < 1 ? `${radioKm * 1000} m` : `${radioKm} km`;
    estadoApp.farmaciaMasCercanaId = masCercana ? masCercana.id : null;

    if (forzarDestinoCercana || estadoApp.destinoRutaId === null) {
        estadoApp.destinoRutaId = estadoApp.farmaciaMasCercanaId;
    }

    aplicarEstilosMarcadores(idsEnBuffer);
    const distanciaRutaKm = await trazarRutaActiva();

    await registrarConsulta({
        tipo_consulta: 'buffer_y_cercana',
        radio_metros: radioKm * 1000,
        farmacias_en_buffer: conteo,
        destino_nombre: masCercana ? masCercana.nombre : null,
        distancia_km: distanciaRutaKm,
        lat: estadoApp.ubicacionUsuario.lat,
        lng: estadoApp.ubicacionUsuario.lng
    });
}

export async function enrutarAFarmaciaElegida(idFarmacia) {
    if (!estadoApp.ubicacionUsuario) {
        alert('Primero indica tu ubicación usando el botón "Usar mi GPS actual" o "Marcar punto en el mapa".');
        return;
    }
    const farmaciaDestino = estadoApp.farmaciasActuales.find(f => f.id === idFarmacia);
    if (!farmaciaDestino) return;

    estadoApp.destinoRutaId = farmaciaDestino.id;
    map.closePopup();

    const puntoOrigen = turf.point([estadoApp.ubicacionUsuario.lng, estadoApp.ubicacionUsuario.lat]);
    const radioKm = parseFloat(document.getElementById('sel-radio').value);
    const poligonoBuffer = turf.buffer(puntoOrigen, radioKm, { units: 'kilometers' });
    const idsEnBuffer = new Set(
        estadoApp.farmaciasActuales
            .filter(f => turf.booleanPointInPolygon(turf.point([f.lng, f.lat]), poligonoBuffer))
            .map(f => f.id)
    );
    estadoApp.ultimoIdsEnBuffer = idsEnBuffer;

    aplicarEstilosMarcadores(idsEnBuffer);
    const distanciaRutaKm = await trazarRutaActiva();

    await registrarConsulta({
        tipo_consulta: 'ruta_destino',
        radio_metros: radioKm * 1000,
        farmacias_en_buffer: idsEnBuffer.size,
        destino_nombre: farmaciaDestino.nombre,
        distancia_km: distanciaRutaKm,
        lat: estadoApp.ubicacionUsuario.lat,
        lng: estadoApp.ubicacionUsuario.lng
    });
}

export async function trazarRutaActiva() {
    const boxResultado = document.getElementById('resultado-cercana');
    boxResultado.style.display = 'block';
    capaRuta.clearLayers();

    const destino = estadoApp.farmaciasActuales.find(f => f.id === estadoApp.destinoRutaId);
    if (!destino || !estadoApp.ubicacionUsuario) return null;

    const esLaMasCercana = destino.id === estadoApp.farmaciaMasCercanaId;
    const etiquetaDestino = esLaMasCercana ? 'Farmacia más cercana:' : 'Punto de interés seleccionado:';
    const resumenBuffer = `Farmacias en un radio de <b>${estadoApp.ultimoRadioTexto}</b>: <b>${estadoApp.ultimoConteoBuffer}</b>`;

    const botonVolver = (!esLaMasCercana && estadoApp.farmaciaMasCercanaId !== null)
        ? `<button id="btn-volver-cercana" class="btn-volver-cercana">Volver a la más cercana</button>`
        : '';

    boxResultado.innerHTML = `${resumenBuffer}<hr style="margin:6px 0;border:0;border-top:1px solid #A7F3D0;">Calculando ruta hacia <b>${destino.nombre}</b>...`;

    try {
        const urlOSRM = `https://router.project-osrm.org/route/v1/driving/${estadoApp.ubicacionUsuario.lng},${estadoApp.ubicacionUsuario.lat};${destino.lng},${destino.lat}?overview=full&geometries=geojson`;
        const res = await fetch(urlOSRM);
        const data = await res.json();

        if (data.code === 'Ok' && data.routes.length > 0) {
            const ruta = data.routes[0];
            const distMetros = Math.round(ruta.distance);
            const distKm = Number((ruta.distance / 1000).toFixed(3));
            const tiempoMin = Math.max(1, Math.round(ruta.duration / 60));
            const distTexto = distMetros < 1000 ? `${distMetros} metros` : `${(distMetros / 1000).toFixed(2)} km`;

            const lineaRuta = L.geoJSON(ruta.geometry, {
                style: {
                    color: esLaMasCercana ? '#D97706' : '#2563EB',
                    weight: 5,
                    opacity: 0.88
                }
            }).addTo(capaRuta);

            map.fitBounds(lineaRuta.getBounds(), { padding: [50, 50] });

            boxResultado.innerHTML = `
                ${resumenBuffer}
                <hr style="margin:6px 0;border:0;border-top:1px solid #A7F3D0;">
                <b>${etiquetaDestino}</b><br>
                ${destino.nombre}<br>
                Distancia vial: <b>${distTexto}</b> (~${tiempoMin} min)
                ${botonVolver}
            `;
            return distKm;
        }
        throw new Error('Sin ruta vial');
    } catch (_) {
        const distKmRaw = turf.distance(
            turf.point([estadoApp.ubicacionUsuario.lng, estadoApp.ubicacionUsuario.lat]),
            turf.point([destino.lng, destino.lat]),
            { units: 'kilometers' }
        );
        const distKm = Number(distKmRaw.toFixed(3));
        const distLineal = distKmRaw < 1 ? `${Math.round(distKmRaw * 1000)} metros` : `${distKmRaw.toFixed(2)} km`;

        L.polyline([[estadoApp.ubicacionUsuario.lat, estadoApp.ubicacionUsuario.lng], [destino.lat, destino.lng]], {
            color: esLaMasCercana ? '#D97706' : '#2563EB',
            weight: 4,
            dashArray: '6, 6'
        }).addTo(capaRuta);

        boxResultado.innerHTML = `
            ${resumenBuffer}
            <hr style="margin:6px 0;border:0;border-top:1px solid #A7F3D0;">
            <b>${etiquetaDestino}</b><br>
            ${destino.nombre}<br>
            Distancia lineal: <b>${distLineal}</b>
            ${botonVolver}
        `;
        return distKm;
    }
}