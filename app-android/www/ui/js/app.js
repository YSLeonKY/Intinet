let ipcRenderer = null;
try {
    if (window.require) {
        ipcRenderer = window.require('electron').ipcRenderer;
    }
} catch (e) {}

const esElectronFisico = Boolean(ipcRenderer);
let servidorRemotoURL = localStorage.getItem('intinet_remote_url') || '';

function usarModoLocalIPC() {
    return esElectronFisico && !servidorRemotoURL;
}

function obtenerBaseURL() {
    return servidorRemotoURL ? servidorRemotoURL.replace(/\/$/, '') : '';
}

function normalizarUrlServidor(inputRaw, puertoOpcional = '') {
    let limpio = String(inputRaw || '').trim().toLowerCase();
    if (!limpio) return '';
    if (!/^https?:\/\//.test(limpio)) {
        limpio = `http://${limpio}`;
    }
    limpio = limpio.replace(/\/$/, '');
    try {
        const u = new URL(limpio);
        if (!u.port && puertoOpcional) {
            u.port = String(puertoOpcional).trim();
        }
        return u.origin;
    } catch (e) {
        return limpio;
    }
}

async function peticionAPI(endpoint, method = 'GET', body = null, query = {}) {
    if (usarModoLocalIPC()) {
        return await ipcRenderer.invoke('api-call', { endpoint, method, body, query });
    } else {
        let url = `${obtenerBaseURL()}${endpoint}`;
        const qs = new URLSearchParams(query).toString();
        if (qs) url += `?${qs}`;
        const opts = { method, headers: {} };
        if (body) {
            opts.headers['Content-Type'] = 'application/json';
            opts.body = JSON.stringify(body);
        }
        const res = await fetch(url, opts);
        return await res.json();
    }
}

