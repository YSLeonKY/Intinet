// @ts-nocheck
let ipcRenderer = null;
try {
    if (typeof window !== 'undefined' && typeof window.require === 'function') {
        const electron = window.require('electron');
        ipcRenderer = electron ? electron.ipcRenderer : null;
    }
} catch (err) {
    ipcRenderer = null;
}

const esElectronFisico = Boolean(ipcRenderer);
const esAndroidNativo = Boolean(typeof window !== 'undefined' && window.IntinetNative);
const tieneMotorLocal = esElectronFisico || esAndroidNativo;

let servidorRemotoURL = localStorage.getItem('intinet_remote_url') || '';

function usarModoLocal() {
    return tieneMotorLocal && !servidorRemotoURL;
}

function obtenerBaseURL() {
    return servidorRemotoURL ? servidorRemotoURL.replace(/\/$/, '') : '';
}

async function peticionAPI(endpoint, method = 'GET', body = null, query = {}) {
    if (usarModoLocal()) {
        if (esElectronFisico && ipcRenderer) {
            return await ipcRenderer.invoke('api-call', { endpoint, method, body, query });
        }
        if (esAndroidNativo && window.IntinetNative) {
            const raw = window.IntinetNative.apiCall(
                endpoint,
                method,
                body ? JSON.stringify(body) : '{}',
                JSON.stringify(query || {})
            );
            return JSON.parse(raw || '{}');
        }
    }

    let url = `${obtenerBaseURL()}${endpoint}`;
    const qs = new URLSearchParams(query).toString();
    if (qs) {
        url += `?${qs}`;
    }

    const opts = { method, headers: {}, cache: 'no-store' };
    if (body) {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(body);
    }

    const res = await fetch(url, opts);
    return await res.json();
}

function convertirRutaArchivoUrl(rutaAbsoluta, versionExtra = '') {
    const normalizada = String(rutaAbsoluta || '').replace(/\\/g, '/');
    const conProtocolo = normalizada.startsWith('/') ? `file://${normalizada}` : `file:///${normalizada}`;
    const urlBase = encodeURI(conProtocolo).replace(/#/g, '%23');
    return versionExtra ? `${urlBase}?v=${versionExtra}` : urlBase;
}

// Referencias del DOM
const mainScrollContent = document.getElementById('main-scroll-content') || document.querySelector('.content');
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
const menuConectar = document.getElementById('menu-conectar');
const menuCerrarSesion = document.getElementById('menu-cerrar-sesion');

const modalConfig = document.getElementById('modal-config');
const btnGuardarCfg = document.getElementById('btn-guardar-cfg');
const btnCerrarCfg = document.getElementById('btn-cerrar-cfg');
const inLocalName = document.getElementById('cfg-localname');
const inPort = document.getElementById('cfg-port');

const modalConectar = document.getElementById('modal-conectar');
const btnEscanearRed = document.getElementById('btn-escanear-red');
const estadoRadar = document.getElementById('estado-radar');
const listaServidoresRed = document.getElementById('lista-servidores-red');
const inConnHost = document.getElementById('conn-host');
const inConnPort = document.getElementById('conn-port');
const btnConectarManual = document.getElementById('btn-conectar-manual');
const btnVolverLocal = document.getElementById('btn-volver-local');
const btnCerrarConectar = document.getElementById('btn-cerrar-conectar');

const modalLogin = document.getElementById('modal-login');
const inLoginUser = document.getElementById('login-user');
const inLoginPass = document.getElementById('login-pass');
const btnEntrar = document.getElementById('btn-entrar');
const btnRegistrar = document.getElementById('btn-registrar');

const modalGestion = document.getElementById('modal-gestion');
const listaGestion = document.getElementById('lista-gestion');
const btnCerrarGestion = document.getElementById('btn-cerrar-gestion');

const modalReproductor = document.getElementById('modal-reproductor');
const videoPlayer = document.getElementById('video-player');
const videoContainer = document.getElementById('video-container');
const playerUI = document.getElementById('player-ui');
const playerTopBar = document.getElementById('player-top-bar');
const playerControlsRow = document.getElementById('player-controls-row');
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
const btnAspectRatio = document.getElementById('btn-aspect-ratio');

const galeriaVideos = document.getElementById('galeria-videos');

if (progressContainer) {
    progressContainer.tabIndex = 0;
}

const ICONO_PLAY = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
const ICONO_PAUSA = '<svg viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>';

let usuarioActual = '';
let vistaCliente = false;
let intervaloProgreso = null;
let intervaloSincronizacion = null;
let ultimaVersionCatalogo = 0;
let nombreColeccionAbierta = null;

// Variables para recordar la serie seleccionada y la posición del scroll al entrar/salir
let ultimoIndiceSerieSeleccionada = -1;
let ultimoNombreSerieSeleccionada = null;
let ultimoScrollColecciones = 0;

let videoActualRuta = '';
let timerOcultarUI = null;
let controlesPlayerVisibles = true;

let ultimoToqueTiempo = 0;
let ultimoToqueX = 0;
let timerToqueSimple = null;
let ignorarMousePorToque = false;

let coleccionActual = null;
let indexVideoActual = -1;
let esVistoActual = false;
let bibliotecaGlobal = [];
const modosAjusteVideo = ['contain', 'cover', 'fill'];
let indiceAjusteActual = 0;
let ultimoElementoEnfocadoCat = null;

function esAdminReal() {
    return localStorage.getItem('intinet_rol') === 'host';
}

function esAdminVisual() {
    return esAdminReal() && usarModoLocal() && !vistaCliente;
}

window.onCarpetaAndroidAgregada = function () {
    if (btnAddFolder) {
        btnAddFolder.disabled = false;
        btnAddFolder.textContent = '+';
    }
    cargarCarpetas();
};

window.onPortadaAndroidAsignada = function () {
    cargarBiblioteca();
};

window.manejarTeclaMultimediaNativa = function (accion) {
    const repAbierto = modalReproductor && !modalReproductor.classList.contains('oculta');
    if (!repAbierto || !videoPlayer) return;

    if (accion === 'TOGGLE') {
        mostrarControlesOverlay();
        alternarPlayPausa();
    } else if (accion === 'PLAY') {
        mostrarControlesOverlay();
        if (videoPlayer.paused) videoPlayer.play().catch(() => {});
    } else if (accion === 'PAUSE') {
        mostrarControlesOverlay();
        if (!videoPlayer.paused) videoPlayer.pause();
    } else if (accion === 'NEXT') {
        if (btnNextVideo && btnNextVideo.style.visibility !== 'hidden') btnNextVideo.click();
    } else if (accion === 'PREV') {
        if (btnPrevVideo && btnPrevVideo.style.visibility !== 'hidden') btnPrevVideo.click();
    } else if (accion === 'FF') {
        videoPlayer.currentTime = Math.min(videoPlayer.duration || 0, videoPlayer.currentTime + 10);
    } else if (accion === 'RW') {
        videoPlayer.currentTime = Math.max(0, videoPlayer.currentTime - 10);
    }
};

function configurarMediaSession() {
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        try {
            navigator.mediaSession.setActionHandler('play', () => {
                if (videoPlayer && videoPlayer.paused) videoPlayer.play().catch(() => {});
            });
            navigator.mediaSession.setActionHandler('pause', () => {
                if (videoPlayer && !videoPlayer.paused) videoPlayer.pause();
            });
            navigator.mediaSession.setActionHandler('previoustrack', () => {
                if (btnPrevVideo && btnPrevVideo.style.visibility !== 'hidden') btnPrevVideo.click();
            });
            navigator.mediaSession.setActionHandler('nexttrack', () => {
                if (btnNextVideo && btnNextVideo.style.visibility !== 'hidden') btnNextVideo.click();
            });
            navigator.mediaSession.setActionHandler('seekbackward', () => {
                if (videoPlayer) videoPlayer.currentTime = Math.max(0, videoPlayer.currentTime - 10);
            });
            navigator.mediaSession.setActionHandler('seekforward', () => {
                if (videoPlayer) videoPlayer.currentTime = Math.min(videoPlayer.duration || 0, videoPlayer.currentTime + 10);
            });
        } catch (err) {}
    }
}

