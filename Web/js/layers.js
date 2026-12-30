import { GEOSERVER_WMS_URL, GEOSERVER_WFS_URL } from './config.js';

const capaOsmBase = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors'
});

const capaSateliteBase = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19,
    attribution: 'Tiles &copy; Esri'
});

const capaBaseColombiaWMS = L.tileLayer.wms(GEOSERVER_WMS_URL, {
    layers: 'webgis:Mapa_base_colombia',
    format: 'image/png',
    transparent: false,
    version: '1.1.0',
    attribution: 'GeoServer - Mapa Base Colombia'
});

export const map = L.map('map', {
    center: [4.57, -74.29],
    zoom: 6,
    layers: [capaOsmBase]
});

setTimeout(() => {
    map.invalidateSize();
}, 100);

// Capas dinámicas
export const capaLimiteMunicipio = L.layerGroup().addTo(map);
export const capaBuffer = L.layerGroup().addTo(map);
export const capaRuta = L.layerGroup().addTo(map);
export const capaFarmacias = (typeof L.markerClusterGroup === 'function'
    ? L.markerClusterGroup()
    : L.layerGroup()
).addTo(map);
export const capaUsuario = L.layerGroup().addTo(map);

// Capas WMS / WFS de GeoServer
export const capaRedVialWMS = L.tileLayer.wms(GEOSERVER_WMS_URL, {
    layers: 'webgis:red_vial',
    format: 'image/png',
    transparent: true,
    version: '1.1.0',
    zIndex: 450,
    attribution: 'GeoServer - Red Vial (WMS)'
});

export const capaMunicipiosWMS = L.tileLayer.wms(GEOSERVER_WMS_URL, {
    layers: 'webgis:municipios',
    format: 'image/png',
    transparent: true,
    version: '1.1.0',
    zIndex: 430,
    attribution: 'GeoServer - Municipios (WMS)'
});

export const capaHospitalesWMS = L.tileLayer.wms(GEOSERVER_WMS_URL, {
    layers: 'webgis:hospitales',
    format: 'image/png',
    transparent: true,
    version: '1.1.0',
    zIndex: 460,
    attribution: 'GeoServer - Hospitales (WMS)'
});

export const capaFarmaciasCercaViasWMS = L.tileLayer.wms(GEOSERVER_WMS_URL, {
    layers: 'webgis:v_farmacias_cerca_vias',
    format: 'image/png',
    transparent: true,
    version: '1.1.0',
    zIndex: 475,
    attribution: 'GeoServer - Farmacias cerca de vías (WMS)'
});

export const capaWFS = L.geoJSON(null, {
    style: {
        color: '#0F766E',
        weight: 2,
        opacity: 0.85
    },
    onEachFeature: (feature, layer) => {
        const props = feature.properties || {};
        const etiqueta = props.name || props.nombre || props.ref || 'Elemento WFS';
        layer.bindPopup(`<b>${etiqueta}</b>`);
    }
});

// Carga WFS bajo demanda al activar la capa
map.on('overlayadd', async (e) => {
    if (e.layer !== capaWFS) return;
    try {
        capaWFS.clearLayers();
        const bbox = map.getBounds().toBBoxString();
        const urlWFS = `${GEOSERVER_WFS_URL}?service=WFS&version=1.0.0&request=GetFeature&typeName=webgis:red_vial&maxFeatures=1000&bbox=${bbox},EPSG:4326&outputFormat=application/json`;
        const res = await fetch(urlWFS);
        const data = await res.json();
        capaWFS.addData(data);
    } catch (err) {
        console.error('Error cargando capa WFS desde GeoServer:', err);
    }
});

export function inicializarControlesMapa() {
    L.control.scale({ position: 'bottomleft', metric: true, imperial: false }).addTo(map);

    const baseMaps = {
        'OpenStreetMap': capaOsmBase,
        'Satélite (Esri)': capaSateliteBase,
        'Mapa Base Colombia (WMS)': capaBaseColombiaWMS
    };

    const overlaysMapa = {
        'Farmacias (Clusters)': capaFarmacias,
        'Red Vial (WMS GeoServer)': capaRedVialWMS,
        'Red Vial (WFS GeoServer)': capaWFS,
        'Municipios (WMS GeoServer)': capaMunicipiosWMS,
        'Hospitales (WMS GeoServer)': capaHospitalesWMS,
        'Farmacias cerca de vías (WMS)': capaFarmaciasCercaViasWMS,
        'Límite Municipal': capaLimiteMunicipio,
        'Área de cobertura (Búfer)': capaBuffer,
        'Ruta calculada': capaRuta,
        'Tu ubicación': capaUsuario
    };

    L.control.layers(baseMaps, overlaysMapa, {
        position: 'topright',
        collapsed: false
    }).addTo(map);

    const leyenda = L.control({ position: 'bottomright' });
    leyenda.onAdd = function () {
        const div = L.DomUtil.create('div', 'leyenda-mapa');
        div.innerHTML = `
            <h4>Leyenda</h4>
            <div><span class="swatch" style="background:#10B981;border-color:#064E3B;"></span> Farmacia registrada</div>
            <div><span class="swatch" style="background:#8B5CF6;border-color:#4C1D95;"></span> Dentro del búfer</div>
            <div><span class="swatch" style="background:#F59E0B;border-color:#78350F;"></span> Más cercana</div>
            <div><span class="swatch" style="background:#2563EB;border-color:#1E3A8A;"></span> Punto de interés (ruta)</div>
            <div><span class="swatch-line" style="border-color:#7C3AED;"></span> Búfer de cobertura</div>
            <div><span class="swatch-line" style="border-color:#2563EB;"></span> Ruta vial (OSRM)</div>
        `;
        L.DomEvent.disableClickPropagation(div);
        return div;
    };
    leyenda.addTo(map);
}