function convertirRutaArchivoUrl(rutaAbsoluta) {
    const normalizada = rutaAbsoluta.replace(/\\/g, '/');
    return encodeURI(normalizada.startsWith('/') ? `file://${normalizada}` : `file:///${normalizada}`).replace(/#/g, '%23');
}

const btnAddFolder = document.getElementById('btn-add-folder');
const btnManageVisibility = document.getElementById('btn-manage-visibility');
const listaCarpetas = document.getElementById('lista-carpetas');
const seccionCarpetas = document.getElementById('seccion-carpetas');
const estadoServidor = document.getElementById('estado-servidor');
const btnToggleServer = document.getElementById('btn-toggle-server');
const badgeRemoto = document.getElementById('badge-remoto');

const sidebar = document.getElementById('sidebar');
const sidebarOverlay = document.getElementById('sidebar-overlay');
const btnAbrirMenu = document.getElementById('btn-abrir-menu');
const btnCerrarMenu = document.getElementById('btn-cerrar-menu');
const sidebarUser = document.getElementById('sidebar-user');

const menuInicio = document.getElementById('menu-inicio');
const menuVista = document.getElementById('menu-vista');
const menuAjustes = document.getElementById('menu-ajustes');
const menuAccesos = document.getElementById('menu-accesos');
const menuCambiarSrv = document.getElementById('menu-cambiar-srv');
const menuCerrarSesion = document.getElementById('menu-cerrar-sesion');

const modalConfig = document.getElementById('modal-config');
const btnGuardarCfg = document.getElementById('btn-guardar-cfg');
const btnConectarDominio = document.getElementById('btn-conectar-dominio');
const btnVolverLocal = document.getElementById('btn-volver-local');
const btnCerrarCfg = document.getElementById('btn-cerrar-cfg');
const inLocalName = document.getElementById('cfg-localname');
const inPort = document.getElementById('cfg-port');
const inDomain = document.getElementById('cfg-domain');

const modalLogin = document.getElementById('modal-login');
const inLoginUser = document.getElementById('login-user');
const inLoginPass = document.getElementById('login-pass');
const btnEntrar = document.getElementById('btn-entrar');
const btnRegistrar = document.getElementById('btn-registrar');
const btnLoginRemoto = document.getElementById('btn-login-remoto');

const modalGestion = document.getElementById('modal-gestion');
const listaGestion = document.getElementById('lista-gestion');
const btnCerrarGestion = document.getElementById('btn-cerrar-gestion');

const modalReproductor = document.getElementById('modal-reproductor');
const videoPlayer = document.getElementById('video-player');
const videoContainer = document.getElementById('video-container');
const playerUI = document.getElementById('player-ui');
const btnCerrarReproductor = document.getElementById('btn-cerrar-reproductor');
const playerTitle = document.getElementById('player-title');
const btnPlayPause = document.getElementById('btn-play-pause');
const timeDisplay = document.getElementById('time-display');
const progressBar = document.getElementById('progress-bar');
const progressContainer = document.getElementById('progress-container');
const btnPrevVideo = document.getElementById('btn-prev-video');
const btnNextVideo = document.getElementById('btn-next-video');
const btnRestartVideo = document.getElementById('btn-restart-video');
const btnCastVideo = document.getElementById('btn-cast-video');

const galeriaVideos = document.getElementById('galeria-videos');

const ICONO_PLAY = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
const ICONO_PAUSA = '<svg viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>';

let usuarioActual = '';
let vistaCliente = !usarModoLocalIPC(); 
let intervaloProgreso;
let videoActualRuta = "";
let timerOcultarUI;

let coleccionActual = null;
let indexVideoActual = -1;
let esVistoActual = false;
let bibliotecaGlobal = []; 

function esAdminReal() { return localStorage.getItem('intinet_rol') === 'host'; }
function esAdminVisual() { return esAdminReal() && !vistaCliente; }

function actualizarEstadoVisualServidor(running, configExtra = {}) {
    const infoRed = document.getElementById('info-red-activa');
    if (running) {
        estadoServidor.textContent = 'Encendido';
        estadoServidor.style.color = '#4caf50';
        if (btnToggleServer) btnToggleServer.classList.add('activo');
        if (infoRed) {
            const p = configExtra.port || inPort.value;
            const ip = configExtra.localIP || '127.0.0.1';
            const n = (configExtra.localName || inLocalName.value || '').trim().toLowerCase();
            infoRed.innerHTML = n
                ? `${n} &nbsp;|&nbsp; http://${ip}:${p}`
                : `http://${ip}:${p}`;
            infoRed.classList.remove('oculta');
        }
    } else {
        estadoServidor.textContent = 'Apagado';
        estadoServidor.style.color = '#e50914';
        if (btnToggleServer) btnToggleServer.classList.remove('activo');
        if (infoRed) infoRed.classList.add('oculta');
    }
}

function actualizarUI() {
    sidebarUser.textContent = usuarioActual || "Invitado";

    if (badgeRemoto) {
        if (servidorRemotoURL) {
            badgeRemoto.textContent = `Conectado a: ${servidorRemotoURL}`;
            badgeRemoto.classList.remove('oculta');
        } else {
            badgeRemoto.classList.add('oculta');
        }
    }
    
    if (esAdminReal()) {
        document.getElementById('li-menu-vista').style.display = 'block';
        menuVista.innerHTML = vistaCliente ? '👁️ Modo: Cliente' : '👁️ Modo: Server';
    } else {
        document.getElementById('li-menu-vista').style.display = 'none';
        vistaCliente = true; 
    }

    const adVis = esAdminVisual();
    if (seccionCarpetas) {
        seccionCarpetas.style.display = adVis ? 'block' : 'none';
    }
    btnAddFolder.style.display = (adVis && usarModoLocalIPC()) ? 'flex' : 'none';
    btnManageVisibility.style.display = adVis ? 'flex' : 'none';

    document.getElementById('li-menu-ajustes').style.display = esElectronFisico ? 'block' : 'none';
    document.getElementById('li-menu-accesos').style.display = esAdminReal() ? 'block' : 'none';

    if (btnToggleServer) {
        btnToggleServer.style.display = (usarModoLocalIPC() && esAdminReal()) ? 'flex' : 'none';
    }
    if (btnVolverLocal) {
        if (esElectronFisico && servidorRemotoURL) btnVolverLocal.classList.remove('oculta');
        else btnVolverLocal.classList.add('oculta');
    }
}

if (menuCambiarSrv) {
    menuCambiarSrv.addEventListener('click', () => {
        toggleMenu(false);
        if (esElectronFisico) {
            abrirModalConfig();
        } else {
            window.location.href = 'http://localhost/?cambiar=1';
        }
    });
}

if (btnLoginRemoto) {
    btnLoginRemoto.addEventListener('click', () => {
        if (esElectronFisico) {
            modalLogin.classList.add('oculta');
            abrirModalConfig();
        } else {
            window.location.href = 'http://localhost/?cambiar=1';
        }
    });
}

if (btnConectarDominio) {
    btnConectarDominio.addEventListener('click', async () => {
        const domInput = inDomain.value.trim();
        if (!domInput) return alert("Escribe un Dominio o IP para conectarte.");
        const urlFinal = normalizarUrlServidor(domInput, inPort.value.trim());

        btnConectarDominio.textContent = "Probando...";
        btnConectarDominio.disabled = true;
        try {
            const res = await fetch(`${urlFinal}/api/ping`);
            const data = await res.json();
            if (data && data.intinet) {
                localStorage.setItem('intinet_remote_url', urlFinal);
                servidorRemotoURL = urlFinal;
                modalConfig.classList.add('oculta');
                vistaCliente = true;
                actualizarUI();
                if (!usuarioActual) {
                    modalLogin.classList.remove('oculta');
                } else {
                    cargarCarpetas();
                }
            } else {
                alert("El servidor respondió pero no parece ser Intinet.");
            }
        } catch (e) {
            alert(`No se pudo conectar con ${urlFinal}. Verifica que el servidor remoto esté encendido.`);
        }
        btnConectarDominio.textContent = "Ir al Dominio";
        btnConectarDominio.disabled = false;
    });
}

if (btnVolverLocal) {
    btnVolverLocal.addEventListener('click', () => {
        localStorage.removeItem('intinet_remote_url');
        servidorRemotoURL = '';
        modalConfig.classList.add('oculta');
        vistaCliente = false;
        iniciarApp();
    });
}

if (btnToggleServer) {
    btnToggleServer.addEventListener('click', async () => {
        btnToggleServer.disabled = true;
        const nombreLimpio = inLocalName.value.toLowerCase().replace(/[^a-z0-9-]/g, '');
        inLocalName.value = nombreLimpio;

        await peticionAPI('/api/config', 'POST', {
            localName: nombreLimpio,
            port: inPort.value,
            publicDomain: inDomain.value.toLowerCase().trim()
        });

        const res = await peticionAPI('/api/server/toggle', 'POST');
        btnToggleServer.disabled = false;

        if (!res.success && res.message) {
            alert(res.message);
        }
        actualizarEstadoVisualServidor(res.running, res);
    });
}

menuVista.addEventListener('click', () => {
    vistaCliente = !vistaCliente;
    toggleMenu(false);
    actualizarUI();
    cargarCarpetas();
});

async function iniciarApp() {
    try {
        if (usarModoLocalIPC()) {
            const config = await ipcRenderer.invoke('api-call', { endpoint: '/api/config', method: 'GET' });
            actualizarEstadoVisualServidor(config.serverRunning, {
                port: config.network.port,
                localIP: config.localIP,
                localName: config.network.localName
            });
            if (inLocalName) inLocalName.value = config.network.localName || '';
            if (inPort) inPort.value = config.network.port || '';
            if (inDomain) inDomain.value = config.network.publicDomain || '';
        }

        usuarioActual = localStorage.getItem('intinet_user') || '';

        // Ya NO obligamos a llenar Nombre de Red ni Puerto al iniciar
        if (!usuarioActual) {
            modalLogin.classList.remove('oculta');
            listaCarpetas.innerHTML = '<p style="color:#aaa;">Inicia sesión para ver tu contenido.</p>';
        } else {
            cargarCarpetas();
        }
        actualizarUI();
    } catch (error) { 
        estadoServidor.textContent = 'Apagado'; 
        listaCarpetas.innerHTML = '<p style="color:#f44336;">Error de conexión.</p>';
    }
}

function toggleMenu(abrir) {
    if (abrir) { sidebar.classList.add('abierto'); sidebarOverlay.classList.add('abierto'); }
    else { sidebar.classList.remove('abierto'); sidebarOverlay.classList.remove('abierto'); }
}
btnAbrirMenu.addEventListener('click', () => toggleMenu(true));
btnCerrarMenu.addEventListener('click', () => toggleMenu(false));
sidebarOverlay.addEventListener('click', () => toggleMenu(false));
menuInicio.addEventListener('click', () => toggleMenu(false));
menuAjustes.addEventListener('click', () => { toggleMenu(false); abrirModalConfig(); });
menuAccesos.addEventListener('click', () => { toggleMenu(false); abrirModalGestion(); });

menuCerrarSesion.addEventListener('click', () => {
    localStorage.removeItem('intinet_user'); 
    localStorage.removeItem('intinet_rol');
    usuarioActual = ''; vistaCliente = !usarModoLocalIPC();
    listaCarpetas.innerHTML = '<p style="color:#aaa;">Inicia sesión para ver tu contenido.</p>';
    galeriaVideos.innerHTML = '';
    toggleMenu(false); actualizarUI();
    modalLogin.classList.remove('oculta'); 
});

btnEntrar.addEventListener('click', async () => {
    const usuario = inLoginUser.value.trim();
    const password = inLoginPass.value.trim();
    if (!usuario) return alert("Escribe un nombre.");

    try {
        const data = await peticionAPI('/api/login', 'POST', { usuario, password });
        if (data.success) {
            usuarioActual = data.usuarioFinal; 
            localStorage.setItem('intinet_user', usuarioActual); 
            localStorage.setItem('intinet_rol', data.rol);
            modalLogin.classList.add('oculta');
            actualizarUI(); 
            cargarCarpetas();
        } else alert(data.message);
    } catch (e) {
        alert("No se pudo conectar al servidor.");
    }
});

btnRegistrar.addEventListener('click', async () => {
    const usuario = inLoginUser.value.trim();
    const password = inLoginPass.value.trim();
    try {
        const data = await peticionAPI('/api/registro', 'POST', { usuario, password });
        if (data.success) { 
            alert(!password ? `Registrado como invitado Local. Dale a 'Entrar'.` : `¡Registrado con éxito! Dale a 'Entrar'.`); 
            inLoginPass.value = ''; 
        }
        else alert(data.message);
    } catch (e) {
        alert("No se pudo conectar al servidor.");
    }
});

btnManageVisibility.addEventListener('click', abrirModalGestion);
btnCerrarGestion.addEventListener('click', () => modalGestion.classList.add('oculta'));

function abrirModalGestion() {
    modalGestion.classList.remove('oculta');
    cargarListasGestion();
}

async function cargarListasGestion() {
    try {
        const visibilidad = await peticionAPI('/api/visibilidad', 'GET');
        listaGestion.innerHTML = '';
        if (Object.keys(visibilidad).length === 0) return listaGestion.innerHTML = '<p style="color:#aaa;">No hay contenido protegido.</p>';

        for (const [serie, data] of Object.entries(visibilidad)) {
            if (data.estado === 'normal') continue;
            const div = document.createElement('div'); div.className = 'gestion-item';
            const serieEscapada = serie.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            const inputId = serie.replace(/[^a-zA-Z0-9]/g, '');
            
            if (data.estado === 'restringido') {
                div.style.borderLeft = '4px solid #ff9800';
                const tags = data.permitidos.map(u => `<div class="tag-usuario">${u} <span onclick="modificarPermiso('${serieEscapada}', '${u}')">✖</span></div>`).join('');
                div.innerHTML = `
                    <div class="gestion-header"><h4 style="word-break: break-all;">🔒 ${serie}</h4>
                    <button class="btn-circulo-rojo" style="width: 30px; height: 30px; font-size: 1rem;" onclick="quitarRestriccion('${serieEscapada}', 'restringir')">✖</button></div>
                    <div style="font-size: 0.85rem; color: #aaa; margin-bottom: 5px;">Usuarios Permitidos (Whitelist):</div>
                    <div style="margin-bottom: 10px;">${tags || '<i>Solo Admin</i>'}</div>
                    <div class="whitelist-input"><input type="text" id="in-user-${inputId}" placeholder="Usuario a permitir" onkeypress="if(event.key === 'Enter') agregarPermiso('${serieEscapada}', '${inputId}')">
                    <button class="btn-circulo" style="width: 33px; height: 33px;" onclick="agregarPermiso('${serieEscapada}', '${inputId}')">+</button></div>`;
            } else if (data.estado === 'privado') {
                div.style.borderLeft = '4px solid #e50914';
                div.innerHTML = `
                    <div class="gestion-header"><h4 style="color: #e50914; word-break: break-all;">🕵️‍♂️ ${serie}</h4>
                    <button class="btn-circulo-rojo" style="width: 30px; height: 30px; font-size: 1rem;" onclick="quitarRestriccion('${serieEscapada}', 'privar')">✖</button></div>
                    <div style="font-size: 0.85rem; color: #aaa;">Contenido Privado. Nadie más tiene acceso.</div>`;
            }
            listaGestion.appendChild(div);
        }
    } catch (e) { console.log(e); }
}

window.modificarPermiso = async (serie, usuario) => {
    await peticionAPI('/api/visibilidad', 'POST', { serie, accion: 'permitir', usuarioPermitido: usuario });
    cargarListasGestion(); cargarBiblioteca();
};
window.agregarPermiso = async (serie, inputId) => {
    const usuario = document.getElementById(`in-user-${inputId}`).value.trim();
    if(usuario) await window.modificarPermiso(serie, usuario);
};
window.quitarRestriccion = async (serie, accionEnviada) => {
    await peticionAPI('/api/visibilidad', 'POST', { serie, accion: accionEnviada });
    cargarListasGestion(); cargarCarpetas();
};

async function abrirModalConfig() { 
    if (esElectronFisico) {
        const config = await ipcRenderer.invoke('api-call', { endpoint: '/api/config', method: 'GET' });
        actualizarEstadoVisualServidor(config.serverRunning, {
            port: config.network.port,
            localIP: config.localIP,
            localName: config.network.localName
        });
        if (inLocalName) inLocalName.value = config.network.localName || '';
        if (inPort) inPort.value = config.network.port || '';
        if (inDomain) inDomain.value = servidorRemotoURL || config.network.publicDomain || '';
    }
    actualizarUI();
    modalConfig.classList.remove('oculta'); 
}
btnCerrarCfg.addEventListener('click', () => {
    modalConfig.classList.add('oculta');
    if (!usuarioActual) modalLogin.classList.remove('oculta');
});

btnGuardarCfg.addEventListener('click', async () => {
    const nombreLimpio = inLocalName.value.toLowerCase().replace(/[^a-z0-9-]/g, '');
    inLocalName.value = nombreLimpio;
    const nuevosDatos = { localName: nombreLimpio, port: inPort.value, publicDomain: inDomain.value.toLowerCase().trim() };
    if (esElectronFisico) {
        await ipcRenderer.invoke('api-call', { endpoint: '/api/config', method: 'POST', body: nuevosDatos });
    }
    modalConfig.classList.add('oculta');
    if (usuarioActual) cargarCarpetas();
});

btnAddFolder.addEventListener('click', async () => {
    btnAddFolder.disabled = true; btnAddFolder.textContent = "⌛";
    const res = await peticionAPI('/api/seleccionar-carpeta', 'GET');
    if (res && res.success) cargarCarpetas();
    btnAddFolder.disabled = false; btnAddFolder.textContent = "+";
});

async function cargarCarpetas() {
    try {
        const carpetas = await peticionAPI('/api/carpetas', 'GET', null, { usuario: usuarioActual });
        listaCarpetas.innerHTML = carpetas.length === 0 ? '<p style="color:#aaa;">No hay carpetas visibles.</p>' : '';
        
        carpetas.forEach(carpeta => {
            const div = document.createElement('div'); div.className = 'carpeta-item'; div.style.justifyContent = 'space-between';
            let iconoEstado = '';
            if (esAdminVisual()) {
                if(carpeta.estadoVisual === 'privado') iconoEstado = '🕵️‍♂️ ';
                if(carpeta.estadoVisual === 'restringido') iconoEstado = '🔒 ';
            }

            const btnRestClase = carpeta.estadoVisual === 'restringido' ? 'activo-restringido' : '';
            const btnPrivClase = carpeta.estadoVisual === 'privado' ? 'activo-privado' : '';

            const extraBotones = (esAdminVisual() && usarModoLocalIPC()) ? `
                <div class="botones-admin-iconos" style="margin:0;">
                    <button class="btn-icono btn-restringir-carpeta ${btnRestClase}" title="Restringir" style="padding: 4px 8px;">🔒</button>
                    <button class="btn-icono btn-privar-carpeta ${btnPrivClase}" title="Privado" style="padding: 4px 8px;">🕵️‍♂️</button>
                    <button class="btn-eliminar btn-circulo-rojo" style="margin-left:10px; width:28px; height:28px; font-size:1.2rem;">-</button>
                </div>` : '';

            div.innerHTML = `<div style="display:flex; align-items:center;"><span>${iconoEstado}📁</span> <span style="margin-left:8px; word-break: break-all;">${carpeta.ruta}</span></div>${extraBotones}`;
            
            if (esAdminVisual() && usarModoLocalIPC()) {
                div.querySelector('.btn-eliminar').addEventListener('click', async () => {
                    if(confirm(`¿Quitar ${carpeta.ruta}?`)) {
                        await peticionAPI('/api/carpetas', 'DELETE', { ruta: carpeta.ruta }); cargarCarpetas();
                    }
                });
                div.querySelector('.btn-restringir-carpeta').addEventListener('click', async () => {
                    await peticionAPI('/api/visibilidad', 'POST', { serie: carpeta.ruta, accion: 'restringir' }); cargarCarpetas();
                });
                div.querySelector('.btn-privar-carpeta').addEventListener('click', async () => {
                    await peticionAPI('/api/visibilidad', 'POST', { serie: carpeta.ruta, accion: 'privar' }); cargarCarpetas();
                });
            }
            listaCarpetas.appendChild(div);
        });
        cargarBiblioteca(); 
    } catch (e) { console.log(e); }
}

async function cargarBiblioteca() {
    try {
        bibliotecaGlobal = await peticionAPI('/api/biblioteca', 'GET', null, { usuario: usuarioActual });
        dibujarColecciones();
    } catch (e) { console.log("Error cargando biblioteca", e); }
}

function dibujarColecciones() {
    if(!galeriaVideos) return;
    galeriaVideos.innerHTML = bibliotecaGlobal.length === 0 ? '<p style="color:#aaa;">No hay videos visibles.</p>' : '';
    
    const base = obtenerBaseURL();
    bibliotecaGlobal.forEach((coleccion, index) => {
        const tarjeta = document.createElement('div');
        tarjeta.className = 'video-card';
        tarjeta.tabIndex = 0;

        const urlPortada = coleccion.portada
            ? (usarModoLocalIPC() ? convertirRutaArchivoUrl(coleccion.portada) : `${base}/api/media?ruta=${encodeURIComponent(coleccion.portada)}`)
            : null;
        const imagenHtml = urlPortada ? `<img src="${urlPortada}" class="portada-img">` : `<span style="font-size: 4rem; opacity: 0.3;">📁</span>`;
        
        let candadoOverlay = '';
        if (esAdminVisual()) {
            if (coleccion.estadoVisual === 'privado') candadoOverlay = `<div class="candado-overlay" style="background: rgba(229, 9, 20, 0.8);">🕵️‍♂️</div>`;
            else if (coleccion.estadoVisual === 'restringido') candadoOverlay = `<div class="candado-overlay">🔒</div>`;
        }

        const btnRestClase = coleccion.estadoVisual === 'restringido' ? 'activo-restringido' : '';
        const btnPrivClase = coleccion.estadoVisual === 'privado' ? 'activo-privado' : '';
        const botonesAdmin = esAdminVisual() ? `<div class="botones-admin-iconos" style="margin-top: 10px;">
                 ${usarModoLocalIPC() ? '<button class="btn-icono btn-portada" title="Portada">🖼️</button>' : ''}
                 <button class="btn-icono btn-restringir ${btnRestClase}" title="Restringir/Whitelist">🔒</button>
                 <button class="btn-icono btn-privar ${btnPrivClase}" title="Privado (Solo Host)">🕵️‍♂️</button></div>` : ``;

        tarjeta.innerHTML = `
            <div class="portada-contenedor">${imagenHtml}${candadoOverlay}<div class="portada-gradiente"></div></div>
            <div class="info-tarjeta">
                <div><div class="video-titulo">${coleccion.nombre}</div><div style="font-size: 0.85rem; color: #888;">${coleccion.videos.length} eps</div></div>
                ${botonesAdmin}
            </div>`;
        
        tarjeta.addEventListener('click', (e) => { if (e.target.tagName !== 'BUTTON') dibujarEpisodios(index); });
        tarjeta.addEventListener('keydown', (e) => { if (e.key === 'Enter') dibujarEpisodios(index); });

        if (esAdminVisual()) {
            const btnP = tarjeta.querySelector('.btn-portada');
            if (btnP) {
                btnP.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    const res = await peticionAPI('/api/asignar-portada', 'POST', { nombreColeccion: coleccion.nombre, rutaRaiz: coleccion.rutaRaiz });
                    if (res && res.success) cargarBiblioteca(); 
                });
            }
            tarjeta.querySelector('.btn-restringir').addEventListener('click', async (e) => {
                e.stopPropagation(); await peticionAPI('/api/visibilidad', 'POST', { serie: coleccion.nombre, accion: 'restringir' }); cargarBiblioteca(); 
            });
            tarjeta.querySelector('.btn-privar').addEventListener('click', async (e) => {
                e.stopPropagation(); await peticionAPI('/api/visibilidad', 'POST', { serie: coleccion.nombre, accion: 'privar' }); cargarBiblioteca(); 
            });
        }
        galeriaVideos.appendChild(tarjeta);
    });
}