window.manejarBotonAtrasNativo = function () {
    if (modalReproductor && !modalReproductor.classList.contains('oculta')) {
        if (controlesPlayerVisibles) {
            ocultarControlesOverlay();
        } else if (btnCerrarReproductor) {
            btnCerrarReproductor.click();
        }
        return true;
    }
    if (modalConfig && !modalConfig.classList.contains('oculta')) {
        modalConfig.classList.add('oculta');
        return true;
    }
    if (modalConectar && !modalConectar.classList.contains('oculta')) {
        modalConectar.classList.add('oculta');
        return true;
    }
    if (modalGestion && !modalGestion.classList.contains('oculta')) {
        modalGestion.classList.add('oculta');
        return true;
    }
    if (sidebar && sidebar.classList.contains('abierto')) {
        toggleMenu(false);
        return true;
    }
    const btnVolver = document.getElementById('btn-volver');
    if (btnVolver) {
        btnVolver.click();
        return true;
    }
    return false;
};

// =========================================================================
//    SINCRONIZACIÓN EN VIVO DEL CATÁLOGO (SIN REINICIAR LA APP EN CLIENTES)
// =========================================================================
function iniciarMonitoreoCambiosCatalogo() {
    if (intervaloSincronizacion) clearInterval(intervaloSincronizacion);
    intervaloSincronizacion = setInterval(async () => {
        if (!usuarioActual) return;
        const repAbierto = modalReproductor && !modalReproductor.classList.contains('oculta');
        if (repAbierto) return;

        try {
            const ping = await peticionAPI('/api/ping', 'GET');
            if (ping && ping.catalogVersion) {
                if (ultimaVersionCatalogo !== 0 && ping.catalogVersion !== ultimaVersionCatalogo) {
                    ultimaVersionCatalogo = ping.catalogVersion;
                    await refrescarCatalogoEnVivo();
                } else if (ultimaVersionCatalogo === 0) {
                    ultimaVersionCatalogo = ping.catalogVersion;
                }
            }
        } catch (err) {}
    }, 3000);
}

async function refrescarCatalogoEnVivo() {
    let tituloEnfocado = null;
    if (document.activeElement && document.activeElement.classList.contains('video-card')) {
        const titEl = document.activeElement.querySelector('.video-titulo');
        if (titEl) tituloEnfocado = titEl.textContent;
    }

    await cargarCarpetas(true);

    if (tituloEnfocado && galeriaVideos) {
        const tarjetas = Array.from(galeriaVideos.querySelectorAll('.video-card'));
        const encontrada = tarjetas.find((c) => {
            const t = c.querySelector('.video-titulo');
            return t && t.textContent === tituloEnfocado;
        });
        if (encontrada) {
            encontrada.focus({ preventScroll: true });
        }
    }
}

