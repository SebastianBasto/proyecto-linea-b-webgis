export const API_URL = '/api';
export const GEOSERVER_WMS_URL = '/geoserver/webgis/wms';
export const GEOSERVER_WFS_URL = '/geoserver/webgis/wfs';

export const ESTILO_NORMAL = {
    radius: 7,
    fillColor: '#10B981',
    color: '#064E3B',
    weight: 1.5,
    fillOpacity: 0.9
};

export const ESTILO_EN_BUFFER = {
    radius: 8,
    fillColor: '#8B5CF6',
    color: '#4C1D95',
    weight: 2,
    fillOpacity: 0.95
};

export const ESTILO_CERCANA = {
    radius: 11,
    fillColor: '#F59E0B',
    color: '#78350F',
    weight: 2.5,
    fillOpacity: 1
};

export const ESTILO_DESTINO_ELEGIDO = {
    radius: 10,
    fillColor: '#2563EB',
    color: '#1E3A8A',
    weight: 2.5,
    fillOpacity: 1
};

export const estadoApp = {
    municipiosCache: [],
    farmaciasActuales: [], // { id, nombre, lat, lng, marker }
    ubicacionUsuario: null, // { lat, lng }
    farmaciaMasCercanaId: null,
    destinoRutaId: null,
    modoClicMapa: false,
    ultimoConteoBuffer: 0,
    ultimoRadioTexto: '',
    ultimoIdsEnBuffer: new Set(),
    usuarioActual: null // { id, nombre, email, rol }
};