function dibujarEpisodios(index) {
    const col = bibliotecaGlobal[index];
    const base = obtenerBaseURL();
    galeriaVideos.innerHTML = `<div style="grid-column: 1 / -1; margin-bottom: 15px; display: flex; align-items: center; gap: 15px;"><button id="btn-volver" style="background:#444; padding:8px 16px; border:none; color:white; cursor:pointer; border-radius:5px; font-weight:bold;">⬅ Volver</button><h3 style="margin: 0; color: #007acc;">${col.nombre}</h3></div>`;
    document.getElementById('btn-volver').addEventListener('click', dibujarColecciones);

    col.videos.forEach((v, vIndex) => {
        const tarjeta = document.createElement('div');
        tarjeta.className = 'video-card';
        tarjeta.tabIndex = 0;

        tarjeta.innerHTML = `
            <div id="thumb-ep-${vIndex}" style="height: 120px; background: #222; display: flex; align-items: center; justify-content: center; border-radius: 5px; margin-bottom: 10px; overflow: hidden; position: relative;">
                <img id="img-ep-${vIndex}" style="width: 100%; height: 100%; object-fit: cover; position: absolute; top: 0; left: 0;" onerror="this.style.display='none';">
            </div>
            <div class="video-titulo" style="font-size: 0.85rem;">${v.nombre}</div>
        `;

        const imgEl = tarjeta.querySelector(`#img-ep-${vIndex}`);
        if (usarModoLocalIPC()) {
            peticionAPI('/api/miniatura', 'GET', null, { ruta: v.rutaAbsoluta }).then(res => {
                if (res && res.success) imgEl.src = convertirRutaArchivoUrl(res.ruta);
                else imgEl.style.display = 'none';
            });
        } else {
            imgEl.src = `${base}/api/miniatura?ruta=${encodeURIComponent(v.rutaAbsoluta)}`;
        }
        
        peticionAPI('/api/progreso', 'GET', null, { usuario: usuarioActual, rutaVideo: v.rutaAbsoluta })
            .then(data => { if (data && data.visto) document.getElementById(`thumb-ep-${vIndex}`)?.classList.add('episodio-visto'); });

        const abrirEp = () => {
            coleccionActual = col; indexVideoActual = vIndex; iniciarReproduccion(v.rutaAbsoluta, v.nombre);
        };
        tarjeta.addEventListener('click', abrirEp);
        tarjeta.addEventListener('keydown', (e) => { if (e.key === 'Enter') abrirEp(); });
        galeriaVideos.appendChild(tarjeta);
    });
}