function actualizarEstadoVisualServidor(running, configExtra = {}) {
    const infoRed = document.getElementById('info-red-activa');
    if (!estadoServidor) return;

    if (running) {
        estadoServidor.textContent = 'Encendido';
        estadoServidor.style.color = '#4caf50';
        if (btnToggleServer) btnToggleServer.classList.add('activo');
        if (infoRed) {
            const p = configExtra.port || (inPort ? inPort.value : '');
            const ip = configExtra.localIP || '127.0.0.1';
            const n = String(configExtra.localName || (inLocalName ? inLocalName.value : '') || '').trim().toLowerCase();
            infoRed.innerHTML = n ? `${n} &nbsp;|&nbsp; http://${ip}:${p}` : `http://${ip}:${p}`;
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
    if (sidebarUser) {
        sidebarUser.textContent = usuarioActual || 'Invitado';
    }

    if (badgeRemoto) {
        if (servidorRemotoURL) {
            badgeRemoto.textContent = `Conectado: ${servidorRemotoURL}`;
            badgeRemoto.classList.remove('oculta');
        } else {
            badgeRemoto.classList.add('oculta');
        }
    }

    const liVista = document.getElementById('li-menu-vista');
    if (esAdminReal() && usarModoLocal()) {
        if (liVista) liVista.style.display = 'block';
        if (menuVista) menuVista.innerHTML = vistaCliente ? '👁️ Modo: Cliente' : '👁️ Modo: Server';
    } else {
        if (liVista) liVista.style.display = 'none';
        vistaCliente = true;
    }

    const adVis = esAdminVisual();
    if (seccionCarpetas) {
        seccionCarpetas.style.display = adVis ? 'block' : 'none';
    }
    if (btnAddFolder) {
        btnAddFolder.style.display = adVis ? 'flex' : 'none';
    }
    if (btnManageVisibility) {
        btnManageVisibility.style.display = adVis ? 'flex' : 'none';
    }

    const liAjustes = document.getElementById('li-menu-ajustes');
    const liAccesos = document.getElementById('li-menu-accesos');
    if (liAjustes) {
        liAjustes.style.display = (esAdminReal() && usarModoLocal()) ? 'block' : 'none';
    }
    if (liAccesos) {
        liAccesos.style.display = (esAdminReal() && usarModoLocal()) ? 'block' : 'none';
    }

    if (btnVolverLocal) {
        if (tieneMotorLocal && servidorRemotoURL) {
            btnVolverLocal.classList.remove('oculta');
        } else {
            btnVolverLocal.classList.add('oculta');
        }
    }
}

// =========================================================
//    AJUSTES DE RED (EXCLUSIVO PARA HOSTEAR EL SERVIDOR)
// =========================================================
if (btnToggleServer) {
    btnToggleServer.addEventListener('click', async () => {
        if (!esAdminReal()) {
            alert('El modo local sin contraseña no puede ser servidor.');
            return;
        }
        btnToggleServer.disabled = true;
        const nombreLimpio = inLocalName ? inLocalName.value.toLowerCase().replace(/[^a-z0-9-]/g, '') : '';
        if (inLocalName) inLocalName.value = nombreLimpio;

        await peticionAPI('/api/config', 'POST', {
            localName: nombreLimpio,
            port: inPort ? inPort.value : ''
        });

        const res = await peticionAPI('/api/server/toggle', 'POST');
        btnToggleServer.disabled = false;

        if (res && !res.success && res.message) {
            alert(res.message);
        }
        if (res) {
            actualizarEstadoVisualServidor(res.running, res);
        }
    });
}

async function abrirModalConfig() {
    if (!esAdminReal()) return;
    const config = await peticionAPI('/api/config', 'GET');
    if (config) {
        const net = config.network || {};
        actualizarEstadoVisualServidor(config.serverRunning, {
            port: net.port,
            localIP: config.localIP,
            localName: net.localName
        });
        if (inLocalName) inLocalName.value = net.localName || '';
        if (inPort) inPort.value = net.port || '';
    }
    if (modalConfig) modalConfig.classList.remove('oculta');
}

if (btnCerrarCfg) {
    btnCerrarCfg.addEventListener('click', () => {
        if (modalConfig) modalConfig.classList.add('oculta');
    });
}

if (btnGuardarCfg) {
    btnGuardarCfg.addEventListener('click', async () => {
        const nombreLimpio = inLocalName ? inLocalName.value.toLowerCase().replace(/[^a-z0-9-]/g, '') : '';
        if (inLocalName) inLocalName.value = nombreLimpio;
        await peticionAPI('/api/config', 'POST', {
            localName: nombreLimpio,
            port: inPort ? inPort.value : ''
        });
        if (modalConfig) modalConfig.classList.add('oculta');
    });
}

// =========================================================
//    CONECTAR A SERVIDOR (ESCANEAR WI-FI / DOMINIO / IP)
// =========================================================
async function verificarPingServidor(urlBase, timeout = 2200) {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeout);
    try {
        const res = await fetch(`${urlBase}/api/ping`, { signal: controller.signal, cache: 'no-store' });
        clearTimeout(id);
        if (res.ok) {
            const data = await res.json();
            if (data && data.intinet) {
                return { ...data, url: urlBase };
            }
        }
    } catch (err) {
        clearTimeout(id);
    }
    return null;
}

async function buscarServidorUDP(nombreFiltro = '') {
    try {
        if (esElectronFisico && ipcRenderer) {
            return await ipcRenderer.invoke('api-call', {
                endpoint: '/api/radar/scan',
                method: 'GET',
                query: { nombre: nombreFiltro }
            });
        }
        if (esAndroidNativo && window.IntinetNative && typeof window.IntinetNative.buscarUDP === 'function') {
            const raw = window.IntinetNative.buscarUDP(nombreFiltro);
            return raw ? JSON.parse(raw) : [];
        }
    } catch (err) {
        return [];
    }
    return [];
}

function dibujarServidoresEncontrados(lista) {
    if (!listaServidoresRed) return;
    listaServidoresRed.innerHTML = '';

    if (!lista || lista.length === 0) {
        listaServidoresRed.innerHTML = '<div style="color:#777; font-size:0.85rem; text-align:center; padding:8px;">No se detectaron servidores activos en Wi-Fi.</div>';
        return;
    }

    lista.forEach((srv) => {
        const urlFinal = srv.url || `http://${srv.ip}:${srv.port}`;
        const btn = document.createElement('button');
        btn.className = 'servidor-card';
        btn.innerHTML = `
            <div>
                <div style="font-weight:bold; color:#4caf50; font-size:1.05rem;">🟢 ${srv.localName || 'intinet'}</div>
                <div style="font-family:monospace; font-size:0.82rem; color:#aaa;">${urlFinal}</div>
            </div>
            <span style="font-size:1.2rem;">➔</span>
        `;
        btn.addEventListener('click', () => establecerConexionRemota(urlFinal));
        listaServidoresRed.appendChild(btn);
    });
}

async function escanearServidoresRed() {
    if (estadoRadar) estadoRadar.classList.remove('oculta');
    if (btnEscanearRed) btnEscanearRed.disabled = true;
    const encontrados = await buscarServidorUDP('');
    if (estadoRadar) estadoRadar.classList.add('oculta');
    if (btnEscanearRed) btnEscanearRed.disabled = false;
    dibujarServidoresEncontrados(encontrados);
}

function establecerConexionRemota(urlFinal) {
    localStorage.setItem('intinet_remote_url', urlFinal);
    servidorRemotoURL = urlFinal;
    ultimaVersionCatalogo = 0;
    nombreColeccionAbierta = null;
    ultimoIndiceSerieSeleccionada = -1;
    ultimoNombreSerieSeleccionada = null;
    ultimoScrollColecciones = 0;
    vistaCliente = true;
    if (modalConectar) modalConectar.classList.add('oculta');

    localStorage.removeItem('intinet_user');
    localStorage.removeItem('intinet_rol');
    usuarioActual = '';
    actualizarUI();
    if (modalLogin) modalLogin.classList.remove('oculta');
}

if (menuConectar) {
    menuConectar.addEventListener('click', () => {
        toggleMenu(false);
        if (modalConectar) modalConectar.classList.remove('oculta');
        escanearServidoresRed();
    });
}

if (btnEscanearRed) {
    btnEscanearRed.addEventListener('click', escanearServidoresRed);
}

if (btnCerrarConectar) {
    btnCerrarConectar.addEventListener('click', () => {
        if (modalConectar) modalConectar.classList.add('oculta');
    });
}

if (btnVolverLocal) {
    btnVolverLocal.addEventListener('click', () => {
        localStorage.removeItem('intinet_remote_url');
        servidorRemotoURL = '';
        ultimaVersionCatalogo = 0;
        nombreColeccionAbierta = null;
        ultimoIndiceSerieSeleccionada = -1;
        ultimoNombreSerieSeleccionada = null;
        ultimoScrollColecciones = 0;
        if (modalConectar) modalConectar.classList.add('oculta');
        iniciarApp();
    });
}

if (btnConectarManual) {
    btnConectarManual.addEventListener('click', async () => {
        const host = inConnHost ? inConnHost.value.trim().toLowerCase() : '';
        const port = inConnPort ? inConnPort.value.trim() : '';
        if (!host) {
            alert('Escribe el nombre del servidor, la IP o el Dominio.');
            return;
        }

        btnConectarManual.textContent = 'Conectando...';
        btnConectarManual.disabled = true;

        if (!host.includes('.') && !host.includes(':')) {
            const porNombre = await buscarServidorUDP(host);
            if (porNombre && porNombre.length > 0) {
                const s = porNombre[0];
                btnConectarManual.textContent = 'Conectar';
                btnConectarManual.disabled = false;
                establecerConexionRemota(s.url || `http://${s.ip}:${s.port}`);
                return;
            }
            if (port) {
                const srvLocal = await verificarPingServidor(`http://${host}.local:${port}`, 2500);
                if (srvLocal) {
                    btnConectarManual.textContent = 'Conectar';
                    btnConectarManual.disabled = false;
                    establecerConexionRemota(srvLocal.url);
                    return;
                }
            }
        }

        const tieneProtocolo = /^https?:\/\//.test(host);
        const limpio = host.replace(/^https?:\/\//, '').replace(/\/$/, '');
        const candidatos = [];

        if (port && !limpio.includes(':')) {
            candidatos.push(`http://${limpio}:${port}`);
            candidatos.push(`https://${limpio}:${port}`);
        } else if (tieneProtocolo) {
            candidatos.push(host.replace(/\/$/, ''));
        } else {
            candidatos.push(`https://${limpio}`);
            candidatos.push(`http://${limpio}`);
        }

        for (const urlPrueba of candidatos) {
            const vivo = await verificarPingServidor(urlPrueba, 3500);
            if (vivo) {
                btnConectarManual.textContent = 'Conectar';
                btnConectarManual.disabled = false;
                establecerConexionRemota(vivo.url);
                return;
            }
        }

        btnConectarManual.textContent = 'Conectar';
        btnConectarManual.disabled = false;
        alert(`No se encontró un servidor Intinet activo en "${host}".`);
    });
}

if (menuVista) {
    menuVista.addEventListener('click', () => {
        vistaCliente = !vistaCliente;
        toggleMenu(false);
        actualizarUI();
        cargarCarpetas();
    });
}

async function iniciarApp() {
    try {
        configurarMediaSession();
        if (usarModoLocal()) {
            const config = await peticionAPI('/api/config', 'GET');
            if (config) {
                const net = config.network || {};
                if (config.catalogVersion) ultimaVersionCatalogo = config.catalogVersion;
                actualizarEstadoVisualServidor(config.serverRunning, {
                    port: net.port,
                    localIP: config.localIP,
                    localName: net.localName
                });
                if (inLocalName) inLocalName.value = net.localName || '';
                if (inPort) inPort.value = net.port || '';
            }
        }

        usuarioActual = localStorage.getItem('intinet_user') || '';

        if (!usuarioActual) {
            if (modalLogin) modalLogin.classList.remove('oculta');
            if (listaCarpetas) listaCarpetas.innerHTML = '<p style="color:#aaa;">Inicia sesión para ver tu contenido.</p>';
        } else {
            vistaCliente = !esAdminReal() || !usarModoLocal();
            cargarCarpetas();
        }
        actualizarUI();
        iniciarMonitoreoCambiosCatalogo();
    } catch (error) {
        if (estadoServidor) estadoServidor.textContent = 'Apagado';
        if (listaCarpetas) listaCarpetas.innerHTML = '<p style="color:#f44336;">Error de conexión.</p>';
    }
}

function toggleMenu(abrir) {
    if (!sidebar || !sidebarOverlay) return;
    if (abrir) {
        if (document.activeElement && document.activeElement !== document.body) {
            ultimoElementoEnfocadoCat = document.activeElement;
        }
        sidebar.classList.add('abierto');
        sidebarOverlay.classList.add('abierto');
        setTimeout(() => {
            const primerBtn = sidebar.querySelector('.sidebar-menu button');
            if (primerBtn) primerBtn.focus();
        }, 50);
    } else {
        sidebar.classList.remove('abierto');
        sidebarOverlay.classList.remove('abierto');
        if (ultimoElementoEnfocadoCat && document.body.contains(ultimoElementoEnfocadoCat)) {
            ultimoElementoEnfocadoCat.focus({ preventScroll: true });
        }
    }
}

if (btnAbrirMenu) btnAbrirMenu.addEventListener('click', () => toggleMenu(true));
if (btnCerrarMenu) btnCerrarMenu.addEventListener('click', () => toggleMenu(false));
if (sidebarOverlay) sidebarOverlay.addEventListener('click', () => toggleMenu(false));
if (menuInicio) menuInicio.addEventListener('click', () => toggleMenu(false));
if (menuAjustes) menuAjustes.addEventListener('click', () => { toggleMenu(false); abrirModalConfig(); });
if (menuAccesos) menuAccesos.addEventListener('click', () => { toggleMenu(false); abrirModalGestion(); });

if (menuCerrarSesion) {
    menuCerrarSesion.addEventListener('click', () => {
        localStorage.removeItem('intinet_user');
        localStorage.removeItem('intinet_rol');
        usuarioActual = '';
        nombreColeccionAbierta = null;
        ultimoIndiceSerieSeleccionada = -1;
        ultimoNombreSerieSeleccionada = null;
        ultimoScrollColecciones = 0;
        vistaCliente = true;
        if (listaCarpetas) listaCarpetas.innerHTML = '<p style="color:#aaa;">Inicia sesión para ver tu contenido.</p>';
        if (galeriaVideos) galeriaVideos.innerHTML = '';
        toggleMenu(false);
        actualizarUI();
        if (modalLogin) modalLogin.classList.remove('oculta');
    });
}

if (btnEntrar) {
    btnEntrar.addEventListener('click', async () => {
        const usuario = inLoginUser ? inLoginUser.value.trim() : '';
        const password = inLoginPass ? inLoginPass.value.trim() : '';
        if (!usuario) {
            alert('Escribe un nombre de usuario.');
            return;
        }

        try {
            const data = await peticionAPI('/api/login', 'POST', { usuario, password });
            if (data && data.success) {
                usuarioActual = data.usuarioFinal;
                localStorage.setItem('intinet_user', usuarioActual);
                localStorage.setItem('intinet_rol', data.rol);
                vistaCliente = (data.rol !== 'host') || !usarModoLocal();
                if (modalLogin) modalLogin.classList.add('oculta');
                actualizarUI();
                cargarCarpetas();
            } else if (data && data.message) {
                alert(data.message);
            }
        } catch (err) {
            alert('Error al intentar iniciar sesión.');
        }
    });
}

if (btnRegistrar) {
    btnRegistrar.addEventListener('click', async () => {
        const usuario = inLoginUser ? inLoginUser.value.trim() : '';
        const password = inLoginPass ? inLoginPass.value.trim() : '';
        if (!usuario) {
            alert('Escribe un nombre de usuario.');
            return;
        }
        try {
            const data = await peticionAPI('/api/registro', 'POST', { usuario, password });
            if (data && data.success) {
                alert(!password
                    ? 'Registrado en Modo Local (Sin funciones de servidor). Dale a "Entrar".'
                    : '¡Registrado con éxito! Dale a "Entrar".'
                );
            } else if (data && data.message) {
                alert(data.message);
            }
        } catch (err) {
            alert('Error al registrar usuario.');
        }
    });
}

if (btnManageVisibility) btnManageVisibility.addEventListener('click', abrirModalGestion);
if (btnCerrarGestion) {
    btnCerrarGestion.addEventListener('click', () => {
        if (modalGestion) modalGestion.classList.add('oculta');
    });
}

function abrirModalGestion() {
    if (modalGestion) modalGestion.classList.remove('oculta');
    cargarListasGestion();
}

async function cargarListasGestion() {
    if (!listaGestion) return;
    try {
        const visibilidad = await peticionAPI('/api/visibilidad', 'GET');
        listaGestion.innerHTML = '';
        if (!visibilidad || Object.keys(visibilidad).length === 0) {
            listaGestion.innerHTML = '<p style="color:#aaa;">No hay contenido protegido.</p>';
            return;
        }

        for (const [serie, data] of Object.entries(visibilidad)) {
            if (!data || data.estado === 'normal') continue;
            const div = document.createElement('div');
            div.className = 'gestion-item';
            const serieEscapada = serie.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            const inputId = serie.replace(/[^a-zA-Z0-9]/g, '');

            if (data.estado === 'restringido') {
                div.style.borderLeft = '4px solid #ff9800';
                const listaPerm = Array.isArray(data.permitidos) ? data.permitidos : [];
                const tags = listaPerm.map((u) => `<div class="tag-usuario">${u} <span onclick="modificarPermiso('${serieEscapada}', '${u}')">✖</span></div>`).join('');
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
    } catch (err) {
        console.log(err);
    }
}

window.modificarPermiso = async (serie, usuario) => {
    await peticionAPI('/api/visibilidad', 'POST', { serie, accion: 'permitir', usuarioPermitido: usuario });
    cargarListasGestion();
    cargarBiblioteca();
};

window.agregarPermiso = async (serie, inputId) => {
    const el = document.getElementById(`in-user-${inputId}`);
    const usuario = el ? el.value.trim() : '';
    if (usuario) {
        await window.modificarPermiso(serie, usuario);
    }
};

window.quitarRestriccion = async (serie, accionEnviada) => {
    await peticionAPI('/api/visibilidad', 'POST', { serie, accion: accionEnviada });
    cargarListasGestion();
    cargarCarpetas();
};

if (btnAddFolder) {
    btnAddFolder.addEventListener('click', async () => {
        btnAddFolder.disabled = true;
        btnAddFolder.textContent = '⌛';
        if (esAndroidNativo && usarModoLocal() && window.IntinetNative) {
            window.IntinetNative.seleccionarCarpetaAndroid();
            setTimeout(() => {
                btnAddFolder.disabled = false;
                btnAddFolder.textContent = '+';
            }, 2500);
            return;
        }
        const res = await peticionAPI('/api/seleccionar-carpeta', 'GET');
        if (res && res.success) {
            cargarCarpetas();
        }
        btnAddFolder.disabled = false;
        btnAddFolder.textContent = '+';
    });
}

async function cargarCarpetas(esAutoRefresco = false) {
    if (!listaCarpetas) return;
    try {
        // Siempre se envía usuarioActual: el Host mantiene acceso total a sus archivos privados también en Modo Cliente
        const carpetas = await peticionAPI('/api/carpetas', 'GET', null, { usuario: usuarioActual });
        if (!Array.isArray(carpetas) || carpetas.length === 0) {
            listaCarpetas.innerHTML = '<p style="color:#aaa;">No hay carpetas visibles.</p>';
        } else {
            listaCarpetas.innerHTML = '';
            carpetas.forEach((carpeta) => {
                const div = document.createElement('div');
                div.className = 'carpeta-item';
                div.style.justifyContent = 'space-between';

                let iconoEstado = '';
                if (esAdminVisual()) {
                    if (carpeta.estadoVisual === 'privado') iconoEstado = '🕵️‍♂️ ';
                    if (carpeta.estadoVisual === 'restringido') iconoEstado = '🔒 ';
                }

                const btnRestClase = carpeta.estadoVisual === 'restringido' ? 'activo-restringido' : '';
                const btnPrivClase = carpeta.estadoVisual === 'privado' ? 'activo-privado' : '';

                const extraBotones = esAdminVisual() ? `
                    <div class="botones-admin-iconos" style="margin:0;">
                        <button class="btn-icono btn-restringir-carpeta ${btnRestClase}" title="Restringir" style="padding: 4px 8px;">🔒</button>
                        <button class="btn-icono btn-privar-carpeta ${btnPrivClase}" title="Privado" style="padding: 4px 8px;">🕵️‍♂️</button>
                        <button class="btn-eliminar btn-circulo-rojo" style="margin-left:10px; width:28px; height:28px; font-size:1.2rem;">-</button>
                    </div>` : '';

                div.innerHTML = `<div style="display:flex; align-items:center;"><span>${iconoEstado}📁</span> <span style="margin-left:8px; word-break: break-all;">${carpeta.nombre || carpeta.ruta}</span></div>${extraBotones}`;

                if (esAdminVisual()) {
                    const btnDel = div.querySelector('.btn-eliminar');
                    const btnRest = div.querySelector('.btn-restringir-carpeta');
                    const btnPriv = div.querySelector('.btn-privar-carpeta');

                    if (btnDel) {
                        btnDel.addEventListener('click', async () => {
                            if (confirm('¿Quitar carpeta?')) {
                                await peticionAPI('/api/carpetas', 'DELETE', { ruta: carpeta.ruta });
                                cargarCarpetas();
                            }
                        });
                    }
                    if (btnRest) {
                        btnRest.addEventListener('click', async () => {
                            await peticionAPI('/api/visibilidad', 'POST', { serie: carpeta.ruta, accion: 'restringir' });
                            cargarCarpetas();
                        });
                    }
                    if (btnPriv) {
                        btnPriv.addEventListener('click', async () => {
                            await peticionAPI('/api/visibilidad', 'POST', { serie: carpeta.ruta, accion: 'privar' });
                            cargarCarpetas();
                        });
                    }
                }
                listaCarpetas.appendChild(div);
            });
        }
        await cargarBiblioteca(esAutoRefresco);
    } catch (err) {
        console.log(err);
    }
}

async function cargarBiblioteca(esAutoRefresco = false) {
    try {
        // Siempre se envía usuarioActual: el Host mantiene acceso total a todo su catálogo incluso en Modo Cliente
        const data = await peticionAPI('/api/biblioteca', 'GET', null, { usuario: usuarioActual });
        bibliotecaGlobal = Array.isArray(data) ? data : [];

        if (esAutoRefresco && nombreColeccionAbierta) {
            const idx = bibliotecaGlobal.findIndex((c) => c.nombre === nombreColeccionAbierta);
            if (idx !== -1) {
                dibujarEpisodios(idx, true);
                return;
            }
        }
        dibujarColecciones(esAutoRefresco);
    } catch (err) {
        console.log('Error cargando biblioteca', err);
    }
}

function obtenerUrlPortada(portadaValor, versionPortada = '') {
    if (!portadaValor) return null;
    const vTag = versionPortada || ultimaVersionCatalogo || Date.now();
    if (esElectronFisico && usarModoLocal()) {
        return convertirRutaArchivoUrl(portadaValor, vTag);
    }
    if (esAndroidNativo && usarModoLocal() && window.IntinetNative && typeof window.IntinetNative.obtenerUrlMediaLocal === 'function') {
        return window.IntinetNative.obtenerUrlMediaLocal(portadaValor);
    }
    const base = obtenerBaseURL();
    return `${base}/api/media?ruta=${encodeURIComponent(portadaValor)}&v=${vTag}`;
}

function asegurarVisibilidadScroll(elemento) {
    if (!elemento) return;
    try {
        elemento.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });

        const cont = mainScrollContent || document.querySelector('.content');
        if (cont && cont.contains(elemento)) {
            const rectCont = cont.getBoundingClientRect();
            const rectEl = elemento.getBoundingClientRect();
            const centroCont = rectCont.top + (rectCont.height / 2);
            const centroEl = rectEl.top + (rectEl.height / 2);
            const diferencia = centroEl - centroCont;

            if (Math.abs(diferencia) > 40) {
                cont.scrollTop += diferencia;
            }
        }
    } catch (err) {}
}

function dibujarColecciones(mantenerPosicionSerie = false) {
    if (!galeriaVideos) return;
    nombreColeccionAbierta = null;

    if (bibliotecaGlobal.length === 0) {
        galeriaVideos.innerHTML = '<p style="color:#aaa;">No hay videos visibles.</p>';
        return;
    }

    galeriaVideos.innerHTML = '';
    const fragment = document.createDocumentFragment();

    bibliotecaGlobal.forEach((coleccion, index) => {
        const tarjeta = document.createElement('div');
        tarjeta.className = 'video-card';
        tarjeta.tabIndex = 0;

        const urlPortada = obtenerUrlPortada(coleccion.portada, coleccion.portadaVersion);
        const imagenHtml = urlPortada ? `<img src="${urlPortada}" loading="lazy" class="portada-img">` : '<span style="font-size: 4rem; opacity: 0.3;">📁</span>';

        let candadoOverlay = '';
        if (esAdminVisual()) {
            if (coleccion.estadoVisual === 'privado') candadoOverlay = '<div class="candado-overlay" style="background: rgba(229, 9, 20, 0.8);">🕵️‍♂️</div>';
            else if (coleccion.estadoVisual === 'restringido') candadoOverlay = '<div class="candado-overlay">🔒</div>';
        }

        const btnRestClase = coleccion.estadoVisual === 'restringido' ? 'activo-restringido' : '';
        const btnPrivClase = coleccion.estadoVisual === 'privado' ? 'activo-privado' : '';
        const botonesAdmin = esAdminVisual() ? `<div class="botones-admin-iconos" style="margin-top: 10px;">
                 <button class="btn-icono btn-portada" title="Portada">🖼️</button>
                 <button class="btn-icono btn-restringir ${btnRestClase}" title="Restringir/Whitelist">🔒</button>
                 <button class="btn-icono btn-privar ${btnPrivClase}" title="Privado (Solo Host)">🕵️‍♂️</button></div>` : '';

        tarjeta.innerHTML = `
            <div class="portada-contenedor">${imagenHtml}${candadoOverlay}<div class="portada-gradiente"></div></div>
            <div class="info-tarjeta">
                <div><div class="video-titulo">${coleccion.nombre}</div><div style="font-size: 0.85rem; color: #888;">${coleccion.videos.length} eps</div></div>
                ${botonesAdmin}
            </div>`;

        tarjeta.addEventListener('focus', () => {
            ultimoIndiceSerieSeleccionada = index;
            ultimoNombreSerieSeleccionada = coleccion.nombre;
            asegurarVisibilidadScroll(tarjeta);
        });

        tarjeta.addEventListener('click', (e) => {
            if (e.target && e.target.tagName !== 'BUTTON') {
                dibujarEpisodios(index);
            }
        });
        tarjeta.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && e.target === tarjeta) {
                e.preventDefault();
                dibujarEpisodios(index);
            }
        });

        if (esAdminVisual()) {
            const btnP = tarjeta.querySelector('.btn-portada');
            const btnR = tarjeta.querySelector('.btn-restringir');
            const btnPr = tarjeta.querySelector('.btn-privar');

            if (btnP) {
                btnP.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    if (esAndroidNativo && usarModoLocal() && window.IntinetNative) {
                        window.IntinetNative.seleccionarPortadaAndroid(coleccion.nombre);
                        return;
                    }
                    const res = await peticionAPI('/api/asignar-portada', 'POST', { nombreColeccion: coleccion.nombre, rutaRaiz: coleccion.rutaRaiz });
                    if (res && res.success) cargarBiblioteca(true);
                });
            }
            if (btnR) {
                btnR.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    await peticionAPI('/api/visibilidad', 'POST', { serie: coleccion.nombre, accion: 'restringir' });
                    cargarBiblioteca(true);
                });
            }
            if (btnPr) {
                btnPr.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    await peticionAPI('/api/visibilidad', 'POST', { serie: coleccion.nombre, accion: 'privar' });
                    cargarBiblioteca(true);
                });
            }
        }
        fragment.appendChild(tarjeta);
    });

    galeriaVideos.appendChild(fragment);

    if (mantenerPosicionSerie) {
        const cont = mainScrollContent || document.querySelector('.content');
        if (cont && ultimoScrollColecciones > 0) {
            cont.scrollTop = ultimoScrollColecciones;
        }

        setTimeout(() => {
            const tarjetas = Array.from(galeriaVideos.querySelectorAll('.video-card'));
            let tarjetaObjetivo = null;

            if (ultimoNombreSerieSeleccionada) {
                const idxPorNombre = bibliotecaGlobal.findIndex((c) => c.nombre === ultimoNombreSerieSeleccionada);
                if (idxPorNombre !== -1 && tarjetas[idxPorNombre]) {
                    tarjetaObjetivo = tarjetas[idxPorNombre];
                }
            }
            if (!tarjetaObjetivo && ultimoIndiceSerieSeleccionada >= 0 && tarjetas[ultimoIndiceSerieSeleccionada]) {
                tarjetaObjetivo = tarjetas[ultimoIndiceSerieSeleccionada];
            }

            if (tarjetaObjetivo) {
                tarjetaObjetivo.focus({ preventScroll: true });
                asegurarVisibilidadScroll(tarjetaObjetivo);
            }
        }, 30);
    }
}

