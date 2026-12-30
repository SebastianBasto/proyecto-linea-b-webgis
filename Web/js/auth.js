import { API_URL, estadoApp } from './config.js';

const STORAGE_KEY = 'webgis_usuario_sesion';
let modoActual = 'login';
let onCambioSesion = null;

export function normalizarRolCliente(rolRaw) {
    const r = (rolRaw || '').toString().trim().toLowerCase();
    if (r === 'administrador' || r === 'admin') {
        return 'administrador';
    }
    return 'usuario';
}

export function cargarSesionGuardada() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
            const usuario = JSON.parse(raw);
            if (usuario) {
                usuario.rol = normalizarRolCliente(usuario.rol);
            }
            estadoApp.usuarioActual = usuario;
        }
    } catch (err) {
        console.error('Error leyendo sesión local:', err);
    }
}

export function guardarSesion(usuario) {
    if (usuario) {
        usuario = {
            ...usuario,
            rol: normalizarRolCliente(usuario.rol)
        };
    }
    estadoApp.usuarioActual = usuario;
    if (usuario) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(usuario));
    } else {
        localStorage.removeItem(STORAGE_KEY);
    }
    sincronizarOverlayAcceso();
    if (typeof onCambioSesion === 'function') {
        onCambioSesion();
    }
}

export function cerrarSesion() {
    guardarSesion(null);
}

export async function autenticarUsuario(modo, datos) {
    const endpoint = modo === 'registro' ? '/auth/registro' : '/auth/login';
    const payload = modo === 'registro'
        ? {
            ...datos,
            rol: normalizarRolCliente(datos?.rol)
        }
        : datos;

    const res = await fetch(`${API_URL}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    });
    const body = await res.json();
    if (!res.ok || !body.ok) {
        throw new Error(body.error || 'No se pudo completar la operación.');
    }
    guardarSesion(body.usuario);
    return body.usuario;
}

function pintarContenidoTarjeta(cont) {
    const esRegistro = modoActual === 'registro';
    cont.innerHTML = `
        <h4 class="tarjeta-acceso-titulo">Red Farmacéutica - Acceso</h4>
        <div class="tabs-auth">
            <button type="button" class="tab-auth ${!esRegistro ? 'activo' : ''}" data-modo="login">Iniciar sesión</button>
            <button type="button" class="tab-auth ${esRegistro ? 'activo' : ''}" data-modo="registro">Registrarse</button>
        </div>
        <form id="form-acceso-mapa" class="form-auth">
            ${esRegistro ? `<input type="text" id="acceso-nombre" placeholder="Nombre completo" required>` : ''}
            <input type="email" id="acceso-email" placeholder="Correo electrónico" required>
            <input type="password" id="acceso-password" placeholder="Contraseña (mín. 4 caracteres)" required>
            <button type="submit" class="btn-auth">${esRegistro ? 'Crear cuenta' : 'Entrar'}</button>
        </form>
        <div id="estado-acceso-mapa" class="estado-auth"></div>
    `;
}

export function sincronizarOverlayAcceso() {
    let overlay = document.getElementById('overlay-acceso-mapa');

    if (estadoApp.usuarioActual) {
        document.body.classList.remove('sin-sesion-activa');
        if (overlay) overlay.remove();
        return;
    }

    document.body.classList.add('sin-sesion-activa');

    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'overlay-acceso-mapa';
        overlay.className = 'overlay-acceso-mapa';
        const tarjeta = document.createElement('div');
        tarjeta.id = 'tarjeta-acceso-centrada';
        tarjeta.className = 'tarjeta-acceso-centrada';
        overlay.appendChild(tarjeta);
        document.body.appendChild(overlay);
    }

    const tarjeta = document.getElementById('tarjeta-acceso-centrada');
    if (tarjeta) {
        pintarContenidoTarjeta(tarjeta);
    }
}

export function inicializarAccesoMapa(callbackCambioSesion) {
    onCambioSesion = callbackCambioSesion;
    cargarSesionGuardada();
    sincronizarOverlayAcceso();

    document.addEventListener('click', (e) => {
        const tab = e.target.closest('#tarjeta-acceso-centrada .tab-auth');
        if (tab && tab.dataset.modo) {
            modoActual = tab.dataset.modo;
            const tarjeta = document.getElementById('tarjeta-acceso-centrada');
            if (tarjeta) pintarContenidoTarjeta(tarjeta);
            return;
        }

        if (e.target.closest('#btn-cerrar-sesion')) {
            cerrarSesion();
        }
    });

    document.addEventListener('submit', async (e) => {
        if (!e.target.closest('#form-acceso-mapa')) return;
        e.preventDefault();

        const estadoEl = document.getElementById('estado-acceso-mapa');
        const email = document.getElementById('acceso-email')?.value || '';
        const password = document.getElementById('acceso-password')?.value || '';
        const nombre = document.getElementById('acceso-nombre')?.value || '';
        const rol = 'usuario';

        try {
            if (estadoEl) {
                estadoEl.className = 'estado-auth';
                estadoEl.textContent = 'Procesando...';
            }
            const payload = modoActual === 'registro'
                ? { nombre, email, password, rol }
                : { email, password };

            await autenticarUsuario(modoActual, payload);
        } catch (err) {
            if (estadoEl) {
                estadoEl.className = 'estado-auth error';
                estadoEl.textContent = err.message;
            }
        }
    });
}