function formatoTiempo(segundos) {
    if (isNaN(segundos)) return "00:00";
    const h = Math.floor(segundos / 3600);
    const m = Math.floor((segundos % 3600) / 60);
    const s = Math.floor(segundos % 60);
    if (h > 0) return `${h}:${m < 10 ? '0'+m : m}:${s < 10 ? '0'+s : s}`;
    return `${m < 10 ? '0'+m : m}:${s < 10 ? '0'+s : s}`;
}

function mostrarControlesOverlay() {
    playerUI.style.opacity = '1';
    clearTimeout(timerOcultarUI);
    timerOcultarUI = setTimeout(() => {
        if (!videoPlayer.paused) playerUI.style.opacity = '0';
    }, 3000);
}

videoContainer.addEventListener('mousemove', mostrarControlesOverlay);
videoContainer.addEventListener('touchstart', mostrarControlesOverlay);

function alternarPlayPausa() {
    if (videoPlayer.paused) videoPlayer.play();
    else videoPlayer.pause();
}
btnPlayPause.addEventListener('click', alternarPlayPausa);
videoPlayer.addEventListener('click', alternarPlayPausa);

videoPlayer.addEventListener('play', () => { btnPlayPause.innerHTML = ICONO_PAUSA; mostrarControlesOverlay(); });
videoPlayer.addEventListener('pause', () => { btnPlayPause.innerHTML = ICONO_PLAY; mostrarControlesOverlay(); });