function dibujarEpisodios(index, conservarScroll = false, indiceFocoManual = null) {
    if (!galeriaVideos) return;
    const col = bibliotecaGlobal[index];
    if (!col) return;

    if (!conservarScroll) {
        ultimoIndiceSerieSeleccionada = index;
        ultimoNombreSerieSeleccionada = col.nombre;
        const cont = mainScrollContent || document.querySelector('.content');
        if (cont && !nombreColeccionAbierta) {
            ultimoScrollColecciones = cont.scrollTop;
        }
    }

    nombreColeccionAbierta = col.nombre;
    const base = obtenerBaseURL();
    if (!conservarScroll && mainScrollContent) {
        mainScrollContent.scrollTop = 0;
    }

    galeriaVideos.innerHTML = `<div style="grid-column: 1 / -1; margin-bottom: 15px; display: flex; align-items: center; gap: 15px;"><button id="btn-volver" style="background:#444; padding:8px 16px; border:none; color:white; cursor:pointer; border-radius:5px; font-weight:bold;">⬅ Volver</button><h3 style="margin: 0; color: #007acc;">${col.nombre}</h3></div>`;
    const btnVolver = document.getElementById('btn-volver');
    if (btnVolver) {
        btnVolver.addEventListener('click', () => dibujarColecciones(true));
    }

    const fragment = document.createDocumentFragment();
    let urlBaseMiniaturaAndroid = '';
    if (esAndroidNativo && usarModoLocal() && window.IntinetNative && typeof window.IntinetNative.obtenerUrlMiniaturaLocal === 'function') {
        urlBaseMiniaturaAndroid = window.IntinetNative.obtenerUrlMiniaturaLocal('__ID__');
    }

    col.videos.forEach((v, vIndex) => {
        const tarjeta = document.createElement('div');
        tarjeta.className = 'video-card';
        tarjeta.tabIndex = 0;

        tarjeta.innerHTML = `
            <div id="thumb-ep-${vIndex}" style="height: 120px; background: #222; display: flex; align-items: center; justify-content: center; border-radius: 5px; margin-bottom: 10px; overflow: hidden; position: relative;">
                <img id="img-ep-${vIndex}" loading="lazy" style="width: 100%; height: 100%; object-fit: cover; position: absolute; top: 0; left: 0;" onerror="this.style.display='none';">
            </div>
            <div class="video-titulo" style="font-size: 0.85rem;">${v.nombre}</div>
        `;

        tarjeta.addEventListener('focus', () => asegurarVisibilidadScroll(tarjeta));

        const imgEl = tarjeta.querySelector(`#img-ep-${vIndex}`);
        if (imgEl) {
            if (esElectronFisico && usarModoLocal()) {
                peticionAPI('/api/miniatura', 'GET', null, { ruta: v.rutaAbsoluta }).then((res) => {
                    if (res && res.success) imgEl.src = convertirRutaArchivoUrl(res.ruta);
                    else imgEl.style.display = 'none';
                });
            } else if (urlBaseMiniaturaAndroid) {
                imgEl.src = urlBaseMiniaturaAndroid.replace('__ID__', encodeURIComponent(v.rutaAbsoluta));
            } else {
                imgEl.src = `${base}/api/miniatura?ruta=${encodeURIComponent(v.rutaAbsoluta)}`;
            }
        }

        const abrirEp = () => {
            coleccionActual = col;
            indexVideoActual = vIndex;
            iniciarReproduccion(v.rutaAbsoluta, v.nombre);
        };
        tarjeta.addEventListener('click', abrirEp);
        tarjeta.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                abrirEp();
            }
        });
        fragment.appendChild(tarjeta);
    });

    galeriaVideos.appendChild(fragment);

    setTimeout(async () => {
        const tarjetas = galeriaVideos ? Array.from(galeriaVideos.querySelectorAll('.video-card')) : [];
        if (tarjetas.length === 0) return;

        try {
            const estados = await Promise.all(
                col.videos.map((v) =>
                    peticionAPI('/api/progreso', 'GET', null, { usuario: usuarioActual, rutaVideo: v.rutaAbsoluta })
                        .catch(() => ({ tiempo: 0, visto: false }))
                )
            );

            if (nombreColeccionAbierta !== col.nombre) return;

            let primerNoVistoIndex = -1;
            estados.forEach((data, vIndex) => {
                const visto = Boolean(data && data.visto);
                if (visto) {
                    const thumbEl = document.getElementById(`thumb-ep-${vIndex}`);
                    if (thumbEl) thumbEl.classList.add('episodio-visto');
                } else if (primerNoVistoIndex === -1) {
                    primerNoVistoIndex = vIndex;
                }
            });

            if (conservarScroll && indiceFocoManual === null) return;

            let indiceObjetivo = 0;
            if (typeof indiceFocoManual === 'number' && indiceFocoManual >= 0 && indiceFocoManual < tarjetas.length) {
                indiceObjetivo = indiceFocoManual;
            } else if (primerNoVistoIndex !== -1) {
                indiceObjetivo = primerNoVistoIndex;
            } else {
                indiceObjetivo = 0;
            }

            const tarjetaObjetivo = tarjetas[indiceObjetivo] || tarjetas[0];
            if (tarjetaObjetivo) {
                tarjetaObjetivo.focus({ preventScroll: true });
                asegurarVisibilidadScroll(tarjetaObjetivo);
            }
        } catch (err) {
            if (!conservarScroll && tarjetas[0]) {
                tarjetas[0].focus({ preventScroll: true });
            }
        }
    }, 30);
}

