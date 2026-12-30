import {
    cargarSesionGuardada,
    autenticarUsuario,
    cerrarSesion
} from './auth.js';
import { estadoApp } from './config.js';

const tabLogin = document.getElementById('tab-login');
const tabRegistro = document.getElementById('tab-registro');
const formLogin = document.getElementById('form-login');
const formRegistro = document.getElementById('form-registro');
const estadoEl = document.getElementById('estado-auth');
const panelSesion = document.getElementById('panel-sesion-actual');

function mostrarTab(modo) {
    const esLogin = modo === 'login';
    tabLogin.classList.toggle('activo', esLogin);
    tabRegistro.classList.toggle('activo', !esLogin);
    formLogin.style.display = esLogin ? 'block' : 'none';
    formRegistro.style.display = esLogin ? 'none' : 'block';
    estadoEl.className = 'estado-auth';
    estadoEl.textContent = '';
}

function pintarSesionActual() {
    if (estadoApp.usuarioActual) {
        const u = estadoApp.usuarioActual;
        panelSesion.style.display = 'flex';
        panelSesion.innerHTML = `
            <span>Sesión activa: <b>${u.nombre}</b> (${u.rol})</span>
            <div>
                <a href="./index.html" class="btn-mini-salir">Ir al mapa</a>
                <button type="button" id="btn-cerrar-sesion" class="btn-mini-salir">Salir</button>
            </div>
        `;
    } else {
        panelSesion.style.display = 'none';
        panelSesion.innerHTML = '';
    }
}

tabLogin.addEventListener('click', () => mostrarTab('login'));
tabRegistro.addEventListener('click', () => mostrarTab('registro'));

panelSesion.addEventListener('click', (e) => {
    if (e.target.id === 'btn-cerrar-sesion') {
        cerrarSesion();
        pintarSesionActual();
        estadoEl.className = 'estado-auth';
        estadoEl.textContent = 'Sesión cerrada.';
    }
});

formLogin.addEventListener('submit', async (e) => {
    e.preventDefault();
    estadoEl.className = 'estado-auth';
    estadoEl.textContent = 'Validando credenciales...';

    try {
        await autenticarUsuario('login', {
            email: document.getElementById('login-email').value,
            password: document.getElementById('login-password').value
        });
        window.location.href = './index.html';
    } catch (err) {
        estadoEl.className = 'estado-auth error';
        estadoEl.textContent = err.message;
    }
});

formRegistro.addEventListener('submit', async (e) => {
    e.preventDefault();
    estadoEl.className = 'estado-auth';
    estadoEl.textContent = 'Registrando usuario...';

    try {
        await autenticarUsuario('registro', {
            nombre: document.getElementById('reg-nombre').value,
            email: document.getElementById('reg-email').value,
            password: document.getElementById('reg-password').value,
            rol: document.getElementById('reg-rol').value
        });
        window.location.href = './index.html';
    } catch (err) {
        estadoEl.className = 'estado-auth error';
        estadoEl.textContent = err.message;
    }
});

cargarSesionGuardada();
pintarSesionActual();