document.addEventListener('keydown', (e) => {
    if (modalReproductor.classList.contains('oculta')) return;
    mostrarControlesOverlay();
    if (e.key === ' ' || e.key === 'MediaPlayPause') {
        e.preventDefault();
        alternarPlayPausa();
    } else if (e.key === 'ArrowRight') {
        videoPlayer.currentTime = Math.min(videoPlayer.duration || 0, videoPlayer.currentTime + 10);
    } else if (e.key === 'ArrowLeft') {
        videoPlayer.currentTime = Math.max(0, videoPlayer.currentTime - 10);
    } else if (e.key === 'Escape' || e.key === 'Backspace') {
        btnCerrarReproductor.click();
    }
});

if (btnCastVideo && 'remote' in HTMLVideoElement.prototype) {
    btnCastVideo.classList.remove('oculta');
    btnCastVideo.addEventListener('click', () => {
        videoPlayer.remote.prompt().catch(() => {
            alert("Asegúrate de tener un Chromecast o TV compatible en la misma red Wi-Fi.");
        });
    });
}

videoPlayer.addEventListener('timeupdate', () => {
    if (!videoPlayer.duration) return;
    const porcentaje = (videoPlayer.currentTime / videoPlayer.duration) * 100;
    progressBar.style.width = `${porcentaje}%`;
    timeDisplay.textContent = `${formatoTiempo(videoPlayer.currentTime)} / ${formatoTiempo(videoPlayer.duration)}`;
});