// =========================================================================
//    NAVEGACIÓN ESPACIAL PARA CHROMECAST / ANDROID TV + REPRODUCTOR
// =========================================================================
function obtenerContextoActivo() {
    if (modalReproductor && !modalReproductor.classList.contains('oculta')) return modalReproductor;
    if (modalLogin && !modalLogin.classList.contains('oculta')) return modalLogin;
    if (modalConectar && !modalConectar.classList.contains('oculta')) return modalConectar;
    if (modalConfig && !modalConfig.classList.contains('oculta')) return modalConfig;
    if (modalGestion && !modalGestion.classList.contains('oculta')) return modalGestion;
    if (sidebar && sidebar.classList.contains('abierto')) return sidebar;
    return document.body;
}

function obtenerElementosEnfocables() {
    const contenedor = obtenerContextoActivo();
    const nodos = Array.from(contenedor.querySelectorAll('button, input, .video-card, #progress-container, [tabindex="0"]'));
    return nodos.filter((el) => {
        if (el.disabled) return false;
        if (contenedor === document.body && sidebar && sidebar.contains(el)) return false;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
        return el.offsetWidth > 0 && el.offsetHeight > 0;
    });
}

function moverFocoEspacial(direccion) {
    const contexto = obtenerContextoActivo();

    if (contexto === sidebar && direccion === 'ArrowRight') {
        toggleMenu(false);
        return true;
    }

    const lista = obtenerElementosEnfocables();
    if (lista.length === 0) return false;

    const actual = document.activeElement;
    if (!actual || !lista.includes(actual)) {
        const primero = (contexto === modalReproductor && btnPlayPause)
            ? btnPlayPause
            : (lista.find((el) => el.classList.contains('video-card')) || lista[0]);
        primero.focus({ preventScroll: true });
        if (contexto !== modalReproductor) asegurarVisibilidadScroll(primero);
        return true;
    }

    const r1 = actual.getBoundingClientRect();
    const cx1 = r1.left + r1.width / 2;
    const cy1 = r1.top + r1.height / 2;

    let mejorCandidato = null;
    let menorPuntaje = Infinity;

    lista.forEach((cand) => {
        if (cand === actual || actual.contains(cand) || cand.contains(actual)) return;
        const r2 = cand.getBoundingClientRect();
        const cx2 = r2.left + r2.width / 2;
        const cy2 = r2.top + r2.height / 2;

        const dx = cx2 - cx1;
        const dy = cy2 - cy1;

        let esValido = false;
        let distPrincipal = 0;
        let distSecundaria = 0;

        if (direccion === 'ArrowRight' && dx > 10) {
            if (Math.abs(dy) <= Math.max(r1.height, r2.height) * 0.9) {
                esValido = true; distPrincipal = dx; distSecundaria = Math.abs(dy);
            }
        } else if (direccion === 'ArrowLeft' && dx < -10) {
            if (Math.abs(dy) <= Math.max(r1.height, r2.height) * 0.9) {
                esValido = true; distPrincipal = -dx; distSecundaria = Math.abs(dy);
            }
        } else if (direccion === 'ArrowDown' && dy > 15) {
            esValido = true; distPrincipal = dy; distSecundaria = Math.abs(dx);
        } else if (direccion === 'ArrowUp' && dy < -15) {
            esValido = true; distPrincipal = -dy; distSecundaria = Math.abs(dx);
        }

        if (esValido) {
            const pesoSecundario = (direccion === 'ArrowDown' || direccion === 'ArrowUp') ? 2.5 : 1.5;
            const puntaje = distPrincipal + (distSecundaria * pesoSecundario);
            if (puntaje < menorPuntaje) {
                menorPuntaje = puntaje;
                mejorCandidato = cand;
            }
        }
    });

    if (mejorCandidato) {
        mejorCandidato.focus({ preventScroll: true });
        if (contexto !== modalReproductor) {
            asegurarVisibilidadScroll(mejorCandidato);
        }
        return true;
    }

    if (direccion === 'ArrowLeft' && contexto === document.body) {
        toggleMenu(true);
        return true;
    }

    return false;
}

function formatoTiempo(segundos) {
    if (isNaN(segundos)) return '00:00';
    const h = Math.floor(segundos / 3600);
    const m = Math.floor((segundos % 3600) / 60);
    const s = Math.floor(segundos % 60);
    if (h > 0) return `${h}:${m < 10 ? '0' + m : m}:${s < 10 ? '0' + s : s}`;
    return `${m < 10 ? '0' + m : m}:${s < 10 ? '0' + s : s}`;
}

function mostrarControlesOverlay() {
    if (!playerUI) return;
    playerUI.style.opacity = '1';
    controlesPlayerVisibles = true;
    if (playerTopBar) playerTopBar.style.pointerEvents = 'auto';
    const bottomBar = document.getElementById('player-bottom-bar');
    if (bottomBar) bottomBar.style.pointerEvents = 'auto';

    if (timerOcultarUI) clearTimeout(timerOcultarUI);
    timerOcultarUI = setTimeout(() => {
        if (videoPlayer && !videoPlayer.paused) {
            ocultarControlesOverlay();
        }
    }, 4000);
}

function ocultarControlesOverlay() {
    if (!playerUI) return;
    if (timerOcultarUI) clearTimeout(timerOcultarUI);
    playerUI.style.opacity = '0';
    controlesPlayerVisibles = false;
    if (playerTopBar) playerTopBar.style.pointerEvents = 'none';
    const bottomBar = document.getElementById('player-bottom-bar');
    if (bottomBar) bottomBar.style.pointerEvents = 'none';

    if (document.activeElement && playerUI.contains(document.activeElement)) {
        document.activeElement.blur();
    }
}