progressContainer.addEventListener('click', (e) => {
    const rect = progressContainer.getBoundingClientRect();
    const pos = (e.clientX - rect.left) / rect.width;
    videoPlayer.currentTime = pos * videoPlayer.duration;
});

async function iniciarReproduccion(ruta, nombreVideo) {
    if (videoContainer.requestFullscreen && !document.fullscreenElement) {
        videoContainer.requestFullscreen().catch(() => {});
    }
    if (screen.orientation && screen.orientation.lock) {
        screen.orientation.lock('landscape').catch(() => {});
    }

    videoActualRuta = ruta;
    esVistoActual = false; 
    playerTitle.textContent = nombreVideo || 'Reproduciendo...';
    
    const base = obtenerBaseURL();
    modalReproductor.classList.remove('oculta');
    videoPlayer.src = usarModoLocalIPC() ? convertirRutaArchivoUrl(ruta) : `${base}/api/stream?ruta=${encodeURIComponent(ruta)}`;

    try {
        const data = await peticionAPI('/api/progreso', 'GET', null, { usuario: usuarioActual, rutaVideo: ruta });
        esVistoActual = data.visto || false;
        if (data.tiempo > 5) videoPlayer.currentTime = data.tiempo;
    } catch (e) {}
    
    btnPrevVideo.style.visibility = (indexVideoActual > 0) ? 'visible' : 'hidden';
    btnNextVideo.style.visibility = (coleccionActual && indexVideoActual < coleccionActual.videos.length - 1) ? 'visible' : 'hidden';

    videoPlayer.play();
    mostrarControlesOverlay(); 

    clearInterval(intervaloProgreso);
    intervaloProgreso = setInterval(() => { if (!videoPlayer.paused) enviarProgreso(videoPlayer.currentTime); }, 5000);
}

btnNextVideo.addEventListener('click', async () => {
    if (coleccionActual && indexVideoActual < coleccionActual.videos.length - 1) {
        await guardarProgresoFinal(videoPlayer.currentTime, true);
        for (let i = 0; i <= indexVideoActual; i++) {
            await peticionAPI('/api/progreso', 'POST', { usuario: usuarioActual, rutaVideo: coleccionActual.videos[i].rutaAbsoluta, visto: true });
        }
        indexVideoActual++;
        iniciarReproduccion(coleccionActual.videos[indexVideoActual].rutaAbsoluta, coleccionActual.videos[indexVideoActual].nombre);
    }
});

btnPrevVideo.addEventListener('click', async () => {
    if (indexVideoActual > 0) {
        await guardarProgresoFinal(videoPlayer.currentTime, false);
        indexVideoActual--;
        iniciarReproduccion(coleccionActual.videos[indexVideoActual].rutaAbsoluta, coleccionActual.videos[indexVideoActual].nombre);
    }
});

btnRestartVideo.addEventListener('click', async () => {
    videoPlayer.currentTime = 0;
    esVistoActual = false;
    videoPlayer.play();

    await peticionAPI('/api/progreso', 'POST', { usuario: usuarioActual, rutaVideo: videoActualRuta, tiempo: 0, visto: false });

    if (coleccionActual) {
        for (let i = indexVideoActual + 1; i < coleccionActual.videos.length; i++) {
            await peticionAPI('/api/progreso', 'POST', { usuario: usuarioActual, rutaVideo: coleccionActual.videos[i].rutaAbsoluta, tiempo: 0, visto: false });
        }
    }
});