// =========================================================================
//    GESTOS TÁCTILES EN ANDROID (1 TAB = MENÚ | DOBLE TAB IZQ/DER = -10s/+10s)
// =========================================================================
if (videoContainer) {
    videoContainer.addEventListener('mousemove', () => {
        if (ignorarMousePorToque) return;
        mostrarControlesOverlay();
    });

    videoContainer.addEventListener('touchend', (e) => {
        if (!videoPlayer) return;
        const target = e.target;

        if (controlesPlayerVisibles && target && target.closest && target.closest('button, #progress-container')) {
            mostrarControlesOverlay();
            return;
        }

        ignorarMousePorToque = true;
        setTimeout(() => { ignorarMousePorToque = false; }, 800);

        if (e.cancelable) {
            e.preventDefault();
        }

        const touch = (e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0] : null;
        if (!touch) return;

        const ahora = Date.now();
        const x = touch.clientX;
        const anchoPantalla = window.innerWidth || videoContainer.clientWidth || 1;
        const difTiempo = ahora - ultimoToqueTiempo;
        const difX = Math.abs(x - ultimoToqueX);

        if (difTiempo < 300 && difX < 120) {
            if (timerToqueSimple) {
                clearTimeout(timerToqueSimple);
                timerToqueSimple = null;
            }
            ultimoToqueTiempo = 0;

            if (x > anchoPantalla / 2) {
                videoPlayer.currentTime = Math.min(videoPlayer.duration || 0, videoPlayer.currentTime + 10);
            } else {
                videoPlayer.currentTime = Math.max(0, videoPlayer.currentTime - 10);
            }
        } else {
            ultimoToqueTiempo = ahora;
            ultimoToqueX = x;
            if (timerToqueSimple) clearTimeout(timerToqueSimple);
            timerToqueSimple = setTimeout(() => {
                if (controlesPlayerVisibles) {
                    ocultarControlesOverlay();
                } else {
                    mostrarControlesOverlay();
                }
                timerToqueSimple = null;
            }, 260);
        }
    }, { passive: false });
}

function alternarPlayPausa() {
    if (!videoPlayer) return;
    if (videoPlayer.paused) videoPlayer.play().catch(() => {});
    else videoPlayer.pause();
}

if (btnPlayPause) btnPlayPause.addEventListener('click', alternarPlayPausa);
if (videoPlayer) {
    videoPlayer.addEventListener('click', () => {
        if (ignorarMousePorToque) return;
        alternarPlayPausa();
    });
    videoPlayer.addEventListener('play', () => {
        if (btnPlayPause) btnPlayPause.innerHTML = ICONO_PAUSA;
        mostrarControlesOverlay();
    });
    videoPlayer.addEventListener('pause', () => {
        if (btnPlayPause) btnPlayPause.innerHTML = ICONO_PLAY;
        mostrarControlesOverlay();
    });
    videoPlayer.addEventListener('timeupdate', () => {
        if (!videoPlayer.duration) return;
        const porcentaje = (videoPlayer.currentTime / videoPlayer.duration) * 100;
        if (progressBar) progressBar.style.width = `${porcentaje}%`;
        if (timeDisplay) timeDisplay.textContent = `${formatoTiempo(videoPlayer.currentTime)} / ${formatoTiempo(videoPlayer.duration)}`;
    });
}

if (btnAspectRatio && videoPlayer) {
    btnAspectRatio.addEventListener('click', () => {
        indiceAjusteActual = (indiceAjusteActual + 1) % modosAjusteVideo.length;
        videoPlayer.style.objectFit = modosAjusteVideo[indiceAjusteActual];
        mostrarControlesOverlay();
    });
}

// =========================================================================
//    DETECTOR UNIVERSAL DE TECLAS Y CONTROLES REMOTOS FÍSICOS (PLAY/PAUSE)
// =========================================================================
document.addEventListener('keydown', (e) => {
    const repAbierto = modalReproductor && !modalReproductor.classList.contains('oculta');
    const code = e.keyCode || e.which;

    if (repAbierto && videoPlayer) {
        if (
            e.key === ' ' ||
            e.key === 'MediaPlayPause' ||
            e.key === 'PlayPause' ||
            code === 179 ||
            code === 85
        ) {
            e.preventDefault();
            mostrarControlesOverlay();
            alternarPlayPausa();
            return;
        }

        if (e.key === 'MediaPlay' || e.key === 'Play' || code === 126 || code === 415) {
            e.preventDefault();
            mostrarControlesOverlay();
            if (videoPlayer.paused) videoPlayer.play().catch(() => {});
            return;
        }

        if (e.key === 'MediaPause' || e.key === 'Pause' || code === 127 || code === 19) {
            e.preventDefault();
            mostrarControlesOverlay();
            if (!videoPlayer.paused) videoPlayer.pause();
            return;
        }

        if (e.key === 'MediaTrackNext' || code === 176 || code === 87) {
            e.preventDefault();
            if (btnNextVideo && btnNextVideo.style.visibility !== 'hidden') btnNextVideo.click();
            return;
        }
        if (e.key === 'MediaTrackPrevious' || code === 177 || code === 88) {
            e.preventDefault();
            if (btnPrevVideo && btnPrevVideo.style.visibility !== 'hidden') btnPrevVideo.click();
            return;
        }

        if (e.key === 'MediaFastForward' || e.key === 'FastForward' || code === 90 || code === 417) {
            e.preventDefault();
            videoPlayer.currentTime = Math.min(videoPlayer.duration || 0, videoPlayer.currentTime + 10);
            return;
        }
        if (e.key === 'MediaRewind' || e.key === 'Rewind' || code === 89 || code === 412) {
            e.preventDefault();
            videoPlayer.currentTime = Math.max(0, videoPlayer.currentTime - 10);
            return;
        }

        if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'GoBack') {
            e.preventDefault();
            if (controlesPlayerVisibles) {
                ocultarControlesOverlay();
            } else if (btnCerrarReproductor) {
                btnCerrarReproductor.click();
            }
            return;
        }

        if (!controlesPlayerVisibles && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
            e.preventDefault();
            if (e.key === 'ArrowRight') {
                videoPlayer.currentTime = Math.min(videoPlayer.duration || 0, videoPlayer.currentTime + 10);
            } else {
                videoPlayer.currentTime = Math.max(0, videoPlayer.currentTime - 10);
            }
            return;
        }

        const focoActual = document.activeElement;
        const enFilaInferior = Boolean(playerControlsRow && focoActual && playerControlsRow.contains(focoActual));
        const enFilaSuperior = Boolean(playerTopBar && focoActual && playerTopBar.contains(focoActual));

        if (controlesPlayerVisibles) {
            if ((e.key === 'ArrowDown' && enFilaInferior) || (e.key === 'ArrowUp' && enFilaSuperior)) {
                e.preventDefault();
                ocultarControlesOverlay();
                return;
            }
        }

        const estabaOculto = !controlesPlayerVisibles;
        mostrarControlesOverlay();

        if (estabaOculto && ['ArrowUp', 'ArrowDown', 'Enter'].includes(e.key)) {
            e.preventDefault();
            if (btnPlayPause) btnPlayPause.focus({ preventScroll: true });
            return;
        }

        const enBotonDeControl = Boolean(focoActual && playerUI && playerUI.contains(focoActual) && focoActual !== progressContainer);

        if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !enBotonDeControl) {
            e.preventDefault();
            if (e.key === 'ArrowRight') {
                videoPlayer.currentTime = Math.min(videoPlayer.duration || 0, videoPlayer.currentTime + 10);
            } else {
                videoPlayer.currentTime = Math.max(0, videoPlayer.currentTime - 10);
            }
            return;
        }

        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
            e.preventDefault();
            moverFocoEspacial(e.key);
            return;
        }
        return;
    }

    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        const tag = document.activeElement ? document.activeElement.tagName : '';
        if (tag === 'INPUT' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
            return;
        }
        e.preventDefault();
        moverFocoEspacial(e.key);
    } else if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'GoBack') {
        const tag = document.activeElement ? document.activeElement.tagName : '';
        if (tag === 'INPUT') return;
        if (window.manejarBotonAtrasNativo && window.manejarBotonAtrasNativo()) {
            e.preventDefault();
        }
    }
});