videoPlayer.addEventListener('ended', async () => {
    esVistoActual = true; 
    await guardarProgresoFinal(videoPlayer.currentTime, true);
    
    if (coleccionActual) {
        for (let i = 0; i <= indexVideoActual; i++) {
            await peticionAPI('/api/progreso', 'POST', { usuario: usuarioActual, rutaVideo: coleccionActual.videos[i].rutaAbsoluta, visto: true });
        }
    }

    if (coleccionActual && indexVideoActual + 1 < coleccionActual.videos.length) {
        indexVideoActual++;
        iniciarReproduccion(coleccionActual.videos[indexVideoActual].rutaAbsoluta, coleccionActual.videos[indexVideoActual].nombre);
    } else {
        btnCerrarReproductor.click();
    }
});

async function guardarProgresoFinal(t, forzarVisto = false) {
    if (!videoActualRuta) return;
    if (forzarVisto || (videoPlayer.duration && (videoPlayer.duration - t) <= 180)) {
        esVistoActual = true;
    }
    await peticionAPI('/api/progreso', 'POST', { usuario: usuarioActual, rutaVideo: videoActualRuta, tiempo: t, visto: esVistoActual });
}

function enviarProgreso(t) {
    if (!videoActualRuta) return;
    if (videoPlayer.duration && (videoPlayer.duration - t) <= 180) {
        esVistoActual = true;
    }
    peticionAPI('/api/progreso', 'POST', { usuario: usuarioActual, rutaVideo: videoActualRuta, tiempo: t, visto: esVistoActual });
}

btnCerrarReproductor.addEventListener('click', async () => {
    clearInterval(intervaloProgreso);
    if (videoActualRuta && !videoPlayer.ended) {
        await guardarProgresoFinal(videoPlayer.currentTime, false);
    }
    
    if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
    }
    if (screen.orientation && screen.orientation.unlock) {
        screen.orientation.unlock();
    }

    videoPlayer.pause(); 
    videoPlayer.src = ""; 
    videoActualRuta = ""; 
    modalReproductor.classList.add('oculta');
    
    if (coleccionActual) dibujarEpisodios(bibliotecaGlobal.indexOf(coleccionActual));
});

iniciarApp();