if (btnCastVideo && videoPlayer && 'remote' in HTMLVideoElement.prototype) {
    btnCastVideo.classList.remove('oculta');
    btnCastVideo.addEventListener('click', () => {
        const remoteMedia = videoPlayer['remote'];
        if (remoteMedia && typeof remoteMedia.prompt === 'function') {
            remoteMedia.prompt().catch(() => {
                alert('Asegúrate de tener un Chromecast o TV compatible en la misma red Wi-Fi.');
            });
        }
    });
}

if (progressContainer && videoPlayer) {
    progressContainer.addEventListener('click', (e) => {
        const rect = progressContainer.getBoundingClientRect();
        const pos = (e.clientX - rect.left) / rect.width;
        videoPlayer.currentTime = pos * (videoPlayer.duration || 0);
    });
}

async function iniciarReproduccion(ruta, nombreVideo) {
    if (!videoPlayer || !modalReproductor) return;

    if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
    }
    const screenOrientation = window.screen && window.screen.orientation ? window.screen.orientation : null;
    if (screenOrientation && typeof screenOrientation['lock'] === 'function') {
        screenOrientation['lock']('landscape').catch(() => {});
    }

    videoActualRuta = ruta;
    esVistoActual = false;
    if (playerTitle) playerTitle.textContent = nombreVideo || 'Reproduciendo...';

    const base = obtenerBaseURL();
    modalReproductor.classList.remove('oculta');

    if (esElectronFisico && usarModoLocal()) {
        videoPlayer.src = convertirRutaArchivoUrl(ruta);
    } else if (esAndroidNativo && usarModoLocal() && window.IntinetNative) {
        videoPlayer.src = window.IntinetNative.obtenerUrlStreamLocal(ruta);
    } else {
        videoPlayer.src = `${base}/api/stream?ruta=${encodeURIComponent(ruta)}`;
    }

    try {
        const data = await peticionAPI('/api/progreso', 'GET', null, { usuario: usuarioActual, rutaVideo: ruta });
        if (data) {
            esVistoActual = Boolean(data.visto);
            if (data.tiempo > 5) videoPlayer.currentTime = data.tiempo;
        }
    } catch (err) {}

    if (btnPrevVideo) {
        btnPrevVideo.style.visibility = (indexVideoActual > 0) ? 'visible' : 'hidden';
    }
    if (btnNextVideo) {
        btnNextVideo.style.visibility = (coleccionActual && indexVideoActual < coleccionActual.videos.length - 1) ? 'visible' : 'hidden';
    }

    videoPlayer.play().catch(() => {});
    mostrarControlesOverlay();

    setTimeout(() => {
        if (progressContainer) progressContainer.focus({ preventScroll: true });
    }, 60);

    if (intervaloProgreso) clearInterval(intervaloProgreso);
    intervaloProgreso = setInterval(() => {
        if (videoPlayer && !videoPlayer.paused) {
            enviarProgreso(videoPlayer.currentTime);
        }
    }, 5000);
}

if (btnNextVideo) {
    btnNextVideo.addEventListener('click', async () => {
        if (coleccionActual && indexVideoActual < coleccionActual.videos.length - 1 && videoPlayer) {
            await guardarProgresoFinal(videoPlayer.currentTime, true);
            for (let i = 0; i <= indexVideoActual; i++) {
                await peticionAPI('/api/progreso', 'POST', {
                    usuario: usuarioActual,
                    rutaVideo: coleccionActual.videos[i].rutaAbsoluta,
                    visto: true
                });
            }
            indexVideoActual++;
            iniciarReproduccion(
                coleccionActual.videos[indexVideoActual].rutaAbsoluta,
                coleccionActual.videos[indexVideoActual].nombre
            );
        }
    });
}

if (btnPrevVideo) {
    btnPrevVideo.addEventListener('click', async () => {
        if (coleccionActual && indexVideoActual > 0 && videoPlayer) {
            await guardarProgresoFinal(videoPlayer.currentTime, false);
            indexVideoActual--;
            iniciarReproduccion(
                coleccionActual.videos[indexVideoActual].rutaAbsoluta,
                coleccionActual.videos[indexVideoActual].nombre
            );
        }
    });
}

if (btnRestartVideo) {
    btnRestartVideo.addEventListener('click', async () => {
        if (!videoPlayer) return;
        videoPlayer.currentTime = 0;
        esVistoActual = false;
        videoPlayer.play().catch(() => {});

        await peticionAPI('/api/progreso', 'POST', {
            usuario: usuarioActual,
            rutaVideo: videoActualRuta,
            tiempo: 0,
            visto: false
        });

        if (coleccionActual) {
            for (let i = indexVideoActual + 1; i < coleccionActual.videos.length; i++) {
                await peticionAPI('/api/progreso', 'POST', {
                    usuario: usuarioActual,
                    rutaVideo: coleccionActual.videos[i].rutaAbsoluta,
                    tiempo: 0,
                    visto: false
                });
            }
        }
    });
}

if (videoPlayer) {
    videoPlayer.addEventListener('ended', async () => {
        esVistoActual = true;
        await guardarProgresoFinal(videoPlayer.currentTime, true);

        if (coleccionActual) {
            for (let i = 0; i <= indexVideoActual; i++) {
                await peticionAPI('/api/progreso', 'POST', {
                    usuario: usuarioActual,
                    rutaVideo: coleccionActual.videos[i].rutaAbsoluta,
                    visto: true
                });
            }
        }

        if (coleccionActual && indexVideoActual + 1 < coleccionActual.videos.length) {
            indexVideoActual++;
            iniciarReproduccion(
                coleccionActual.videos[indexVideoActual].rutaAbsoluta,
                coleccionActual.videos[indexVideoActual].nombre
            );
        } else if (btnCerrarReproductor) {
            btnCerrarReproductor.click();
        }
    });
}

async function guardarProgresoFinal(t, forzarVisto = false) {
    if (!videoActualRuta || !videoPlayer) return;
    if (forzarVisto || (videoPlayer.duration && (videoPlayer.duration - t) <= 180)) {
        esVistoActual = true;
    }
    await peticionAPI('/api/progreso', 'POST', {
        usuario: usuarioActual,
        rutaVideo: videoActualRuta,
        tiempo: t,
        visto: esVistoActual
    });
}

function enviarProgreso(t) {
    if (!videoActualRuta || !videoPlayer) return;
    if (videoPlayer.duration && (videoPlayer.duration - t) <= 180) {
        esVistoActual = true;
    }
    peticionAPI('/api/progreso', 'POST', {
        usuario: usuarioActual,
        rutaVideo: videoActualRuta,
        tiempo: t,
        visto: esVistoActual
    });
}

if (btnCerrarReproductor) {
    btnCerrarReproductor.addEventListener('click', async () => {
        const indexCerrado = indexVideoActual;
        if (intervaloProgreso) clearInterval(intervaloProgreso);
        if (videoActualRuta && videoPlayer && !videoPlayer.ended) {
            await guardarProgresoFinal(videoPlayer.currentTime, false);
        }
        const quedoVisto = esVistoActual;

        if (document.fullscreenElement && document.exitFullscreen) {
            document.exitFullscreen().catch(() => {});
        }
        const screenOrientation = window.screen && window.screen.orientation ? window.screen.orientation : null;
        if (screenOrientation && typeof screenOrientation['unlock'] === 'function') {
            screenOrientation['unlock']();
        }

        if (videoPlayer) {
            videoPlayer.pause();
            videoPlayer.src = '';
        }
        videoActualRuta = '';
        if (modalReproductor) modalReproductor.classList.add('oculta');

        if (coleccionActual) {
            const idxCol = bibliotecaGlobal.indexOf(coleccionActual);
            const focoAlSalir = quedoVisto ? null : indexCerrado;
            dibujarEpisodios(idxCol, true, focoAlSalir);
        }
    });
}

iniciarApp();