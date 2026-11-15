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
let urlServidorInternoDesktop = 'http://127.0.0.1:0';

const cacheMiniaturasLocal = new Map();
const cacheProgresoRAM = new Map();

// Píxel transparente 1x1 para evitar íconos de imagen rota mientras cargan las carátulas
const PIXEL_TRANSPARENTE = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxIiBoZWlnaHQ9IjEiPjxyZWN0IHdpZHRoPSIxIiBoZWlnaHQ9IjEiIGZpbGw9InRyYW5zcGFyZW50Ii8+PC9zdmc+';

// Detector de modo TV / Control remoto vs modo táctil
let modoNavegacionTV = false;
function activarModoVisualTV(activo) {
    if (modoNavegacionTV === activo) return;
    modoNavegacionTV = activo;
    if (document.body) {
        document.body.classList.toggle('modo-tv', activo);
    }
}

if (typeof window !== 'undefined') {
    window.addEventListener('touchstart', () => {
        activarModoVisualTV(false);
    }, { passive: true });
}

function activarModoTransparenciaMPV(activo) {
    if (document.documentElement) {
        document.documentElement.classList.toggle('mpv-underlay-activo', activo);
    }
    if (document.body) {
        document.body.classList.toggle('mpv-underlay-activo', activo);
    }
}

function usarModoLocal() {
    return tieneMotorLocal && !servidorRemotoURL;
}

function obtenerBaseURL() {
    return servidorRemotoURL ? servidorRemotoURL.replace(/\/$/, '') : '';
}

function obtenerBaseURLServidorMedia() {
    if (esElectronFisico && urlServidorInternoDesktop && !urlServidorInternoDesktop.endsWith(':0')) {
        return urlServidorInternoDesktop.replace(/\/$/, '');
    }
    if (usarModoLocal() && esAndroidNativo && window.IntinetNative && typeof window.IntinetNative.obtenerUrlBaseServidorInterno === 'function') {
        return window.IntinetNative.obtenerUrlBaseServidorInterno().replace(/\/$/, '');
    }
    return obtenerBaseURL();
}

async function asegurarServidorInternoElectron() {
    if (esElectronFisico && ipcRenderer && (!urlServidorInternoDesktop || urlServidorInternoDesktop.endsWith(':0'))) {
        try {
            const cfg = await ipcRenderer.invoke('api-call', { endpoint: '/api/config', method: 'GET', body: null, query: {} });
            if (cfg && cfg.internalBaseUrl) {
                urlServidorInternoDesktop = cfg.internalBaseUrl;
            }
        } catch (e) {}
    }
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
    const urlBase = encodeURI(conProtocolo).replace(/#/g, '%23').replace(/\?/g, '%3F');
    return versionExtra ? `${urlBase}?v=${versionExtra}` : urlBase;
}

function formatearTamanoBytes(bytes) {
    const b = Number(bytes) || 0;
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
    return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function esArchivoManga(nombre = '') {
    const n = String(nombre).toLowerCase();
    return n.endsWith('.cbz') || n.endsWith('.pdf');
}

function coleccionEsManga(col) {
    if (!col || !Array.isArray(col.videos)) return false;
    return col.videos.some((item) => esArchivoManga(item.nombre || item.rutaAbsoluta || ''));
}

// =========================================================================
//    CARGADOR LIGERO DE CARÁTULAS (SIN PROCESAMIENTO PESADO EN CLIENTE)
// =========================================================================
function cargarMiniaturaSegura(imgEl, urlCandidata, rutaVideo) {
    if (!imgEl || !rutaVideo) return;
    imgEl.src = PIXEL_TRANSPARENTE;

    if (cacheMiniaturasLocal.has(rutaVideo)) {
        imgEl.src = cacheMiniaturasLocal.get(rutaVideo);
        return;
    }

    if (!urlCandidata) return;

    const loader = new Image();
    loader.decoding = 'async';
    loader.onload = () => {
        cacheMiniaturasLocal.set(rutaVideo, urlCandidata);
        imgEl.src = urlCandidata;
    };
    loader.onerror = () => {
        imgEl.src = PIXEL_TRANSPARENTE;
    };
    loader.src = urlCandidata;
}

// Iconos SVG vectoriales puros
const SVG_PLAY = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
const SVG_PAUSE = '<svg viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>';
const SVG_CLOSE = '<svg viewBox="0 0 24 24" style="width:16px;height:16px;fill:currentColor;"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>';
const SVG_FOLDER = '<svg viewBox="0 0 24 24"><path d="M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></svg>';
const SVG_BOOK = '<svg viewBox="0 0 24 24"><path d="M18 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM6 4h5v8l-2.5-1.5L6 12V4z"/></svg>';
const SVG_IMAGE = '<svg viewBox="0 0 24 24"><path d="M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z"/></svg>';
const SVG_LOCK = '<svg viewBox="0 0 24 24"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z"/></svg>';
const SVG_EYE_OFF = '<svg viewBox="0 0 24 24"><path d="M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46C3.08 8.3 1.78 10.02 1 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.31-.78l3.15 3.15.02-.16c0-1.66-1.34-3-3-3l-.17.01z"/></svg>';
const SVG_EYE_ON = '<svg viewBox="0 0 24 24"><path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/></svg>';
const SVG_TRASH = '<svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>';
const SVG_FILE = '<svg viewBox="0 0 24 24" style="width:24px;height:24px;fill:var(--lavender-primary);flex-shrink:0;"><path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg>';
const SVG_STAR_OUTLINE = '<svg viewBox="0 0 24 24"><path d="M22 9.24l-7.19-.62L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21 12 17.27 18.18 21l-1.63-7.03L22 9.24zM12 15.4l-3.76 2.27 1-4.28-3.32-2.88 4.38-.38L12 6.1l1.71 4.04 4.38.38-3.32 2.88 1 4.28L12 15.4z"/></svg>';
const SVG_STAR_FILLED = '<svg viewBox="0 0 24 24"><path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>';

// Referencias del DOM
const mainScrollContent = document.getElementById('main-scroll-content') || document.querySelector('.content');
const topbarMainTitle = document.getElementById('topbar-main-title');
const btnToggleSearch = document.getElementById('btn-toggle-search');
const searchBarWrap = document.getElementById('search-bar-wrap');
const inGlobalSearch = document.getElementById('in-global-search');
const btnClearSearch = document.getElementById('btn-clear-search');

const subtabsBiblioteca = document.getElementById('subtabs-biblioteca');
const subtabVideos = document.getElementById('subtab-videos');
const subtabFotos = document.getElementById('subtab-fotos');

const btnAddFolder = document.getElementById('btn-add-folder');
const btnManageVisibility = document.getElementById('btn-manage-visibility');
const listaCarpetas = document.getElementById('lista-carpetas');
const seccionCarpetas = document.getElementById('seccion-carpetas');

const seccionHome = document.getElementById('seccion-home');
const listaHistorialHome = document.getElementById('lista-historial-home');
const homeGaleriaReciente = document.getElementById('home-galeria-reciente');

const seccionGaleriaMultimedia = document.getElementById('seccion-galeria-multimedia');
const seccionTransferencias = document.getElementById('seccion-transferencias');
const seccionServer = document.getElementById('seccion-server');
const panelServerHost = document.getElementById('panel-server-host');
const tituloSeccionPrincipal = document.getElementById('titulo-seccion-principal');

const estadoServidor = document.getElementById('estado-servidor');
const btnToggleServer = document.getElementById('btn-toggle-server');
const badgeRemoto = document.getElementById('badge-remoto');
const sidebarUser = document.getElementById('sidebar-user');

const menuHome = document.getElementById('menu-home');
const menuInicio = document.getElementById('menu-inicio');
const menuTransferencias = document.getElementById('menu-transferencias');
const navBottomServer = document.getElementById('nav-bottom-server');

const menuVista = document.getElementById('menu-vista');
const menuAccesos = document.getElementById('menu-accesos');
const menuCerrarSesion = document.getElementById('menu-cerrar-sesion');

const inLocalName = document.getElementById('cfg-localname');
const inPort = document.getElementById('cfg-port');

const btnEscanearRed = document.getElementById('btn-escanear-red');
const estadoRadar = document.getElementById('estado-radar');
const listaServidoresRed = document.getElementById('lista-servidores-red');
const inConnHost = document.getElementById('conn-host');
const inConnPort = document.getElementById('conn-port');
const btnConectarManual = document.getElementById('btn-conectar-manual');
const btnVolverLocal = document.getElementById('btn-volver-local');

// Popup Gestor de Historial con Checkboxes
const btnAbrirHistorialChk = document.getElementById('btn-abrir-historial-chk');
const modalHistorialChk = document.getElementById('modal-historial-chk');
const btnCerrarHistorialChk = document.getElementById('btn-cerrar-historial-chk');
const btnHistBorrarSeleccionados = document.getElementById('btn-hist-borrar-seleccionados');
const btnHistBorrarTodo = document.getElementById('btn-hist-borrar-todo');
const listaHistorialCheckboxes = document.getElementById('lista-historial-checkboxes');

const modalLogin = document.getElementById('modal-login');
const inLoginUser = document.getElementById('login-user');
const inLoginPass = document.getElementById('login-pass');
const btnEntrar = document.getElementById('btn-entrar');
const btnRegistrar = document.getElementById('btn-registrar');

const modalGestion = document.getElementById('modal-gestion');
const listaGestion = document.getElementById('lista-gestion');
const btnCerrarGestion = document.getElementById('btn-cerrar-gestion');

// Reproductor de Video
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
const btnAudioTracks = document.getElementById('btn-audio-tracks');
const btnSubTracks = document.getElementById('btn-sub-tracks');
const menuTracksPopup = document.getElementById('menu-tracks-popup');
const customSubtitleOverlay = document.getElementById('custom-subtitle-overlay');

if (videoPlayer) {
    videoPlayer.setAttribute('poster', PIXEL_TRANSPARENTE);
}

// Visor de Fotos (Vista Rápida)
const modalVisorFoto = document.getElementById('modal-visor-foto');
const fotoContainer = document.getElementById('foto-container');
const fotoViewerImg = document.getElementById('foto-viewer-img');
const fotoUI = document.getElementById('foto-ui');
const btnCerrarFoto = document.getElementById('btn-cerrar-foto');
const fotoTitle = document.getElementById('foto-title');
const fotoCounter = document.getElementById('foto-counter');
const btnPrevFoto = document.getElementById('btn-prev-foto');
const btnNextFoto = document.getElementById('btn-next-foto');
const btnAspectFoto = document.getElementById('btn-aspect-foto');
const btnDescargarFotoActual = document.getElementById('btn-descargar-foto-actual');

// Lector de Manga (.CBZ / .PDF) en modo Tira Vertical Continua
const modalLectorManga = document.getElementById('modal-lector-manga');
const mangaScrollContainer = document.getElementById('manga-scroll-container');
const mangaUI = document.getElementById('manga-ui');
const btnCerrarManga = document.getElementById('btn-cerrar-manga');
const mangaReaderTitle = document.getElementById('manga-reader-title');
const mangaPageCounter = document.getElementById('manga-page-counter');
const btnPrevCapManga = document.getElementById('btn-prev-cap-manga');
const btnNextCapManga = document.getElementById('btn-next-cap-manga');

// Transferencias
const btnAbrirCarpetaTransfer = document.getElementById('btn-abrir-carpeta-transfer');
const inFileTransfer = document.getElementById('in-file-transfer');
const btnSeleccionarArchivos = document.getElementById('btn-seleccionar-archivos');
const boxProgresoSubida = document.getElementById('box-progreso-subida');
const textoProgresoSubida = document.getElementById('texto-progreso-subida');
const barraProgresoSubida = document.getElementById('barra-progreso-subida');
const listaTransferencias = document.getElementById('lista-transferencias');

const galeriaVideos = document.getElementById('galeria-videos');

if (progressContainer) {
    progressContainer.tabIndex = 0;
}

let seccionActiva = 'home'; // 'home' | 'videos' | 'fotos' | 'transferencias' | 'server'
let textoFiltroBusqueda = '';
let usuarioActual = '';
let vistaCliente = false;
let intervaloProgreso = null;
let intervaloSincronizacion = null;
let ultimaVersionCatalogo = 0;
let nombreColeccionAbierta = null;
let coleccionPendienteAbrir = null;
let abrioVideoDesdeHome = false;

let ultimoIndiceSerieSeleccionada = -1;
let ultimoNombreSerieSeleccionada = null;
let ultimoScrollColecciones = 0;
let ultimoControlServerEnfocado = null;

let videoActualRuta = '';
let videoActualNombre = '';
let timerOcultarUI = null;
let controlesPlayerVisibles = false;
let controlesFotoVisibles = true;
let timerOcultarFotoUI = null;
let controlesMangaVisibles = false;
let timerOcultarMangaUI = null;
let rafBarraTiempo = null;
let rafScrollActivo = null;

// Control de gestos táctiles y Salto Exponencial (5s -> 10s -> 20s -> 40s...)
let ultimoToqueTiempo = 0;
let ultimoToqueX = 0;
let timerToqueSimple = null;
let ignorarMousePorToque = false;
let arrastrandoBarra = false;

let direccionSaltoActual = 0;
let pasoSaltoExponencial = 0;
let timerResetSalto = null;
let timerOcultarIndicadorSalto = null;

// Estado del motor nativo libmpv (Android/Chromecast) y Pistas de Audio / Subtítulos
let usandoMotorMPVNativo = false;
let mpvTiempoActualJS = 0;
let mpvDuracionTotalJS = 0;
let mpvEstaPausadoJS = false;
let mpvReglaIdiomaAplicada = false;

let pistasAudioActuales = [];
let pistasSubActuales = [];
let indiceAudioSeleccionado = 0;
let indiceSubSeleccionado = -1; // -1 = Desactivados
let usandoRemuxActual = false;
let servidorSoportaRemux = false;
let offsetTiempoRemux = 0;
let duracionTotalVideoActual = 0;
let cuesSubtitulosActivos = [];
let subtituloCubiertoHasta = 0;
let subtituloCompleto = false;
let cargandoSubtituloRemoto = false;
let tipoMenuTracksAbierto = null; // 'audio' | 'subs' | null
let timerRefrescoSubtituloProgresivo = null;

// Control de escala de tamaño de subtítulos (60% a 220%) conectado también a libmpv
let escalaSubtitulosActual = parseFloat(localStorage.getItem('intinet_sub_scale') || '1') || 1;

function aplicarEscalaSubtitulos(nuevaEscala) {
    escalaSubtitulosActual = Math.max(0.6, Math.min(2.2, Math.round(nuevaEscala * 10) / 10));
    localStorage.setItem('intinet_sub_scale', String(escalaSubtitulosActual));
    if (document.documentElement) {
        document.documentElement.style.setProperty('--sub-scale', String(escalaSubtitulosActual));
    }
    if (esAndroidNativo && window.IntinetNative && typeof window.IntinetNative.mpvSetSubScale === 'function') {
        window.IntinetNative.mpvSetSubScale(escalaSubtitulosActual);
    }
    const lblVal = document.getElementById('lbl-sub-size-val');
    if (lblVal) {
        lblVal.textContent = `${Math.round(escalaSubtitulosActual * 100)}%`;
    }
}
aplicarEscalaSubtitulos(escalaSubtitulosActual);

let coleccionActual = null;
let indexVideoActual = -1;
let indexFotoActual = -1;
let indexMangaActual = -1;
let totalPaginasMangaActual = 1;
let paginaMangaActual = 1;
let rutaMangaActual = '';
let nombreMangaActual = '';
let tokenSesionManga = 0;
let docPDFActivo = null;

let esVistoActual = false;
let bibliotecaGlobal = [];
let catalogoVideosCache = [];
let catalogoMangasCache = [];
let favoritosUsuarioSet = new Set();
const modosAjusteVideo = ['contain', 'cover', 'fill'];
let indiceAjusteActual = 0;
let indiceAjusteFoto = 0;

function esAdminReal() {
    return localStorage.getItem('intinet_rol') === 'host';
}

function esAdminVisual() {
    return esAdminReal() && usarModoLocal() && !vistaCliente;
}

function estaReproductorPausado() {
    if (usandoMotorMPVNativo) return mpvEstaPausadoJS;
    return videoPlayer ? videoPlayer.paused : true;
}

function obtenerTiempoActualVideo() {
    if (usandoMotorMPVNativo) return Number(mpvTiempoActualJS) || 0;
    if (!videoPlayer) return 0;
    return usandoRemuxActual
        ? (offsetTiempoRemux + (Number(videoPlayer.currentTime) || 0))
        : (Number(videoPlayer.currentTime) || 0);
}

function obtenerDuracionActualVideo() {
    if (usandoMotorMPVNativo && mpvDuracionTotalJS > 0) return mpvDuracionTotalJS;
    if (duracionTotalVideoActual > 0) return duracionTotalVideoActual;
    if (videoPlayer && videoPlayer.duration && isFinite(videoPlayer.duration)) {
        return videoPlayer.duration;
    }
    return 0;
}

// =========================================================================
//    CALLBACKS EN TIEMPO REAL DEL MOTOR NATIVO LIBMPV (ANDROID/CHROMECAST)
// =========================================================================
window.onMPVTimeUpdate = function (tiempoSeg, duracionSeg) {
    if (!usandoMotorMPVNativo) return;
    mpvTiempoActualJS = Number(tiempoSeg) || 0;
    if (duracionSeg > 0) {
        mpvDuracionTotalJS = Number(duracionSeg);
        duracionTotalVideoActual = mpvDuracionTotalJS;
    }
    if (arrastrandoBarra || tiempoVirtualObjetivoSeek !== null) return;
    const dur = obtenerDuracionActualVideo();
    if (dur > 0) {
        const porc = Math.min(100, (mpvTiempoActualJS / dur) * 100);
        if (progressBar) progressBar.style.width = `${porc}%`;
        if (timeDisplay) timeDisplay.textContent = `${formatoTiempo(mpvTiempoActualJS)} / ${formatoTiempo(dur)}`;
    }
};

window.onMPVPauseState = function (pausado) {
    if (!usandoMotorMPVNativo) return;
    mpvEstaPausadoJS = Boolean(pausado);
    if (btnPlayPause) {
        btnPlayPause.innerHTML = mpvEstaPausadoJS ? SVG_PLAY : SVG_PAUSE;
    }
    if (controlesPlayerVisibles) {
        programarOcultadoControles(mpvEstaPausadoJS ? 1800 : 3500);
    }
};

// En Android/Chromecast libmpv dibuja sus propios subtítulos nativos; mantenemos oculta la capa HTML para no duplicarlos
window.onMPVSubtitleText = function () {
    if (customSubtitleOverlay) {
        customSubtitleOverlay.innerHTML = '';
        customSubtitleOverlay.classList.add('oculta');
    }
};

window.onMPVEnded = async function () {
    if (!usandoMotorMPVNativo) return;
    const dur = obtenerDuracionActualVideo();
    const tFin = dur > 0 ? dur : obtenerTiempoActualVideo();
    esVistoActual = true;
    await guardarProgresoFinal(tFin, true);

    if (coleccionActual && indexVideoActual + 1 < coleccionActual.videos.length) {
        indexVideoActual++;
        const sig = coleccionActual.videos[indexVideoActual];
        iniciarReproduccion(sig.rutaAbsoluta, sig.nombre);
    } else if (btnCerrarReproductor) {
        btnCerrarReproductor.click();
    }
};

window.onMPVTracksUpdated = function (jsonTracksStr, archivoCompletamenteCargado = false) {
    if (!usandoMotorMPVNativo) return;
    try {
        const lista = JSON.parse(jsonTracksStr || '[]');
        if (!Array.isArray(lista)) return;

        const audios = [];
        const subs = [];

        lista.forEach((t) => {
            if (t.type === 'audio') {
                audios.push({
                    index: audios.length,
                    id: Number(t.id) || (audios.length + 1),
                    language: t.language || '',
                    title: t.title || '',
                    codec: t.codec || '',
                    channels: t.channels || 0,
                    default: Boolean(t.default),
                    forced: Boolean(t.forced),
                    selected: Boolean(t.selected)
                });
            } else if (t.type === 'sub') {
                subs.push({
                    index: subs.length,
                    id: Number(t.id) || (subs.length + 1),
                    language: t.language || '',
                    title: t.title || '',
                    codec: t.codec || '',
                    default: Boolean(t.default),
                    forced: Boolean(t.forced),
                    selected: Boolean(t.selected)
                });
            }
        });

        pistasAudioActuales = audios;
        pistasSubActuales = subs;

        // Aplicar regla de idioma solo cuando el archivo terminó de cargar sus pistas (MPV_EVENT_FILE_LOADED)
        // o cuando ya están presentes tanto pistas de audio como de subtítulos
        if (!mpvReglaIdiomaAplicada && (archivoCompletamenteCargado || (audios.length > 0 && subs.length > 0))) {
            mpvReglaIdiomaAplicada = true;
            const seleccion = elegirPistasPorDefecto(pistasAudioActuales, pistasSubActuales);
            indiceAudioSeleccionado = seleccion.audioIdx;
            indiceSubSeleccionado = seleccion.subIdx;

            if (window.IntinetNative) {
                if (typeof window.IntinetNative.mpvSetSubScale === 'function') {
                    window.IntinetNative.mpvSetSubScale(escalaSubtitulosActual);
                }
                const pistaAudioObj = pistasAudioActuales[indiceAudioSeleccionado];
                if (pistaAudioObj && pistaAudioObj.id) {
                    window.IntinetNative.mpvSetAudioTrack(Number(pistaAudioObj.id) || (indiceAudioSeleccionado + 1));
                }
                if (indiceSubSeleccionado < 0) {
                    window.IntinetNative.mpvSetSubtitleTrack(0);
                } else {
                    const pistaSubObj = pistasSubActuales[indiceSubSeleccionado];
                    if (pistaSubObj) {
                        window.IntinetNative.mpvSetSubtitleTrack(Number(pistaSubObj.id) || (indiceSubSeleccionado + 1));
                    }
                }
            }
        }
    } catch (e) {}
};

// =========================================================================
//    MOTOR INTELIGENTE DE IDIOMAS (PRIORIDAD ES-419 LATINO > ES) Y SUBTÍTULOS
// =========================================================================
function calcularPuntajeEspanol(track, esSubtitulo = false) {
    if (!track) return 0;
    const lang = String(track.language || '').toLowerCase().trim();
    const title = String(track.title || '').toLowerCase().trim();
    const combinado = `${lang} ${title}`;

    const esEspanol = (
        lang === 'es' ||
        lang === 'spa' ||
        lang.startsWith('es-') ||
        lang.startsWith('es_') ||
        lang === 'lat' ||
        combinado.includes('español') ||
        combinado.includes('espanol') ||
        combinado.includes('spanish') ||
        combinado.includes('latino') ||
        combinado.includes('castellano') ||
        combinado.includes('es-419') ||
        combinado.includes('es_419')
    );

    if (!esEspanol) return 0;

    let puntaje = 50;

    if (
        lang === 'es-419' ||
        lang === 'es_419' ||
        lang === 'lat' ||
        lang === 'es-mx' ||
        lang === 'es-la' ||
        combinado.includes('419') ||
        combinado.includes('latino') ||
        combinado.includes('neutro') ||
        combinado.includes('mexico') ||
        combinado.includes('méxico') ||
        combinado.includes('latam')
    ) {
        puntaje = 100;
    } else if (combinado.includes('castellano') || combinado.includes('spain') || combinado.includes('españa') || lang === 'es-es') {
        puntaje = 40;
    }

    if (esSubtitulo) {
        const esForzado = Boolean(
            track.forced ||
            title.includes('forzado') ||
            title.includes('forced') ||
            title.includes('carteles') ||
            title.includes('signs') ||
            title.includes('songs')
        );
        if (esForzado) {
            puntaje -= 15;
        } else if (title.includes('completo') || title.includes('full') || title.includes('diálogo') || title.includes('dialogo')) {
            puntaje += 5;
        }
    }

    return puntaje;
}

function elegirPistasPorDefecto(audioTracks = [], subTracks = []) {
    let mejorAudioIdx = 0;
    let mejorPuntajeAudio = 0;

    audioTracks.forEach((a, idx) => {
        const p = calcularPuntajeEspanol(a, false);
        if (p > mejorPuntajeAudio) {
            mejorPuntajeAudio = p;
            mejorAudioIdx = idx;
        }
    });

    const tieneAudioEspanol = mejorPuntajeAudio > 0;
    let mejorSubIdx = -1;

    if (!tieneAudioEspanol) {
        let mejorPuntajeSub = 0;
        subTracks.forEach((s, idx) => {
            const p = calcularPuntajeEspanol(s, true);
            if (p > mejorPuntajeSub) {
                mejorPuntajeSub = p;
                mejorSubIdx = idx;
            }
        });
        if (mejorSubIdx === -1 && subTracks.length > 0) {
            mejorSubIdx = 0;
        }
    } else {
        mejorSubIdx = -1;
    }

    return {
        audioIdx: audioTracks.length > 0 ? mejorAudioIdx : 0,
        subIdx: mejorSubIdx
    };
}

function requiereRemuxAudio(rutaVideo, audioTracks = [], audioIdxElegido = 0) {
    const ext = String(rutaVideo || '').toLowerCase();
    const esMkvOAvi = ext.endsWith('.mkv') || ext.endsWith('.avi') || ext.endsWith('.ts') || ext.startsWith('vid_');
    const codecsNativosSeguros = ['aac', 'mp3', 'opus', 'vorbis', 'flac'];

    if (!audioTracks || audioTracks.length === 0) {
        return esMkvOAvi;
    }

    if (audioIdxElegido > 0) {
        return true;
    }

    const pista = audioTracks[audioIdxElegido] || audioTracks[0];
    const codec = String(pista.codec || '').toLowerCase();
    if (!codecsNativosSeguros.includes(codec)) {
        return true;
    }

    return false;
}

function formatearEtiquetaPista(track, numeroFallback, prefijo = 'Pista') {
    if (!track) return `${prefijo} ${numeroFallback}`;
    const lang = String(track.language || '').toLowerCase().trim();
    const title = String(track.title || '').trim();
    const codec = String(track.codec || '').toUpperCase().trim();
    const channels = Number(track.channels) || 0;

    let nombreIdioma = '';
    if (lang === 'es-419' || lang === 'es_419' || lang === 'lat' || title.toLowerCase().includes('latino')) {
        nombreIdioma = 'Español Latino (es-419)';
    } else if (lang === 'es' || lang === 'spa') {
        nombreIdioma = 'Español (es)';
    } else if (lang === 'jpn' || lang === 'ja') {
        nombreIdioma = 'Japonés (ja)';
    } else if (lang === 'eng' || lang === 'en') {
        nombreIdioma = 'Inglés (en)';
    } else if (lang === 'por' || lang === 'pt' || lang === 'pt-br') {
        nombreIdioma = 'Portugués (pt)';
    } else if (lang === 'fre' || lang === 'fra' || lang === 'fr') {
        nombreIdioma = 'Francés (fr)';
    } else if (lang === 'ger' || lang === 'deu' || lang === 'de') {
        nombreIdioma = 'Alemán (de)';
    } else if (lang === 'ita' || lang === 'it') {
        nombreIdioma = 'Italiano (it)';
    } else if (lang) {
        nombreIdioma = `${prefijo} #${numeroFallback} (${lang.toUpperCase()})`;
    } else {
        nombreIdioma = `${prefijo} #${numeroFallback}`;
    }

    const partes = [nombreIdioma];
    if (title && !nombreIdioma.toLowerCase().includes(title.toLowerCase()) && title.toUpperCase() !== codec) {
        partes.push(title);
    }
    if (channels > 0 && prefijo === 'Audio') {
        partes.push(channels === 6 ? '5.1ch' : (channels === 8 ? '7.1ch' : `${channels}ch`));
    }
    if (codec) {
        partes.push(`[${codec}]`);
    }
    if (track.forced) {
        partes.push('(Forzado)');
    }
    return partes.join(' • ');
}

function parsearTiempoVTT(cadenaTiempo) {
    const limpio = String(cadenaTiempo || '').trim().replace(',', '.');
    const partes = limpio.split(':');
    if (partes.length === 3) {
        return (parseFloat(partes[0]) * 3600) + (parseFloat(partes[1]) * 60) + parseFloat(partes[2]);
    }
    if (partes.length === 2) {
        return (parseFloat(partes[0]) * 60) + parseFloat(partes[1]);
    }
    return 0;
}

function parsearContenidoWebVTT(textoVtt) {
    const cues = [];
    if (!textoVtt) return cues;
    const bloques = String(textoVtt).replace(/\r\n/g, '\n').split(/\n\s*\n/);
    for (const bloque of bloques) {
        const lineas = bloque.trim().split('\n');
        if (lineas.length < 2) continue;
        let idxFlecha = -1;
        for (let i = 0; i < lineas.length; i++) {
            if (lineas[i].includes('-->')) {
                idxFlecha = i;
                break;
            }
        }
        if (idxFlecha === -1) continue;
        const [iniStr, finRaw] = lineas[idxFlecha].split('-->');
        const finStr = (finRaw || '').trim().split(' ')[0];
        const start = parsearTiempoVTT(iniStr);
        const end = parsearTiempoVTT(finStr);
        const texto = lineas.slice(idxFlecha + 1)
            .join('<br>')
            .replace(/\{\\[^}]*\}/g, '')
            .trim();
        if (texto && end > start) {
            cues.push({ start, end, text: texto });
        }
    }
    cues.sort((a, b) => a.start - b.start);
    return cues;
}

function obtenerRutaParaMotorDesktop(rutaVideo) {
    if (esElectronFisico && !usarModoLocal()) {
        return obtenerUrlStreamDirectoSinRemux(rutaVideo);
    }
    return rutaVideo;
}

function detenerRefrescoSubtituloProgresivo() {
    if (timerRefrescoSubtituloProgresivo) {
        clearTimeout(timerRefrescoSubtituloProgresivo);
        timerRefrescoSubtituloProgresivo = null;
    }
    cargandoSubtituloRemoto = false;
}

async function cargarSubtituloSeleccionado(rutaVideo, subIndex, esRefrescoSilencioso = false) {
    if (timerRefrescoSubtituloProgresivo) {
        clearTimeout(timerRefrescoSubtituloProgresivo);
        timerRefrescoSubtituloProgresivo = null;
    }
    if (!esRefrescoSilencioso) {
        cuesSubtitulosActivos = [];
        subtituloCubiertoHasta = 0;
        subtituloCompleto = false;
        if (customSubtitleOverlay) {
            customSubtitleOverlay.innerHTML = '';
            customSubtitleOverlay.classList.add('oculta');
        }
    }
    if (usandoMotorMPVNativo) return;
    if (subIndex < 0 || !pistasSubActuales[subIndex]) return;

    cargandoSubtituloRemoto = true;
    try {
        const rutaTarget = obtenerRutaParaMotorDesktop(rutaVideo);
        const startTimeActual = Math.floor(obtenerTiempoActualVideo() || 0);

        if (esElectronFisico && ipcRenderer) {
            const resSub = await ipcRenderer.invoke('api-call', {
                endpoint: '/api/subtitles',
                method: 'GET',
                body: null,
                query: { ruta: rutaTarget, subIndex, startTime: startTimeActual }
            });
            cargandoSubtituloRemoto = false;
            if (resSub && resSub.vtt) {
                const nuevosCues = parsearContenidoWebVTT(resSub.vtt);
                if (nuevosCues.length > 0) {
                    cuesSubtitulosActivos = nuevosCues;
                }
                subtituloCubiertoHasta = Number(resSub.coveredUntil) || 0;
                subtituloCompleto = Boolean(resSub.complete);
                actualizarSubtituloEnPantalla();

                if (!subtituloCompleto && cuesSubtitulosActivos.length === 0 && videoActualRuta === rutaVideo && indiceSubSeleccionado === subIndex) {
                    timerRefrescoSubtituloProgresivo = setTimeout(() => {
                        if (videoActualRuta === rutaVideo && indiceSubSeleccionado === subIndex) {
                            cargarSubtituloSeleccionado(rutaVideo, subIndex, true);
                        }
                    }, 1200);
                }
            }
            return;
        }

        await asegurarServidorInternoElectron();
        const base = obtenerBaseURLServidorMedia();
        const urlSub = `${base}/api/subtitles?ruta=${encodeURIComponent(rutaTarget)}&subIndex=${subIndex}&startTime=${startTimeActual}`;
        const res = await fetch(urlSub, { cache: 'no-store' });
        cargandoSubtituloRemoto = false;
        if (res.ok) {
            const vttText = await res.text();
            cuesSubtitulosActivos = parsearContenidoWebVTT(vttText);
            actualizarSubtituloEnPantalla();
        }
    } catch (err) {
        cargandoSubtituloRemoto = false;
    }
}

function actualizarSubtituloEnPantalla() {
    if (!customSubtitleOverlay || usandoMotorMPVNativo) return;
    if (indiceSubSeleccionado < 0) {
        if (!customSubtitleOverlay.classList.contains('oculta')) {
            customSubtitleOverlay.classList.add('oculta');
            customSubtitleOverlay.innerHTML = '';
        }
        return;
    }

    const t = obtenerTiempoActualVideo();

    if (esElectronFisico && !subtituloCompleto && !cargandoSubtituloRemoto && videoActualRuta && t + 35 >= subtituloCubiertoHasta) {
        cargarSubtituloSeleccionado(videoActualRuta, indiceSubSeleccionado, true);
    }

    if (cuesSubtitulosActivos.length === 0) {
        if (!customSubtitleOverlay.classList.contains('oculta')) {
            customSubtitleOverlay.classList.add('oculta');
            customSubtitleOverlay.innerHTML = '';
        }
        return;
    }

    const activos = [];
    for (let i = 0; i < cuesSubtitulosActivos.length; i++) {
        const c = cuesSubtitulosActivos[i];
        if (t >= c.start && t <= c.end) {
            if (!activos.includes(c.text)) {
                activos.push(c.text);
            }
        } else if (c.start > t + 5) {
            break;
        }
    }

    if (activos.length > 0) {
        const htmlNuevo = `<span>${activos.join('<br>')}</span>`;
        if (customSubtitleOverlay.innerHTML !== htmlNuevo) {
            customSubtitleOverlay.innerHTML = htmlNuevo;
        }
        customSubtitleOverlay.classList.remove('oculta');
    } else if (!customSubtitleOverlay.classList.contains('oculta')) {
        customSubtitleOverlay.classList.add('oculta');
        customSubtitleOverlay.innerHTML = '';
    }
}

function cerrarMenuTracksPopup() {
    tipoMenuTracksAbierto = null;
    if (menuTracksPopup) {
        menuTracksPopup.classList.add('oculta');
        menuTracksPopup.innerHTML = '';
    }
}

function abrirMenuSeleccionTracks(tipo) {
    if (!menuTracksPopup) return;
    if (tipoMenuTracksAbierto === tipo && !menuTracksPopup.classList.contains('oculta')) {
        cerrarMenuTracksPopup();
        return;
    }

    tipoMenuTracksAbierto = tipo;
    menuTracksPopup.innerHTML = '';
    mostrarControlesOverlay();

    const titulo = document.createElement('div');
    titulo.className = 'tracks-popup-title';
    titulo.textContent = tipo === 'audio' ? `Pistas de Audio (${pistasAudioActuales.length || 1})` : `Subtítulos (${pistasSubActuales.length})`;
    menuTracksPopup.appendChild(titulo);

    if (tipo === 'audio') {
        if (pistasAudioActuales.length === 0) {
            const item = document.createElement('button');
            item.className = 'track-option-btn activo';
            item.textContent = 'Audio Principal (Predeterminado)';
            item.addEventListener('click', cerrarMenuTracksPopup);
            menuTracksPopup.appendChild(item);
        } else {
            pistasAudioActuales.forEach((track, idx) => {
                const btn = document.createElement('button');
                btn.className = `track-option-btn ${idx === indiceAudioSeleccionado ? 'activo' : ''}`;
                btn.textContent = formatearEtiquetaPista(track, idx + 1, 'Audio');
                btn.addEventListener('click', async () => {
                    cerrarMenuTracksPopup();
                    if (indiceAudioSeleccionado !== idx) {
                        indiceAudioSeleccionado = idx;
                        if (usandoMotorMPVNativo && window.IntinetNative) {
                            const idMpv = Number(track.id) || (idx + 1);
                            window.IntinetNative.mpvSetAudioTrack(idMpv);
                        } else {
                            const segundoActual = Math.floor(obtenerTiempoActualVideo());
                            await aplicarFuenteDeVideoYAudio(videoActualRuta, segundoActual);
                        }
                    }
                });
                menuTracksPopup.appendChild(btn);
            });
        }
    } else {
        const sizeBox = document.createElement('div');
        sizeBox.className = 'sub-size-controls';
        sizeBox.innerHTML = `
            <span class="sub-size-label">Tamaño de letra</span>
            <div class="sub-size-btns">
                <button type="button" id="btn-sub-smaller" class="sub-size-btn" title="Disminuir tamaño">A-</button>
                <span id="lbl-sub-size-val" class="sub-size-value">${Math.round(escalaSubtitulosActual * 100)}%</span>
                <button type="button" id="btn-sub-bigger" class="sub-size-btn" title="Aumentar tamaño">A+</button>
            </div>
        `;
        menuTracksPopup.appendChild(sizeBox);

        const btnSmaller = sizeBox.querySelector('#btn-sub-smaller');
        const btnBigger = sizeBox.querySelector('#btn-sub-bigger');
        if (btnSmaller) {
            btnSmaller.addEventListener('click', (ev) => {
                ev.stopPropagation();
                aplicarEscalaSubtitulos(escalaSubtitulosActual - 0.1);
            });
        }
        if (btnBigger) {
            btnBigger.addEventListener('click', (ev) => {
                ev.stopPropagation();
                aplicarEscalaSubtitulos(escalaSubtitulosActual + 0.1);
            });
        }

        const btnOff = document.createElement('button');
        btnOff.className = `track-option-btn ${indiceSubSeleccionado === -1 ? 'activo' : ''}`;
        btnOff.textContent = 'Desactivados';
        btnOff.addEventListener('click', () => {
            indiceSubSeleccionado = -1;
            detenerRefrescoSubtituloProgresivo();
            cuesSubtitulosActivos = [];
            if (customSubtitleOverlay) {
                customSubtitleOverlay.innerHTML = '';
                customSubtitleOverlay.classList.add('oculta');
            }
            if (usandoMotorMPVNativo && window.IntinetNative) {
                window.IntinetNative.mpvSetSubtitleTrack(0);
            } else {
                actualizarSubtituloEnPantalla();
            }
            cerrarMenuTracksPopup();
        });
        menuTracksPopup.appendChild(btnOff);

        pistasSubActuales.forEach((track, idx) => {
            const btn = document.createElement('button');
            btn.className = `track-option-btn ${idx === indiceSubSeleccionado ? 'activo' : ''}`;
            btn.textContent = formatearEtiquetaPista(track, idx + 1, 'Subtítulo');
            btn.addEventListener('click', async () => {
                indiceSubSeleccionado = idx;
                cerrarMenuTracksPopup();
                if (usandoMotorMPVNativo && window.IntinetNative) {
                    const idMpv = Number(track.id) || (idx + 1);
                    window.IntinetNative.mpvSetSubtitleTrack(idMpv);
                } else {
                    await cargarSubtituloSeleccionado(videoActualRuta, idx, false);
                }
            });
            menuTracksPopup.appendChild(btn);
        });
    }

    menuTracksPopup.classList.remove('oculta');
    const btnActivo = menuTracksPopup.querySelector('.track-option-btn.activo') || menuTracksPopup.querySelector('.track-option-btn');
    if (btnActivo && modoNavegacionTV) {
        btnActivo.focus({ preventScroll: true });
    }
}

if (btnAudioTracks) {
    btnAudioTracks.addEventListener('click', (e) => {
        e.stopPropagation();
        abrirMenuSeleccionTracks('audio');
    });
}

if (btnSubTracks) {
    btnSubTracks.addEventListener('click', (e) => {
        e.stopPropagation();
        abrirMenuSeleccionTracks('subs');
    });
}

function mostrarModalLoginConFoco() {
    if (!modalLogin) return;
    modalLogin.classList.remove('oculta');
    setTimeout(() => {
        if (inLoginUser) {
            inLoginUser.focus({ preventScroll: true });
        }
    }, 80);
}

if (inLoginUser) {
    inLoginUser.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            if (inLoginUser.value.trim() && btnEntrar) {
                btnEntrar.focus({ preventScroll: true });
            } else {
                inLoginUser.click();
            }
        }
    });
}

if (inLoginPass) {
    inLoginPass.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            if (btnEntrar) {
                btnEntrar.focus({ preventScroll: true });
            }
        }
    });
}

// =========================================================================
//    FAVORITOS SINCRONIZADOS POR USUARIO EN USB / SERVIDOR
// =========================================================================
async function cargarFavoritosUsuario() {
    if (!usuarioActual) {
        favoritosUsuarioSet.clear();
        return;
    }
    try {
        const lista = await peticionAPI('/api/favoritos', 'GET', null, { usuario: usuarioActual });
        if (Array.isArray(lista)) {
            favoritosUsuarioSet = new Set(lista.map((x) => String(x).trim().toLowerCase()));
        }
    } catch (err) {}
}

function esColeccionFavorita(nombreColeccion) {
    if (!nombreColeccion) return false;
    return favoritosUsuarioSet.has(String(nombreColeccion).trim().toLowerCase());
}

async function alternarFavoritoColeccion(col, botonEstrellaEl) {
    if (!col || !col.nombre || !usuarioActual) return;
    const keyLower = String(col.nombre).trim().toLowerCase();
    const eraFav = favoritosUsuarioSet.has(keyLower);

    if (eraFav) favoritosUsuarioSet.delete(keyLower);
    else favoritosUsuarioSet.add(keyLower);

    const ahoraFav = !eraFav;
    if (botonEstrellaEl) {
        botonEstrellaEl.classList.toggle('es-favorito', ahoraFav);
        botonEstrellaEl.innerHTML = ahoraFav ? SVG_STAR_FILLED : SVG_STAR_OUTLINE;
        botonEstrellaEl.title = ahoraFav ? 'Quitar de Favoritos' : 'Añadir a Favoritos';
    }

    await peticionAPI('/api/favoritos', 'POST', {
        usuario: usuarioActual,
        serie: col.nombre,
        rutaRaiz: col.rutaRaiz || ''
    }).catch(() => {});
}

// =========================================================================
//    INDICADORES DE SALTO EXPONENCIAL LIMPIOS (+5s / -5s)
// =========================================================================
function asegurarComponentesVisualesReproductor() {
    if (!videoContainer) return;

    if (!document.getElementById('seek-feedback-izq')) {
        const izq = document.createElement('div');
        izq.id = 'seek-feedback-izq';
        izq.className = 'seek-feedback seek-left oculta';
        videoContainer.appendChild(izq);
    }
    if (!document.getElementById('seek-feedback-der')) {
        const der = document.createElement('div');
        der.id = 'seek-feedback-der';
        der.className = 'seek-feedback seek-right oculta';
        videoContainer.appendChild(der);
    }

    const box = document.getElementById('scrub-preview-box');
    if (box) box.classList.add('oculta');
}

function ocultarIndicadoresSalto() {
    if (timerOcultarIndicadorSalto) {
        clearTimeout(timerOcultarIndicadorSalto);
        timerOcultarIndicadorSalto = null;
    }
    const elIzq = document.getElementById('seek-feedback-izq');
    const elDer = document.getElementById('seek-feedback-der');
    if (elIzq) elIzq.classList.add('oculta');
    if (elDer) elDer.classList.add('oculta');
}

// =========================================================================
//    SALTO EXPONENCIAL (5s -> 10s -> 20s -> 40s...) COMPATIBLE CON LIBMPV
// =========================================================================
let timerDebounceSeekRemux = null;
let tiempoVirtualObjetivoSeek = null;

function saltarATiempoEnVideo(segundoDestino) {
    const duracion = obtenerDuracionActualVideo();
    const segSeguro = Math.max(0, duracion > 0 ? Math.min(duracion - 1, segundoDestino) : segundoDestino);

    if (usandoMotorMPVNativo && window.IntinetNative) {
        mpvTiempoActualJS = segSeguro;
        window.IntinetNative.mpvSeekTo(segSeguro);
        if (duracion > 0 && progressBar) {
            progressBar.style.width = `${(segSeguro / duracion) * 100}%`;
        }
        if (timeDisplay) {
            timeDisplay.textContent = `${formatoTiempo(segSeguro)} / ${formatoTiempo(duracion)}`;
        }
        return;
    }

    if (!videoPlayer) return;

    if (!usandoRemuxActual) {
        videoPlayer.currentTime = segSeguro;
        if (indiceSubSeleccionado >= 0) {
            subtituloCubiertoHasta = 0;
            cargarSubtituloSeleccionado(videoActualRuta, indiceSubSeleccionado, true);
        }
        actualizarSubtituloEnPantalla();
        return;
    }

    offsetTiempoRemux = segSeguro;
    if (duracion > 0 && progressBar) {
        progressBar.style.width = `${(segSeguro / duracion) * 100}%`;
    }
    if (timeDisplay) {
        timeDisplay.textContent = `${formatoTiempo(segSeguro)} / ${formatoTiempo(duracion)}`;
    }
    actualizarSubtituloEnPantalla();

    if (timerDebounceSeekRemux) clearTimeout(timerDebounceSeekRemux);
    timerDebounceSeekRemux = setTimeout(() => {
        tiempoVirtualObjetivoSeek = null;
        aplicarFuenteDeVideoYAudio(videoActualRuta, Math.floor(segSeguro));
        if (indiceSubSeleccionado >= 0) {
            subtituloCubiertoHasta = 0;
            cargarSubtituloSeleccionado(videoActualRuta, indiceSubSeleccionado, true);
        }
    }, 380);
}

function ejecutarSaltoExponencial(direccion) {
    asegurarComponentesVisualesReproductor();

    if (direccionSaltoActual === direccion && pasoSaltoExponencial > 0) {
        pasoSaltoExponencial = pasoSaltoExponencial * 2;
    } else {
        direccionSaltoActual = direccion;
        pasoSaltoExponencial = 5;
    }

    if (timerResetSalto) clearTimeout(timerResetSalto);
    timerResetSalto = setTimeout(() => {
        pasoSaltoExponencial = 0;
        direccionSaltoActual = 0;
    }, 900);

    const duracion = obtenerDuracionActualVideo();
    const baseTiempo = tiempoVirtualObjetivoSeek !== null ? tiempoVirtualObjetivoSeek : obtenerTiempoActualVideo();
    const nuevoTiempo = direccion > 0
        ? Math.min(duracion > 0 ? duracion : Infinity, baseTiempo + pasoSaltoExponencial)
        : Math.max(0, baseTiempo - pasoSaltoExponencial);

    if (usandoRemuxActual && !usandoMotorMPVNativo) {
        tiempoVirtualObjetivoSeek = nuevoTiempo;
    }

    saltarATiempoEnVideo(nuevoTiempo);

    if (duracion > 0 && progressBar) {
        const porc = (nuevoTiempo / duracion) * 100;
        progressBar.style.width = `${porc}%`;
        if (timeDisplay) {
            timeDisplay.textContent = `${formatoTiempo(nuevoTiempo)} / ${formatoTiempo(duracion)}`;
        }
    }

    mostrarAnimacionSalto(direccion, pasoSaltoExponencial);
}

function mostrarAnimacionSalto(direccion, segundosSalto) {
    const elIzq = document.getElementById('seek-feedback-izq');
    const elDer = document.getElementById('seek-feedback-der');
    const objetivo = direccion > 0 ? elDer : elIzq;
    const opuesto = direccion > 0 ? elIzq : elDer;

    if (opuesto) opuesto.classList.add('oculta');
    if (!objetivo) return;

    objetivo.textContent = direccion > 0 ? `+${segundosSalto} s` : `-${segundosSalto} s`;
    objetivo.classList.remove('oculta');

    if (timerOcultarIndicadorSalto) clearTimeout(timerOcultarIndicadorSalto);
    timerOcultarIndicadorSalto = setTimeout(() => {
        objetivo.classList.add('oculta');
    }, 750);
}

window.onCarpetaAndroidAgregada = function () {
    if (btnAddFolder) btnAddFolder.disabled = false;
    cargarCarpetas();
};

window.onPortadaAndroidAsignada = function () {
    cargarBiblioteca();
};

window.onProgresoSubidaNativaAndroid = function (nombreArchivo, porcentaje, finalizado, huboError) {
    if (boxProgresoSubida) boxProgresoSubida.classList.remove('oculta');
    if (barraProgresoSubida) barraProgresoSubida.style.width = `${porcentaje}%`;

    if (!finalizado) {
        if (btnSeleccionarArchivos) btnSeleccionarArchivos.disabled = true;
        if (textoProgresoSubida) {
            textoProgresoSubida.textContent = `Enviando "${nombreArchivo}"... ${porcentaje}%`;
        }
    } else {
        if (btnSeleccionarArchivos) btnSeleccionarArchivos.disabled = false;
        if (huboError) {
            if (textoProgresoSubida) textoProgresoSubida.textContent = 'Error al enviar el archivo';
            alert('Ocurrió un error al transferir el archivo.');
        } else {
            if (textoProgresoSubida) textoProgresoSubida.textContent = 'Archivos enviados correctamente';
            cargarListaTransferencias();
        }
        setTimeout(() => {
            if (boxProgresoSubida) boxProgresoSubida.classList.add('oculta');
        }, 2000);
    }
};

window.manejarTeclaMultimediaNativa = function (accion) {
    const repAbierto = modalReproductor && !modalReproductor.classList.contains('oculta');
    if (!repAbierto) return;

    if (accion === 'TOGGLE') {
        alternarPlayPausa(false);
    } else if (accion === 'PLAY') {
        if (usandoMotorMPVNativo && window.IntinetNative) window.IntinetNative.mpvSetPause(false);
        else if (videoPlayer && videoPlayer.paused) videoPlayer.play().catch(() => {});
    } else if (accion === 'PAUSE') {
        if (usandoMotorMPVNativo && window.IntinetNative) window.IntinetNative.mpvSetPause(true);
        else if (videoPlayer && !videoPlayer.paused) videoPlayer.pause();
    } else if (accion === 'NEXT') {
        if (btnNextVideo && btnNextVideo.style.visibility !== 'hidden') btnNextVideo.click();
    } else if (accion === 'PREV') {
        if (btnPrevVideo && btnPrevVideo.style.visibility !== 'hidden') btnPrevVideo.click();
    } else if (accion === 'FF') {
        ejecutarSaltoExponencial(1);
    } else if (accion === 'RW') {
        ejecutarSaltoExponencial(-1);
    }
};

function configurarMediaSession() {
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        try {
            navigator.mediaSession.setActionHandler('play', () => {
                if (usandoMotorMPVNativo && window.IntinetNative) window.IntinetNative.mpvSetPause(false);
                else if (videoPlayer && videoPlayer.paused) videoPlayer.play().catch(() => {});
            });
            navigator.mediaSession.setActionHandler('pause', () => {
                if (usandoMotorMPVNativo && window.IntinetNative) window.IntinetNative.mpvSetPause(true);
                else if (videoPlayer && !videoPlayer.paused) videoPlayer.pause();
            });
            navigator.mediaSession.setActionHandler('previoustrack', () => {
                if (btnPrevVideo && btnPrevVideo.style.visibility !== 'hidden') btnPrevVideo.click();
            });
            navigator.mediaSession.setActionHandler('nexttrack', () => {
                if (btnNextVideo && btnNextVideo.style.visibility !== 'hidden') btnNextVideo.click();
            });
            navigator.mediaSession.setActionHandler('seekbackward', () => {
                ejecutarSaltoExponencial(-1);
            });
            navigator.mediaSession.setActionHandler('seekforward', () => {
                ejecutarSaltoExponencial(1);
            });
        } catch (err) {}
    }
}

window.manejarBotonAtrasNativo = function () {
    if (modalLectorManga && !modalLectorManga.classList.contains('oculta')) {
        if (controlesMangaVisibles) {
            ocultarControlesMangaOverlay();
        } else if (btnCerrarManga) {
            btnCerrarManga.click();
        }
        return true;
    }
    if (modalVisorFoto && !modalVisorFoto.classList.contains('oculta')) {
        if (btnCerrarFoto) btnCerrarFoto.click();
        return true;
    }
    if (modalReproductor && !modalReproductor.classList.contains('oculta')) {
        if (menuTracksPopup && !menuTracksPopup.classList.contains('oculta')) {
            cerrarMenuTracksPopup();
            return true;
        }
        if (controlesPlayerVisibles) {
            ocultarControlesOverlay();
        } else if (btnCerrarReproductor) {
            btnCerrarReproductor.click();
        }
        return true;
    }
    if (modalHistorialChk && !modalHistorialChk.classList.contains('oculta')) {
        modalHistorialChk.classList.add('oculta');
        return true;
    }
    if (modalGestion && !modalGestion.classList.contains('oculta')) {
        modalGestion.classList.add('oculta');
        return true;
    }
    if (searchBarWrap && !searchBarWrap.classList.contains('oculta')) {
        cerrarBuscadorGlobal();
        return true;
    }
    const btnVolver = document.getElementById('btn-volver');
    if (btnVolver) {
        btnVolver.click();
        return true;
    }
    if (seccionActiva !== 'home') {
        cambiarSeccionPrincipal('home');
        return true;
    }
    return false;
};

// =========================================================================
//    BUSCADOR SUPERIOR EN TIEMPO REAL
// =========================================================================
function cerrarBuscadorGlobal() {
    textoFiltroBusqueda = '';
    if (inGlobalSearch) inGlobalSearch.value = '';
    if (searchBarWrap) searchBarWrap.classList.add('oculta');
    if (btnToggleSearch) btnToggleSearch.classList.remove('activo');
    aplicarFiltroBusquedaActual();
}

function aplicarFiltroBusquedaActual() {
    if (seccionActiva === 'home') {
        dibujarGaleriaRecienteHome();
    } else if (seccionActiva === 'videos' || seccionActiva === 'fotos') {
        if (!nombreColeccionAbierta) {
            dibujarColecciones(false);
        }
    }
}

if (btnToggleSearch) {
    btnToggleSearch.addEventListener('click', () => {
        if (!searchBarWrap) return;
        const oculto = searchBarWrap.classList.toggle('oculta');
        btnToggleSearch.classList.toggle('activo', !oculto);
        if (!oculto && inGlobalSearch) {
            inGlobalSearch.focus();
        } else {
            cerrarBuscadorGlobal();
        }
    });
}

if (inGlobalSearch) {
    inGlobalSearch.addEventListener('input', () => {
        textoFiltroBusqueda = inGlobalSearch.value.trim().toLowerCase();
        aplicarFiltroBusquedaActual();
    });
}

if (btnClearSearch) {
    btnClearSearch.addEventListener('click', cerrarBuscadorGlobal);
}

// =========================================================================
//    NAVEGACIÓN ENTRE CATEGORÍAS: INICIO | BIBLIOTECA | TRANSFERIR | SERVER
// =========================================================================
function cambiarSeccionPrincipal(nuevaSeccion, nombreSerieParaAbrirDirecto = null) {
    seccionActiva = nuevaSeccion;
    nombreColeccionAbierta = null;
    coleccionPendienteAbrir = nombreSerieParaAbrirDirecto;
    ultimoIndiceSerieSeleccionada = -1;
    ultimoNombreSerieSeleccionada = null;
    ultimoScrollColecciones = 0;

    const enBiblioteca = nuevaSeccion === 'videos' || nuevaSeccion === 'fotos';

    if (menuHome) menuHome.classList.toggle('menu-activo', nuevaSeccion === 'home');
    if (menuInicio) menuInicio.classList.toggle('menu-activo', enBiblioteca);
    if (menuTransferencias) menuTransferencias.classList.toggle('menu-activo', nuevaSeccion === 'transferencias');
    if (navBottomServer) navBottomServer.classList.toggle('menu-activo', nuevaSeccion === 'server');

    if (subtabsBiblioteca) subtabsBiblioteca.classList.toggle('oculta', !enBiblioteca);
    if (subtabVideos) subtabVideos.classList.toggle('activo', nuevaSeccion === 'videos');
    if (subtabFotos) subtabFotos.classList.toggle('activo', nuevaSeccion === 'fotos');

    if (seccionHome) seccionHome.classList.toggle('oculta', nuevaSeccion !== 'home');
    if (seccionGaleriaMultimedia) seccionGaleriaMultimedia.classList.toggle('oculta', !enBiblioteca);
    if (seccionTransferencias) seccionTransferencias.classList.toggle('oculta', nuevaSeccion !== 'transferencias');
    if (seccionServer) seccionServer.classList.toggle('oculta', nuevaSeccion !== 'server');

    if (topbarMainTitle) {
        if (nuevaSeccion === 'home') topbarMainTitle.textContent = 'Inicio';
        else if (enBiblioteca) topbarMainTitle.textContent = 'Biblioteca';
        else if (nuevaSeccion === 'transferencias') topbarMainTitle.textContent = 'Transferir';
        else if (nuevaSeccion === 'server') topbarMainTitle.textContent = 'Server';
    }

    actualizarUI();

    if (mainScrollContent) {
        mainScrollContent.scrollTop = 0;
    }

    if (nuevaSeccion === 'home') {
        cargarDashboardHome();
    } else if (nuevaSeccion === 'transferencias') {
        cargarListaTransferencias();
    } else if (nuevaSeccion === 'server') {
        cargarDatosSeccionServer();
    } else {
        if (tituloSeccionPrincipal) {
            tituloSeccionPrincipal.textContent = nuevaSeccion === 'fotos'
                ? 'Mangas e imágenes'
                : 'Series y videos';
        }
        cargarCarpetas();
    }
}

if (subtabVideos) {
    subtabVideos.addEventListener('click', () => cambiarSeccionPrincipal('videos'));
}
if (subtabFotos) {
    subtabFotos.addEventListener('click', () => cambiarSeccionPrincipal('fotos'));
}
if (navBottomServer) {
    navBottomServer.addEventListener('click', () => cambiarSeccionPrincipal('server'));
}

async function cargarDatosSeccionServer() {
    if (usarModoLocal() && esAdminReal()) {
        peticionAPI('/api/config', 'GET').then((config) => {
            if (!config) return;
            const net = config.network || {};
            if (config.internalBaseUrl) urlServidorInternoDesktop = config.internalBaseUrl;
            actualizarEstadoVisualServidor(config.serverRunning, {
                port: net.port,
                localIP: config.localIP,
                localName: net.localName
            });
            if (inLocalName && !inLocalName.value) inLocalName.value = net.localName || '';
            if (inPort && !inPort.value) inPort.value = net.port || '';
        }).catch(() => {});
    }
}

// =========================================================================
//    MENÚ DE INICIO (CONTINUAR VIENDO + FAVORITOS)
// =========================================================================
function obtenerUrlMiniaturaVideoGeneral(rutaItem) {
    if (cacheMiniaturasLocal.has(rutaItem)) {
        return cacheMiniaturasLocal.get(rutaItem);
    }
    if (esElectronFisico && usarModoLocal()) {
        return '';
    }
    if (esAndroidNativo && usarModoLocal() && window.IntinetNative && typeof window.IntinetNative.obtenerUrlMiniaturaLocal === 'function') {
        return window.IntinetNative.obtenerUrlMiniaturaLocal(rutaItem);
    }
    return `${obtenerBaseURL()}/api/miniatura?ruta=${encodeURIComponent(rutaItem)}&v=4`;
}

async function cargarDashboardHome() {
    if (!usuarioActual) return;

    try {
        const [bibVideos, bibMangas, histData] = await Promise.all([
            peticionAPI('/api/biblioteca', 'GET', null, { usuario: usuarioActual }).catch(() => []),
            peticionAPI('/api/fotos', 'GET', null, { usuario: usuarioActual }).catch(() => []),
            peticionAPI('/api/historial', 'GET', null, { usuario: usuarioActual }).catch(() => []),
            cargarFavoritosUsuario()
        ]);

        catalogoVideosCache = Array.isArray(bibVideos) ? bibVideos : [];
        catalogoMangasCache = Array.isArray(bibMangas) ? bibMangas : [];
        bibliotecaGlobal = catalogoVideosCache;

        dibujarCarruselHistorialHome(Array.isArray(histData) ? histData : []);
        dibujarGaleriaRecienteHome();
    } catch (err) {}
}

function resolverItemHistorialConSaltoSiguiente(itemOriginal) {
    const item = { ...itemOriginal };
    const esManga = esArchivoManga(item.videoNombre || item.rutaVideo || '');
    const tiempo = Number(item.tiempo) || 0;
    const duracion = Number(item.duracion) || 0;
    const casiTerminado = esManga
        ? Boolean(item.visto)
        : ((duracion > 0 && (duracion - tiempo) <= 180) || Boolean(item.visto));

    if (!casiTerminado) return item;

    const fuenteCatalogo = esManga ? catalogoMangasCache : catalogoVideosCache;
    const col = fuenteCatalogo.find((c) => c.nombre === item.serieNombre) ||
        fuenteCatalogo.find((c) => c.videos && c.videos.some((v) => v.rutaAbsoluta === item.rutaVideo));

    if (col && Array.isArray(col.videos)) {
        const idx = col.videos.findIndex((v) => v.rutaAbsoluta === item.rutaVideo || v.nombre === item.videoNombre);
        if (idx !== -1 && (idx + 1) < col.videos.length) {
            const sig = col.videos[idx + 1];
            item.rutaVideo = sig.rutaAbsoluta;
            item.videoNombre = sig.nombre;
            item.tiempo = 0;
            item.duracion = 0;
            item.visto = false;
            item.esSiguienteAutomatico = true;
        }
    }
    return item;
}

function dibujarCarruselHistorialHome(listaHistorial) {
    if (!listaHistorialHome) return;
    listaHistorialHome.innerHTML = '';

    if (!listaHistorial || listaHistorial.length === 0) {
        listaHistorialHome.innerHTML = `
            <div style="background:var(--bg-card); border:1px solid var(--border-subtle); border-radius:8px; padding:18px; color:var(--text-muted); font-size:0.86rem; grid-column: 1 / -1;">
                Sin episodios o mangas recientes en curso.
            </div>`;
        return;
    }

    const fragment = document.createDocumentFragment();

    listaHistorial.forEach((rawItem, idx) => {
        const item = resolverItemHistorialConSaltoSiguiente(rawItem);
        const esManga = esArchivoManga(item.videoNombre || item.rutaVideo || '');
        const card = document.createElement('div');
        card.className = 'video-card history-card';
        card.tabIndex = 0;

        const tiempo = Number(item.tiempo) || 0;
        const duracion = Number(item.duracion) || 0;
        const porc = duracion > 0 ? Math.min(100, Math.round((tiempo / duracion) * 100)) : (tiempo > 1 ? 35 : 0);

        let textoTiempo = '';
        if (esManga) {
            if (item.esSiguienteAutomatico || tiempo <= 1) {
                textoTiempo = 'Siguiente capítulo (Pág. 1)';
            } else if (duracion > 0) {
                textoTiempo = `Página ${Math.floor(tiempo)} de ${Math.floor(duracion)}`;
            } else {
                textoTiempo = `Página ${Math.floor(tiempo)}`;
            }
        } else {
            if (item.esSiguienteAutomatico || tiempo === 0) {
                textoTiempo = 'Siguiente episodio (00:00)';
            } else if (duracion > 0) {
                textoTiempo = `${formatoTiempo(tiempo)} / ${formatoTiempo(duracion)}`;
            } else {
                textoTiempo = `En ${formatoTiempo(tiempo)}`;
            }
        }

        let thumbUrl = '';
        if (esManga) {
            const colM = catalogoMangasCache.find((c) => c.nombre === item.serieNombre);
            thumbUrl = colM && colM.portada ? obtenerUrlPortada(colM.portada, colM.portadaVersion) : obtenerUrlMiniaturaVideoGeneral(item.rutaVideo);
        } else {
            thumbUrl = obtenerUrlMiniaturaVideoGeneral(item.rutaVideo);
        }

        card.innerHTML = `
            <div class="history-thumb-wrap">
                <img id="hist-img-${idx}" src="${PIXEL_TRANSPARENTE}" loading="lazy" decoding="async" class="history-thumb-img">
                <div class="history-progress-bar-bg">
                    <div class="history-progress-bar-fill" style="width: ${porc}%;"></div>
                </div>
            </div>
            <div style="padding: 10px 12px;">
                <div style="font-size: 0.72rem; color: var(--lavender-primary); font-weight: 700; text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                    ${item.serieNombre || (esManga ? 'Manga' : 'Serie')}
                </div>
                <div class="video-titulo" style="font-size: 0.86rem; margin: 3px 0; -webkit-line-clamp: 1; line-clamp: 1;">${item.videoNombre}</div>
                <div style="font-size: 0.75rem; color: ${tiempo === 0 ? 'var(--lavender-primary)' : 'var(--text-muted)'}; font-family: monospace;">${textoTiempo}</div>
            </div>
        `;

        const imgEl = card.querySelector(`#hist-img-${idx}`);
        if (esElectronFisico && usarModoLocal() && !thumbUrl) {
            peticionAPI('/api/miniatura', 'GET', null, { ruta: item.rutaVideo }).then((res) => {
                if (res && res.success && imgEl) {
                    const u = convertirRutaArchivoUrl(res.ruta);
                    cacheMiniaturasLocal.set(item.rutaVideo, u);
                    imgEl.src = u;
                }
            });
        } else if (esManga && imgEl && thumbUrl) {
            imgEl.src = thumbUrl;
        } else if (imgEl) {
            cargarMiniaturaSegura(imgEl, thumbUrl, item.rutaVideo);
        }

        card.addEventListener('focus', () => asegurarVisibilidadScroll(card));

        const retomarContenido = () => {
            if (esManga) {
                const colM = catalogoMangasCache.find((c) => c.nombre === item.serieNombre) ||
                    catalogoMangasCache.find((c) => c.videos && c.videos.some((v) => v.rutaAbsoluta === item.rutaVideo));
                if (colM) {
                    coleccionActual = colM;
                    const mIdx = colM.videos.findIndex((v) => v.rutaAbsoluta === item.rutaVideo);
                    indexMangaActual = mIdx !== -1 ? mIdx : 0;
                } else {
                    coleccionActual = null;
                    indexMangaActual = -1;
                }
                abrioVideoDesdeHome = true;
                abrirLectorManga(item.rutaVideo, item.videoNombre);
            } else {
                const colV = catalogoVideosCache.find((c) => c.nombre === item.serieNombre) ||
                    catalogoVideosCache.find((c) => c.videos && c.videos.some((v) => v.rutaAbsoluta === item.rutaVideo));
                if (colV) {
                    coleccionActual = colV;
                    const vIdx = colV.videos.findIndex((v) => v.rutaAbsoluta === item.rutaVideo);
                    indexVideoActual = vIdx !== -1 ? vIdx : 0;
                } else {
                    coleccionActual = null;
                    indexVideoActual = -1;
                }
                abrioVideoDesdeHome = true;
                iniciarReproduccion(item.rutaVideo, item.videoNombre);
            }
        };

        card.addEventListener('click', retomarContenido);
        card.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                retomarContenido();
            }
        });

        fragment.appendChild(card);
    });

    listaHistorialHome.appendChild(fragment);
}

function dibujarGaleriaRecienteHome() {
    if (!homeGaleriaReciente) return;
    homeGaleriaReciente.innerHTML = '';

    const combinadas = [
        ...catalogoVideosCache.map((c) => ({ ...c, _tipoCategoria: 'videos' })),
        ...catalogoMangasCache.map((c) => ({ ...c, _tipoCategoria: 'fotos' }))
    ];

    const soloFavoritos = combinadas.filter((c) => esColeccionFavorita(c.nombre));

    const listaFiltrada = textoFiltroBusqueda
        ? soloFavoritos.filter((c) => c.nombre.toLowerCase().includes(textoFiltroBusqueda))
        : soloFavoritos;

    if (listaFiltrada.length === 0) {
        homeGaleriaReciente.innerHTML = `
            <div style="background:var(--bg-card); border:1px solid var(--border-subtle); border-radius:8px; padding:18px; color:var(--text-muted); font-size:0.86rem; grid-column: 1 / -1;">
                Aún no tienes series o mangas en Favoritos. Entra a cualquier anime o manga en Biblioteca y toca la estrella junto a su nombre.
            </div>`;
        return;
    }

    const fragment = document.createDocumentFragment();
    listaFiltrada.forEach((coleccion) => {
        const card = crearTarjetaPortadaMihon(coleccion, false, () => {
            const seccionDestino = coleccion._tipoCategoria === 'fotos' ? 'fotos' : 'videos';
            cambiarSeccionPrincipal(seccionDestino, coleccion.nombre);
        });
        fragment.appendChild(card);
    });
    homeGaleriaReciente.appendChild(fragment);
}

// =========================================================================
//    POPUP GESTOR DE HISTORIAL CON BORRADO COMPLETO DE MINUTOS Y ESTADO VISTO
// =========================================================================
function limpiarProgresoEnCachePorRutaOSerie(rutaVideo, serieNombre = '') {
    cacheProgresoRAM.delete(`${usuarioActual}::${rutaVideo}`);
    const serieLimpia = String(serieNombre || '').trim().toLowerCase();
    if (!serieLimpia) return;

    const todasColecciones = [...catalogoVideosCache, ...catalogoMangasCache, ...bibliotecaGlobal];
    todasColecciones.forEach((col) => {
        if (col && String(col.nombre || '').trim().toLowerCase() === serieLimpia && Array.isArray(col.videos)) {
            col.videos.forEach((v) => {
                if (v && v.rutaAbsoluta) {
                    cacheProgresoRAM.delete(`${usuarioActual}::${v.rutaAbsoluta}`);
                }
            });
        }
    });
}

async function refrescarVistaTrasBorradoHistorial() {
    if (seccionActiva === 'home') {
        await cargarDashboardHome();
    } else if (seccionActiva === 'videos' || seccionActiva === 'fotos') {
        await cargarBiblioteca(true);
    }
}

async function abrirModalHistorialCheckboxes() {
    if (!modalHistorialChk || !listaHistorialCheckboxes) return;
    modalHistorialChk.classList.remove('oculta');
    await renderizarListaHistorialCheckboxes();
}

async function renderizarListaHistorialCheckboxes() {
    if (!listaHistorialCheckboxes) return;
    listaHistorialCheckboxes.innerHTML = '<div style="color:var(--text-muted); padding:14px;">Cargando historial...</div>';
    try {
        const hist = await peticionAPI('/api/historial', 'GET', null, { usuario: usuarioActual });
        if (!Array.isArray(hist) || hist.length === 0) {
            listaHistorialCheckboxes.innerHTML = '<div style="color:var(--text-muted); padding:18px; text-align:center;">El historial está vacío.</div>';
            return;
        }

        listaHistorialCheckboxes.innerHTML = '';
        const fragment = document.createDocumentFragment();
        hist.forEach((item) => {
            const row = document.createElement('label');
            row.className = 'hist-chk-row';
            row.style.cursor = 'pointer';
            row.innerHTML = `
                <div style="display:flex; align-items:center; gap:12px; min-width:0; flex:1;">
                    <input type="checkbox" class="chk-lavender chk-hist-item" data-ruta="${encodeURIComponent(item.rutaVideo)}" data-serie="${encodeURIComponent(item.serieNombre || '')}">
                    <div style="min-width:0;">
                        <div style="font-size:0.74rem; color:var(--lavender-primary); font-weight:700;">${item.serieNombre || 'Serie'}</div>
                        <div style="font-size:0.9rem; color:var(--text-main); font-weight:600; word-break:break-all;">${item.videoNombre}</div>
                    </div>
                </div>
            `;
            fragment.appendChild(row);
        });
        listaHistorialCheckboxes.appendChild(fragment);
    } catch (err) {
        listaHistorialCheckboxes.innerHTML = '<div style="color:var(--danger); padding:14px;">Error al cargar el historial.</div>';
    }
}

if (btnAbrirHistorialChk) {
    btnAbrirHistorialChk.addEventListener('click', abrirModalHistorialCheckboxes);
}
if (btnCerrarHistorialChk) {
    btnCerrarHistorialChk.addEventListener('click', () => {
        if (modalHistorialChk) modalHistorialChk.classList.add('oculta');
    });
}
if (btnHistBorrarSeleccionados) {
    btnHistBorrarSeleccionados.addEventListener('click', async () => {
        const elementosChk = Array.from(document.querySelectorAll('.chk-hist-item:checked'));
        if (elementosChk.length === 0) return;

        for (const el of elementosChk) {
            const ruta = decodeURIComponent(el.getAttribute('data-ruta') || '');
            const serie = decodeURIComponent(el.getAttribute('data-serie') || '');
            if (ruta) {
                limpiarProgresoEnCachePorRutaOSerie(ruta, serie);
                await peticionAPI('/api/historial', 'DELETE', {
                    usuario: usuarioActual,
                    rutaVideo: ruta
                });
            }
        }
        await renderizarListaHistorialCheckboxes();
        await refrescarVistaTrasBorradoHistorial();
    });
}
if (btnHistBorrarTodo) {
    btnHistBorrarTodo.addEventListener('click', async () => {
        const elementosChk = Array.from(document.querySelectorAll('.chk-hist-item'));
        if (elementosChk.length === 0) return;
        if (!confirm('¿Borrar toda la actividad de Continuar viendo y reiniciar el progreso guardado de tus series?')) return;

        cacheProgresoRAM.clear();
        await peticionAPI('/api/historial', 'DELETE', {
            usuario: usuarioActual,
            borrarTodo: true
        });
        await renderizarListaHistorialCheckboxes();
        await refrescarVistaTrasBorradoHistorial();
    });
}

// =========================================================================
//    SINCRONIZACIÓN EN VIVO DEL CATÁLOGO
// =========================================================================
function iniciarMonitoreoCambiosCatalogo() {
    if (intervaloSincronizacion) clearInterval(intervaloSincronizacion);
    intervaloSincronizacion = setInterval(async () => {
        if (!usuarioActual) return;
        const repAbierto = modalReproductor && !modalReproductor.classList.contains('oculta');
        const fotoAbierta = modalVisorFoto && !modalVisorFoto.classList.contains('oculta');
        const mangaAbierto = modalLectorManga && !modalLectorManga.classList.contains('oculta');
        if (repAbierto || fotoAbierta || mangaAbierto) return;

        try {
            const ping = await peticionAPI('/api/ping', 'GET');
            if (ping && ping.catalogVersion) {
                if (ultimaVersionCatalogo !== 0 && ping.catalogVersion !== ultimaVersionCatalogo) {
                    ultimaVersionCatalogo = ping.catalogVersion;
                    if (seccionActiva === 'transferencias') {
                        await cargarListaTransferencias();
                    } else if (seccionActiva === 'home') {
                        await cargarDashboardHome();
                    } else if (seccionActiva === 'videos' || seccionActiva === 'fotos') {
                        await refrescarCatalogoEnVivo();
                    }
                } else if (ultimaVersionCatalogo === 0) {
                    ultimaVersionCatalogo = ping.catalogVersion;
                }
            }
        } catch (err) {}
    }, 3000);
}

async function refrescarCatalogoEnVivo() {
    await cargarCarpetas(true);
}

function actualizarEstadoVisualServidor(running, configExtra = {}) {
    const infoRed = document.getElementById('info-red-activa');
    if (!estadoServidor) return;

    if (btnToggleServer) {
        btnToggleServer.classList.remove('cargando');
    }

    if (running) {
        estadoServidor.textContent = 'Encendido';
        estadoServidor.style.color = 'var(--success)';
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
        estadoServidor.style.color = 'var(--danger)';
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
            badgeRemoto.textContent = servidorRemotoURL.replace(/^https?:\/\//, '');
            badgeRemoto.classList.remove('oculta');
        } else {
            badgeRemoto.classList.add('oculta');
        }
    }

    if (menuVista) {
        if (esAdminReal() && usarModoLocal()) {
            menuVista.style.display = 'inline-flex';
            menuVista.innerHTML = vistaCliente ? SVG_EYE_OFF : SVG_EYE_ON;
            menuVista.classList.toggle('activo', !vistaCliente);
            menuVista.title = vistaCliente ? 'Vista actual: Cliente (Toca para Host)' : 'Vista actual: Host (Toca para Cliente)';
        } else {
            menuVista.style.display = 'none';
            vistaCliente = true;
        }
    }

    const adVis = esAdminVisual();
    const enVistaMultimedia = (seccionActiva === 'videos' || seccionActiva === 'fotos');
    if (seccionCarpetas) {
        seccionCarpetas.style.display = (adVis && enVistaMultimedia && !nombreColeccionAbierta) ? 'block' : 'none';
    }

    if (panelServerHost) {
        panelServerHost.style.display = (esAdminReal() && usarModoLocal()) ? 'flex' : 'none';
    }
    if (menuAccesos) {
        menuAccesos.style.display = (esAdminReal() && usarModoLocal()) ? 'inline-flex' : 'none';
    }

    if (btnAbrirCarpetaTransfer) {
        if (esElectronFisico && usarModoLocal()) btnAbrirCarpetaTransfer.classList.remove('oculta');
        else btnAbrirCarpetaTransfer.classList.add('oculta');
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
//    LÓGICA DE TRANSFERENCIA DE ARCHIVOS (AUTORÍA ESTRICTA)
// =========================================================
function obtenerUrlEndpointTransferencia(rutaRelativa) {
    if (usarModoLocal()) {
        if (esAndroidNativo && window.IntinetNative && typeof window.IntinetNative.obtenerUrlBaseServidorInterno === 'function') {
            return `${window.IntinetNative.obtenerUrlBaseServidorInterno()}${rutaRelativa}`;
        }
        if (esElectronFisico && urlServidorInternoDesktop) {
            return `${urlServidorInternoDesktop}${rutaRelativa}`;
        }
    }
    return `${obtenerBaseURL()}${rutaRelativa}`;
}

async function cargarListaTransferencias() {
    if (!listaTransferencias) return;
    try {
        const lista = await peticionAPI('/api/transferencias', 'GET');
        if (!Array.isArray(lista) || lista.length === 0) {
            listaTransferencias.innerHTML = '<div style="color:var(--text-muted); text-align:center; padding: 20px; font-size:0.88rem;">No hay archivos en la bandeja de transferencias.</div>';
            return;
        }

        listaTransferencias.innerHTML = '';
        const fragment = document.createDocumentFragment();

        lista.forEach((item) => {
            const div = document.createElement('div');
            div.className = 'transfer-item';
            div.tabIndex = 0;

            const fechaStr = item.fecha ? new Date(item.fecha).toLocaleString() : '';
            const tamanoStr = formatearTamanoBytes(item.tamano);
            const propietarioStr = String(item.propietario || '').trim();
            const urlDescarga = obtenerUrlEndpointTransferencia(`/api/transferencias/descargar?nombre=${encodeURIComponent(item.nombre)}`);

            const esMio = Boolean(
                usuarioActual &&
                propietarioStr &&
                propietarioStr.toLowerCase() === usuarioActual.trim().toLowerCase()
            );

            const btnBorrarHtml = esMio
                ? `<button class="icon-btn btn-borrar-transfer" title="Eliminar mi archivo" style="color:var(--danger) !important;">${SVG_TRASH}</button>`
                : '';

            const etiquetaAutor = propietarioStr
                ? `&nbsp;•&nbsp; <span style="color:var(--lavender-primary);">Subido por: ${propietarioStr}</span>`
                : '';

            div.innerHTML = `
                <div style="display:flex; align-items:center; gap:12px; flex:1; min-width:180px;">
                    ${SVG_FILE}
                    <div style="min-width:0;">
                        <div style="font-weight:600; color:var(--text-main); word-break:break-all; font-size:0.92rem;">${item.nombre}</div>
                        <div style="font-size:0.78rem; color:var(--text-muted); margin-top:2px;">${tamanoStr} &nbsp;•&nbsp; ${fechaStr}${etiquetaAutor}</div>
                    </div>
                </div>
                <div style="display:flex; align-items:center; gap:8px;">
                    <a class="btn-descargar-archivo" href="${urlDescarga}" download="${item.nombre}">Descargar</a>
                    ${btnBorrarHtml}
                </div>
            `;

            const linkDescarga = div.querySelector('.btn-descargar-archivo');
            if (linkDescarga && esElectronFisico && usarModoLocal()) {
                linkDescarga.addEventListener('click', async (e) => {
                    e.preventDefault();
                    await peticionAPI('/api/transferencias/guardar-local-pc', 'POST', { nombre: item.nombre });
                });
            }

            const btnDel = div.querySelector('.btn-borrar-transfer');
            if (btnDel) {
                btnDel.addEventListener('click', async () => {
                    if (confirm(`¿Eliminar "${item.nombre}"?`)) {
                        const res = await peticionAPI('/api/transferencias', 'DELETE', {
                            nombre: item.nombre,
                            usuario: usuarioActual
                        });
                        if (res && res.success === false && res.message) {
                            alert(res.message);
                        }
                        cargarListaTransferencias();
                    }
                });
            }

            fragment.appendChild(div);
        });
        listaTransferencias.appendChild(fragment);
    } catch (err) {
        listaTransferencias.innerHTML = '<div style="color:var(--danger); padding:10px;">Error cargando archivos.</div>';
    }
}

function subirArchivoPorStreamHTTP(file) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const urlSubida = obtenerUrlEndpointTransferencia(
            `/api/transferencias/subir?nombre=${encodeURIComponent(file.name)}&usuario=${encodeURIComponent(usuarioActual || '')}`
        );

        xhr.open('POST', urlSubida, true);
        xhr.setRequestHeader('Content-Type', 'application/octet-stream');

        xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) {
                const porc = Math.round((e.loaded / e.total) * 100);
                if (barraProgresoSubida) barraProgresoSubida.style.width = `${porc}%`;
                if (textoProgresoSubida) textoProgresoSubida.textContent = `Enviando "${file.name}"... ${porc}%`;
            }
        };

        xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) resolve();
            else reject(new Error('Error en la subida'));
        };
        xhr.onerror = () => reject(new Error('Error de red al subir'));
        xhr.send(file);
    });
}

if (btnSeleccionarArchivos) {
    btnSeleccionarArchivos.addEventListener('click', async () => {
        if (esElectronFisico && usarModoLocal()) {
            const res = await peticionAPI('/api/transferencias/seleccionar-pc', 'GET', null, { usuario: usuarioActual });
            if (res && res.success) cargarListaTransferencias();
            return;
        }
        if (esAndroidNativo && window.IntinetNative && typeof window.IntinetNative.seleccionarArchivosTransferenciaAndroid === 'function') {
            window.IntinetNative.seleccionarArchivosTransferenciaAndroid(usuarioActual || '', servidorRemotoURL || '');
            return;
        }
        if (inFileTransfer) inFileTransfer.click();
    });
}

if (inFileTransfer) {
    inFileTransfer.addEventListener('change', async () => {
        const files = inFileTransfer.files;
        if (!files || files.length === 0) return;

        if (boxProgresoSubida) boxProgresoSubida.classList.remove('oculta');
        if (btnSeleccionarArchivos) btnSeleccionarArchivos.disabled = true;

        try {
            for (let i = 0; i < files.length; i++) {
                if (barraProgresoSubida) barraProgresoSubida.style.width = '0%';
                await subirArchivoPorStreamHTTP(files[i]);
            }
            if (textoProgresoSubida) textoProgresoSubida.textContent = 'Archivos enviados correctamente';
            await cargarListaTransferencias();
        } catch (err) {
            alert('Ocurrió un error al enviar el archivo.');
        } finally {
            inFileTransfer.value = '';
            if (btnSeleccionarArchivos) btnSeleccionarArchivos.disabled = false;
            setTimeout(() => {
                if (boxProgresoSubida) boxProgresoSubida.classList.add('oculta');
            }, 2000);
        }
    });
}

if (btnAbrirCarpetaTransfer) {
    btnAbrirCarpetaTransfer.addEventListener('click', () => {
        peticionAPI('/api/transferencias/abrir-carpeta', 'GET');
    });
}

// =========================================================
//    SERVIDOR LOCAL CON ANIMACIÓN DE ENCENDIDO Y AUTO-GUARDADO
// =========================================================
if (btnToggleServer) {
    btnToggleServer.addEventListener('click', async () => {
        if (!esAdminReal()) {
            alert('Tu cuenta debe tener contraseña de administrador (Host) para encender el servidor.');
            return;
        }

        const nombreLimpio = inLocalName ? inLocalName.value.toLowerCase().replace(/[^a-z0-9-]/g, '') : '';
        const puertoValor = inPort ? inPort.value.trim() : '';
        if (inLocalName) inLocalName.value = nombreLimpio;

        const estaEncendido = btnToggleServer.classList.contains('activo');
        if (!estaEncendido && (!puertoValor || Number(puertoValor) <= 0 || Number(puertoValor) > 65535)) {
            alert('Coloca el nombre de red y un puerto válido (ej. 2020) antes de encender el servidor.');
            if (inPort) inPort.focus();
            return;
        }

        btnToggleServer.disabled = true;
        btnToggleServer.classList.add('cargando');
        if (estadoServidor) {
            estadoServidor.textContent = estaEncendido ? 'Apagando...' : 'Iniciando...';
            estadoServidor.style.color = 'var(--lavender-primary)';
        }

        await new Promise((r) => setTimeout(r, 180));

        await peticionAPI('/api/config', 'POST', {
            localName: nombreLimpio,
            port: puertoValor
        });

        const res = await peticionAPI('/api/server/toggle', 'POST');
        btnToggleServer.disabled = false;
        btnToggleServer.classList.remove('cargando');

        if (res && !res.success && res.message) {
            alert(res.message);
        }
        if (res) {
            actualizarEstadoVisualServidor(res.running, res);
        }
    });
}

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
            return await new Promise((resolve) => {
                setTimeout(() => {
                    try {
                        const raw = window.IntinetNative.buscarUDP(nombreFiltro);
                        resolve(raw ? JSON.parse(raw) : []);
                    } catch (e) {
                        resolve([]);
                    }
                }, 60);
            });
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
        listaServidoresRed.innerHTML = '<div style="color:var(--text-muted); font-size:0.82rem; padding:6px 0;">No se detectaron servidores en Wi-Fi local.</div>';
        return;
    }

    lista.forEach((srv) => {
        const urlFinal = srv.url || `http://${srv.ip}:${srv.port}`;
        const btn = document.createElement('button');
        btn.className = 'servidor-card';
        btn.tabIndex = 0;
        btn.innerHTML = `
            <div>
                <div style="font-weight:700; color:var(--lavender-primary); font-size:0.94rem;">${srv.localName || 'intinet'}</div>
                <div style="font-family:monospace; font-size:0.78rem; color:var(--text-muted);">${urlFinal}</div>
            </div>
            <span style="color:var(--lavender-primary); font-weight:700; font-size:0.84rem;">Conectar</span>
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

    if (modoNavegacionTV && listaServidoresRed) {
        const primerSrv = listaServidoresRed.querySelector('.servidor-card');
        if (primerSrv) {
            enfocarElementoTV(primerSrv, true);
        } else if (btnEscanearRed) {
            enfocarElementoTV(btnEscanearRed, false);
        }
    }
}

function establecerConexionRemota(urlFinal) {
    localStorage.setItem('intinet_remote_url', urlFinal);
    servidorRemotoURL = urlFinal;
    ultimaVersionCatalogo = 0;
    nombreColeccionAbierta = null;
    ultimoIndiceSerieSeleccionada = -1;
    ultimoNombreSerieSeleccionada = null;
    ultimoScrollColecciones = 0;
    cacheProgresoRAM.clear();
    vistaCliente = true;

    localStorage.removeItem('intinet_user');
    localStorage.removeItem('intinet_rol');
    usuarioActual = '';
    actualizarUI();
    mostrarModalLoginConFoco();
}

if (btnEscanearRed) {
    btnEscanearRed.addEventListener('click', escanearServidoresRed);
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
        cacheProgresoRAM.clear();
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
        actualizarUI();
        if (seccionActiva === 'home') cargarDashboardHome();
        else if (seccionActiva === 'videos' || seccionActiva === 'fotos') cargarCarpetas();
    });
}

async function iniciarApp() {
    try {
        configurarMediaSession();
        asegurarComponentesVisualesReproductor();
        await asegurarServidorInternoElectron();
        if (usarModoLocal()) {
            const config = await peticionAPI('/api/config', 'GET');
            if (config) {
                const net = config.network || {};
                if (config.catalogVersion) ultimaVersionCatalogo = config.catalogVersion;
                if (config.internalBaseUrl) urlServidorInternoDesktop = config.internalBaseUrl;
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
            mostrarModalLoginConFoco();
        } else {
            vistaCliente = !esAdminReal() || !usarModoLocal();
            await cargarFavoritosUsuario();
            cambiarSeccionPrincipal('home');
        }
        actualizarUI();
        iniciarMonitoreoCambiosCatalogo();
    } catch (error) {
        if (estadoServidor) estadoServidor.textContent = 'Apagado';
    }
}

if (menuHome) {
    menuHome.addEventListener('click', () => cambiarSeccionPrincipal('home'));
}
if (menuInicio) {
    menuInicio.addEventListener('click', () => cambiarSeccionPrincipal('videos'));
}
if (menuTransferencias) {
    menuTransferencias.addEventListener('click', () => cambiarSeccionPrincipal('transferencias'));
}
if (menuAccesos) {
    menuAccesos.addEventListener('click', abrirModalGestion);
}

if (menuCerrarSesion) {
    menuCerrarSesion.addEventListener('click', () => {
        localStorage.removeItem('intinet_user');
        localStorage.removeItem('intinet_rol');
        usuarioActual = '';
        nombreColeccionAbierta = null;
        ultimoIndiceSerieSeleccionada = -1;
        ultimoNombreSerieSeleccionada = null;
        ultimoScrollColecciones = 0;
        cacheProgresoRAM.clear();
        favoritosUsuarioSet.clear();
        vistaCliente = true;
        if (listaCarpetas) listaCarpetas.innerHTML = '';
        if (galeriaVideos) galeriaVideos.innerHTML = '';
        actualizarUI();
        mostrarModalLoginConFoco();
    });
}

if (btnEntrar) {
    btnEntrar.addEventListener('click', async () => {
        const usuario = inLoginUser ? inLoginUser.value.trim() : '';
        const password = inLoginPass ? inLoginPass.value.trim() : '';
        if (!usuario) {
            alert('Escribe un nombre de usuario.');
            if (inLoginUser) inLoginUser.focus({ preventScroll: true });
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
                await cargarFavoritosUsuario();
                actualizarUI();
                cambiarSeccionPrincipal('home');
            } else if (data && data.message) {
                alert(data.message);
            }
        } catch (err) {
            alert('Error al iniciar sesión.');
        }
    });
}

if (btnRegistrar) {
    btnRegistrar.addEventListener('click', async () => {
        const usuario = inLoginUser ? inLoginUser.value.trim() : '';
        const password = inLoginPass ? inLoginPass.value.trim() : '';
        if (!usuario) {
            alert('Escribe un nombre de usuario.');
            if (inLoginUser) inLoginUser.focus({ preventScroll: true });
            return;
        }
        try {
            const data = await peticionAPI('/api/registro', 'POST', { usuario, password });
            if (data && data.success) {
                alert(!password
                    ? 'Perfil local registrado. Pulsa "Entrar".'
                    : 'Cuenta Host registrada con éxito. Pulsa "Entrar".'
                );
                if (btnEntrar) btnEntrar.focus({ preventScroll: true });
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
            listaGestion.innerHTML = '<p style="color:var(--text-muted); font-size:0.88rem;">No hay contenido con restricciones activas.</p>';
            return;
        }

        for (const [serie, data] of Object.entries(visibilidad)) {
            if (!data || data.estado === 'normal') continue;
            const div = document.createElement('div');
            div.className = 'gestion-item';
            div.style.flexDirection = 'column';
            div.style.alignItems = 'stretch';
            const serieEscapada = serie.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            const inputId = serie.replace(/[^a-zA-Z0-9]/g, '');

            if (data.estado === 'restringido') {
                div.style.borderLeft = '3px solid var(--warning)';
                const listaPerm = Array.isArray(data.permitidos) ? data.permitidos : [];
                const tags = listaPerm.map((u) => `<div class="tag-usuario">${u} <span onclick="modificarPermiso('${serieEscapada}', '${u}')">&times;</span></div>`).join('');
                div.innerHTML = `
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                        <strong style="color:var(--warning); word-break:break-all; font-size:0.94rem;">Restringido: ${serie}</strong>
                        <button class="icon-btn" style="color:var(--danger) !important; width:30px; height:30px;" onclick="quitarRestriccion('${serieEscapada}', 'restringir')">${SVG_CLOSE}</button>
                    </div>
                    <div style="font-size: 0.8rem; color: var(--text-muted); margin-bottom: 6px;">Usuarios permitidos (Whitelist):</div>
                    <div style="margin-bottom: 10px;">${tags || '<span style="color:#666; font-size:0.8rem;">Solo Host</span>'}</div>
                    <div style="display:flex; gap:6px;">
                        <input type="text" id="in-user-${inputId}" placeholder="Añadir usuario..." style="flex:1; padding:8px 10px; background:var(--bg-surface); color:white; border:1px solid var(--border-subtle); border-radius:6px;" onkeypress="if(event.key === 'Enter') agregarPermiso('${serieEscapada}', '${inputId}')">
                        <button class="btn-primary-lavender" onclick="agregarPermiso('${serieEscapada}', '${inputId}')">Añadir</button>
                    </div>`;
            } else if (data.estado === 'privado') {
                div.style.borderLeft = '3px solid var(--danger)';
                div.innerHTML = `
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <div>
                            <strong style="color:var(--danger); word-break:break-all; font-size:0.94rem;">Privado: ${serie}</strong>
                            <div style="font-size:0.8rem; color: var(--text-muted); margin-top:2px;">Visible únicamente en modo Host.</div>
                        </div>
                        <button class="icon-btn" style="color:var(--danger) !important; width:30px; height:30px;" onclick="quitarRestriccion('${serieEscapada}', 'privar')">${SVG_CLOSE}</button>
                    </div>`;
            }
            listaGestion.appendChild(div);
        }
    } catch (err) {}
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
        if (esAndroidNativo && usarModoLocal() && window.IntinetNative) {
            window.IntinetNative.seleccionarCarpetaAndroid();
            setTimeout(() => {
                btnAddFolder.disabled = false;
            }, 2000);
            return;
        }
        const res = await peticionAPI('/api/seleccionar-carpeta', 'GET');
        if (res && res.success) {
            cargarCarpetas();
        }
        btnAddFolder.disabled = false;
    });
}

async function cargarCarpetas(esAutoRefresco = false) {
    if (!listaCarpetas) return;
    try {
        const carpetas = await peticionAPI('/api/carpetas', 'GET', null, { usuario: usuarioActual });
        if (!Array.isArray(carpetas) || carpetas.length === 0) {
            listaCarpetas.innerHTML = '<div style="color:var(--text-muted); font-size:0.86rem; padding:8px 0;">No has añadido directorios compartidos.</div>';
        } else {
            listaCarpetas.innerHTML = '';
            const fragment = document.createDocumentFragment();
            carpetas.forEach((carpeta) => {
                const div = document.createElement('div');
                div.className = 'carpeta-item';

                const btnRestClase = carpeta.estadoVisual === 'restringido' ? 'activo-restringido' : '';
                const btnPrivClase = carpeta.estadoVisual === 'privado' ? 'activo-privado' : '';

                const extraBotones = esAdminVisual() ? `
                    <div style="display:flex; align-items:center; gap:6px;">
                        <button class="btn-icono btn-restringir-carpeta ${btnRestClase}" title="Restringir (Whitelist)" style="width:32px; height:32px;">${SVG_LOCK}</button>
                        <button class="btn-icono btn-privar-carpeta ${btnPrivClase}" title="Privado (Solo Host)" style="width:32px; height:32px;">${SVG_EYE_OFF}</button>
                        <button class="btn-icono btn-eliminar" title="Quitar directorio" style="width:32px; height:32px; color:var(--danger) !important;">${SVG_TRASH}</button>
                    </div>` : '';

                div.innerHTML = `
                    <div style="display:flex; align-items:center; gap:10px; min-width:0; flex:1;">
                        <span style="color:var(--lavender-primary); display:flex;">${SVG_FOLDER}</span>
                        <span style="word-break:break-all; font-size:0.88rem; font-weight:500;">${carpeta.nombre || carpeta.ruta}</span>
                    </div>
                    ${extraBotones}
                `;

                if (esAdminVisual()) {
                    const btnDel = div.querySelector('.btn-eliminar');
                    const btnRest = div.querySelector('.btn-restringir-carpeta');
                    const btnPriv = div.querySelector('.btn-privar-carpeta');

                    if (btnDel) {
                        btnDel.addEventListener('click', async () => {
                            if (confirm('¿Quitar directorio compartido?')) {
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
                fragment.appendChild(div);
            });
            listaCarpetas.appendChild(fragment);
        }
        await cargarBiblioteca(esAutoRefresco);
    } catch (err) {}
}

async function cargarBiblioteca(esAutoRefresco = false) {
    try {
        await cargarFavoritosUsuario();
        const endpointUsar = seccionActiva === 'fotos' ? '/api/fotos' : '/api/biblioteca';
        const data = await peticionAPI(endpointUsar, 'GET', null, { usuario: usuarioActual });
        bibliotecaGlobal = Array.isArray(data) ? data : [];

        if (coleccionPendienteAbrir) {
            const nombreBuscar = coleccionPendienteAbrir;
            coleccionPendienteAbrir = null;
            const idxDirecto = bibliotecaGlobal.findIndex((c) => c.nombre === nombreBuscar);
            if (idxDirecto !== -1) {
                if (seccionActiva === 'fotos') abrirColeccionFotosOManga(idxDirecto, false);
                else dibujarEpisodios(idxDirecto, false);
                return;
            }
        }

        if (esAutoRefresco && nombreColeccionAbierta) {
            const idx = bibliotecaGlobal.findIndex((c) => c.nombre === nombreColeccionAbierta);
            if (idx !== -1) {
                if (seccionActiva === 'fotos') abrirColeccionFotosOManga(idx, true);
                else dibujarEpisodios(idx, true);
                return;
            }
        }
        dibujarColecciones(esAutoRefresco);
    } catch (err) {}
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
    if (rafScrollActivo) cancelAnimationFrame(rafScrollActivo);
    rafScrollActivo = requestAnimationFrame(() => {
        try {
            const cont = mainScrollContent || document.querySelector('.content');
            if (cont && cont.contains(elemento)) {
                const rectCont = cont.getBoundingClientRect();
                const rectEl = elemento.getBoundingClientRect();
                const centroCont = rectCont.top + (rectCont.height / 2);
                const centroEl = rectEl.top + (rectEl.height / 2);
                const diferencia = centroEl - centroCont;

                if (Math.abs(diferencia) > 35) {
                    cont.scrollBy({ top: diferencia, behavior: 'smooth' });
                }
            } else {
                elemento.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
            }
        } catch (err) {}
    });
}

// Constructor de tarjeta estilo Mihon / Aniyomi
function crearTarjetaPortadaMihon(coleccion, mostrarControlesAdmin, onAbrir) {
    const tarjeta = document.createElement('div');
    tarjeta.className = 'video-card mihon-cover-card';
    tarjeta.tabIndex = 0;

    const urlPortada = obtenerUrlPortada(coleccion.portada, coleccion.portadaVersion);
    const esMangaCol = coleccionEsManga(coleccion);
    const iconoPlaceholder = esMangaCol ? SVG_BOOK : (seccionActiva === 'fotos' ? SVG_IMAGE : SVG_FOLDER);

    const imagenHtml = urlPortada
        ? `<img src="${urlPortada}" loading="lazy" decoding="async" class="mihon-cover-img">`
        : `<div class="mihon-cover-placeholder">${iconoPlaceholder}</div>`;

    let badgeEstado = '';
    if (esAdminVisual()) {
        if (coleccion.estadoVisual === 'privado') {
            badgeEstado = `<div class="mihon-badge-lock privado" title="Privado">${SVG_EYE_OFF}</div>`;
        } else if (coleccion.estadoVisual === 'restringido') {
            badgeEstado = `<div class="mihon-badge-lock restringido" title="Restringido">${SVG_LOCK}</div>`;
        }
    }

    const btnRestClase = coleccion.estadoVisual === 'restringido' ? 'activo-restringido' : '';
    const btnPrivClase = coleccion.estadoVisual === 'privado' ? 'activo-privado' : '';
    const botonesAdmin = mostrarControlesAdmin && esAdminVisual() ? `
        <div class="botones-admin-iconos">
            <button class="btn-icono btn-portada" title="Asignar portada">${SVG_IMAGE}</button>
            <button class="btn-icono btn-restringir ${btnRestClase}" title="Whitelist">${SVG_LOCK}</button>
            <button class="btn-icono btn-privar ${btnPrivClase}" title="Privado">${SVG_EYE_OFF}</button>
        </div>` : '';

    tarjeta.innerHTML = `
        ${imagenHtml}
        <div class="mihon-badge-count">${coleccion.videos.length}</div>
        ${badgeEstado}
        <div class="mihon-cover-shade"></div>
        <div class="mihon-card-footer">
            <div class="video-titulo">${coleccion.nombre}</div>
            ${botonesAdmin}
        </div>
    `;

    tarjeta.addEventListener('click', (e) => {
        if (e.target && e.target.closest && e.target.closest('.botones-admin-iconos')) return;
        onAbrir();
    });
    tarjeta.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target === tarjeta) {
            e.preventDefault();
            onAbrir();
        }
    });

    if (mostrarControlesAdmin && esAdminVisual()) {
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

    return tarjeta;
}

function crearCabeceraColeccionConEstrella(col, subtituloConteo = '') {
    const esFav = esColeccionFavorita(col.nombre);
    const wrap = document.createElement('div');
    wrap.style.cssText = 'grid-column: 1 / -1; margin-bottom: 10px; display: flex; align-items: center; gap: 10px;';

    wrap.innerHTML = `
        <button id="btn-volver" class="btn-primary-lavender">Volver</button>
        <h3 style="margin: 0; color: var(--text-main); font-size: 1.05rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
            ${col.nombre}${subtituloConteo ? ` <span style="font-size:0.84rem; color:var(--text-muted); font-weight:500;">(${subtituloConteo})</span>` : ''}
        </h3>
        <button id="btn-fav-serie" class="btn-fav-star ${esFav ? 'es-favorito' : ''}" title="${esFav ? 'Quitar de Favoritos' : 'Añadir a Favoritos'}">
            ${esFav ? SVG_STAR_FILLED : SVG_STAR_OUTLINE}
        </button>
    `;

    const btnVolver = wrap.querySelector('#btn-volver');
    if (btnVolver) {
        btnVolver.addEventListener('click', () => dibujarColecciones(true));
    }

    const btnFav = wrap.querySelector('#btn-fav-serie');
    if (btnFav) {
        btnFav.addEventListener('click', () => alternarFavoritoColeccion(col, btnFav));
    }

    return wrap;
}

function dibujarColecciones(mantenerPosicionSerie = false) {
    if (!galeriaVideos) return;
    nombreColeccionAbierta = null;
    actualizarUI();

    const listaMostrar = textoFiltroBusqueda
        ? bibliotecaGlobal.filter((c) => c.nombre.toLowerCase().includes(textoFiltroBusqueda))
        : bibliotecaGlobal;

    if (listaMostrar.length === 0) {
        const msgVacio = seccionActiva === 'fotos' ? 'No hay mangas ni imágenes visibles.' : 'No hay series de video visibles.';
        galeriaVideos.innerHTML = `<div style="color:var(--text-muted); font-size:0.88rem; grid-column: 1 / -1; padding:12px 0;">${msgVacio}</div>`;
        return;
    }

    galeriaVideos.innerHTML = '';
    const fragment = document.createDocumentFragment();

    listaMostrar.forEach((coleccion) => {
        const indexReal = bibliotecaGlobal.indexOf(coleccion);
        const tarjeta = crearTarjetaPortadaMihon(coleccion, true, () => {
            if (seccionActiva === 'fotos') abrirColeccionFotosOManga(indexReal);
            else dibujarEpisodios(indexReal);
        });

        tarjeta.addEventListener('focus', () => {
            ultimoIndiceSerieSeleccionada = indexReal;
            ultimoNombreSerieSeleccionada = coleccion.nombre;
            asegurarVisibilidadScroll(tarjeta);
        });

        fragment.appendChild(tarjeta);
    });

    galeriaVideos.appendChild(fragment);

    if (mantenerPosicionSerie) {
        const cont = mainScrollContent || document.querySelector('.content');
        if (cont && ultimoScrollColecciones > 0) {
            cont.scrollTop = ultimoScrollColecciones;
        }

        requestAnimationFrame(() => {
            const tarjetas = Array.from(galeriaVideos.querySelectorAll('.video-card'));
            let tarjetaObjetivo = null;

            if (ultimoNombreSerieSeleccionada) {
                const idxPorNombre = listaMostrar.findIndex((c) => c.nombre === ultimoNombreSerieSeleccionada);
                if (idxPorNombre !== -1 && tarjetas[idxPorNombre]) {
                    tarjetaObjetivo = tarjetas[idxPorNombre];
                }
            }
            if (!tarjetaObjetivo && ultimoIndiceSerieSeleccionada >= 0 && tarjetas[ultimoIndiceSerieSeleccionada]) {
                tarjetaObjetivo = tarjetas[ultimoIndiceSerieSeleccionada];
            }

            if (tarjetaObjetivo && modoNavegacionTV) {
                tarjetaObjetivo.focus({ preventScroll: true });
                asegurarVisibilidadScroll(tarjetaObjetivo);
            }
        });
    }
}

// =========================================================================
//    MANGAS (.CBZ / .PDF EN LISTA MIHON) E IMÁGENES
// =========================================================================
function abrirColeccionFotosOManga(index, conservarScroll = false) {
    const col = bibliotecaGlobal[index];
    if (!col) return;
    if (coleccionEsManga(col)) {
        dibujarCapitulosMangaListaMihon(index, conservarScroll);
    } else {
        dibujarFotosVistaRapida(index, conservarScroll);
    }
}

async function dibujarCapitulosMangaListaMihon(index, conservarScroll = false) {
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
    actualizarUI();
    if (!conservarScroll && mainScrollContent) {
        mainScrollContent.scrollTop = 0;
    }

    const capitulosManga = col.videos.filter((item) => esArchivoManga(item.nombre || item.rutaAbsoluta));

    galeriaVideos.innerHTML = '';
    galeriaVideos.appendChild(crearCabeceraColeccionConEstrella(col, `${capitulosManga.length} capítulos`));

    const contenedorLista = document.createElement('div');
    contenedorLista.id = 'contenedor-lista-capitulos-mihon';
    contenedorLista.className = 'mihon-chapter-list';
    galeriaVideos.appendChild(contenedorLista);

    const estados = await Promise.all(
        capitulosManga.map((c) => obtenerProgresoConCache(c.rutaAbsoluta))
    );

    const fragment = document.createDocumentFragment();
    capitulosManga.forEach((cap, cIdx) => {
        const st = estados[cIdx] || { tiempo: 0, visto: false };
        const pagGuardada = Math.floor(Number(st.tiempo) || 0);
        const leido = Boolean(st.visto);

        const row = document.createElement('div');
        row.className = `mihon-chapter-row ${leido ? 'leido' : ''}`;
        row.tabIndex = 0;

        const textoEstado = leido
            ? 'Leído'
            : (pagGuardada > 1 ? `Continuar en Pág. ${pagGuardada}` : 'Sin leer');

        row.innerHTML = `
            <div style="min-width:0; flex:1;">
                <div class="mihon-chapter-title">${cap.nombre}</div>
                <div class="mihon-chapter-sub">${textoEstado}</div>
            </div>
        `;

        const abrirCap = () => {
            coleccionActual = { ...col, videos: capitulosManga };
            indexMangaActual = cIdx;
            abrioVideoDesdeHome = false;
            abrirLectorManga(cap.rutaAbsoluta, cap.nombre);
        };

        row.addEventListener('click', abrirCap);
        row.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                abrirCap();
            }
        });
        fragment.appendChild(row);
    });

    contenedorLista.appendChild(fragment);

    if (!conservarScroll && modoNavegacionTV) {
        requestAnimationFrame(() => {
            const primeraFila = contenedorLista.querySelector('.mihon-chapter-row');
            if (primeraFila) primeraFila.focus({ preventScroll: true });
        });
    }
}

function dibujarFotosVistaRapida(index, conservarScroll = false) {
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
    actualizarUI();
    if (!conservarScroll && mainScrollContent) {
        mainScrollContent.scrollTop = 0;
    }

    galeriaVideos.innerHTML = '';
    galeriaVideos.appendChild(crearCabeceraColeccionConEstrella(col));

    const fragment = document.createDocumentFragment();

    col.videos.forEach((foto, fIndex) => {
        const tarjeta = document.createElement('div');
        tarjeta.className = 'video-card';
        tarjeta.tabIndex = 0;

        const thumbUrl = obtenerUrlMiniaturaFoto(foto.rutaAbsoluta);

        tarjeta.innerHTML = `
            <div style="height: 115px; background: #09080d; display: flex; align-items: center; justify-content: center; overflow: hidden; position: relative;">
                <img src="${thumbUrl}" loading="lazy" decoding="async" style="width: 100%; height: 100%; object-fit: cover; position: absolute; top: 0; left: 0;" onerror="this.style.display='none';">
                <div class="mihon-badge-count">${fIndex + 1}</div>
            </div>
            <div style="padding: 8px;">
                <div class="video-titulo" style="font-size: 0.78rem;">${foto.nombre}</div>
            </div>
        `;

        tarjeta.addEventListener('focus', () => asegurarVisibilidadScroll(tarjeta));

        const abrirFoto = () => {
            coleccionActual = col;
            abrirVisorFoto(fIndex);
        };
        tarjeta.addEventListener('click', abrirFoto);
        tarjeta.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                abrirFoto();
            }
        });

        fragment.appendChild(tarjeta);
    });

    galeriaVideos.appendChild(fragment);
}

// =========================================================================
//    LECTOR DE MANGA EN TIRA VERTICAL CONTINUA CON PRECARGA BIDIRECCIONAL
// =========================================================================
let pdfJsLibPromise = null;

function limpiarInstanciaMangaActiva() {
    tokenSesionManga++;
    if (docPDFActivo) {
        try { docPDFActivo.destroy(); } catch (e) {}
        docPDFActivo = null;
    }
}

function cargarMotorPDFWeb() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (pdfJsLibPromise) return pdfJsLibPromise;
    pdfJsLibPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
        script.onload = () => {
            if (window.pdfjsLib) {
                window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
                resolve(window.pdfjsLib);
            } else {
                reject(new Error('No se cargó PDF.js'));
            }
        };
        script.onerror = () => reject(new Error('Error al inicializar motor PDF'));
        document.head.appendChild(script);
    });
    return pdfJsLibPromise;
}

function obtenerUrlPaginaCBZ(rutaArchivo, indicePagina, listaRutasLocales = null) {
    if (esElectronFisico && usarModoLocal() && Array.isArray(listaRutasLocales) && listaRutasLocales[indicePagina]) {
        return convertirRutaArchivoUrl(listaRutasLocales[indicePagina]);
    }
    if (usarModoLocal()) {
        if (esAndroidNativo && window.IntinetNative && typeof window.IntinetNative.obtenerUrlBaseServidorInterno === 'function') {
            return `${window.IntinetNative.obtenerUrlBaseServidorInterno()}/api/manga/pagina?ruta=${encodeURIComponent(rutaArchivo)}&index=${indicePagina}`;
        }
        if (esElectronFisico && urlServidorInternoDesktop) {
            return `${urlServidorInternoDesktop}/api/manga/pagina?ruta=${encodeURIComponent(rutaArchivo)}&index=${indicePagina}`;
        }
    }
    return `${obtenerBaseURL()}/api/manga/pagina?ruta=${encodeURIComponent(rutaArchivo)}&index=${indicePagina}`;
}

function mostrarControlesMangaOverlay() {
    if (!mangaUI) return;
    mangaUI.style.opacity = '1';
    controlesMangaVisibles = true;
    const topBar = mangaUI.querySelector('.player-top');
    const bottomBar = mangaUI.querySelector('.player-bottom');
    if (topBar) topBar.style.pointerEvents = 'auto';
    if (bottomBar) bottomBar.style.pointerEvents = 'auto';

    if (timerOcultarMangaUI) clearTimeout(timerOcultarMangaUI);
    timerOcultarMangaUI = setTimeout(() => {
        ocultarControlesMangaOverlay();
    }, 4000);
}

function ocultarControlesMangaOverlay() {
    if (!mangaUI) return;
    if (timerOcultarMangaUI) {
        clearTimeout(timerOcultarMangaUI);
        timerOcultarMangaUI = null;
    }
    mangaUI.style.opacity = '0';
    controlesMangaVisibles = false;
    const topBar = mangaUI.querySelector('.player-top');
    const bottomBar = mangaUI.querySelector('.player-bottom');
    if (topBar) topBar.style.pointerEvents = 'none';
    if (bottomBar) bottomBar.style.pointerEvents = 'none';
}

function generarOrdenCargaSecuencial(totalPaginas, paginaInicial1Based) {
    const startIdx = Math.max(0, Math.min(totalPaginas - 1, (paginaInicial1Based || 1) - 1));
    const orden = [];
    const visitados = new Set();

    const agregar = (idx) => {
        if (idx >= 0 && idx < totalPaginas && !visitados.has(idx)) {
            visitados.add(idx);
            orden.push(idx);
        }
    };

    agregar(startIdx);
    agregar(startIdx + 1);
    agregar(startIdx - 1);

    for (let offset = 2; offset < totalPaginas; offset++) {
        agregar(startIdx + offset);
        agregar(startIdx - offset);
    }

    return orden;
}

function cargarImagenElementoPromesa(imgEl, urlSrc) {
    return new Promise((resolve) => {
        if (!imgEl || !urlSrc) return resolve();
        if (imgEl.dataset.loaded === '1') return resolve();

        const loader = new Image();
        loader.decoding = 'async';
        loader.onload = () => {
            imgEl.src = urlSrc;
            imgEl.dataset.loaded = '1';
            imgEl.style.minHeight = '0px';
            resolve();
        };
        loader.onerror = () => {
            imgEl.dataset.loaded = '0';
            resolve();
        };
        loader.src = urlSrc;
    });
}

async function iniciarLectorPorImagenesConColaContinua(rutaArchivo, total, paginaInicial, rutasExtraidasPC, miToken) {
    totalPaginasMangaActual = total;
    paginaMangaActual = Math.min(paginaInicial, total);
    if (mangaPageCounter) mangaPageCounter.textContent = `Página ${paginaMangaActual} / ${total}`;

    mangaScrollContainer.innerHTML = '';
    const stripWrapper = document.createElement('div');
    stripWrapper.className = 'manga-strip-wrapper';
    mangaScrollContainer.appendChild(stripWrapper);

    const anchoBase = Math.min(window.innerWidth || 860, 860);
    const alturaPlaceholder = Math.round(anchoBase * 1.42);

    const elementosImg = [];
    for (let i = 0; i < total; i++) {
        const img = document.createElement('img');
        img.className = 'manga-page-img';
        img.decoding = 'async';
        img.src = PIXEL_TRANSPARENTE;
        img.dataset.pageNumber = String(i + 1);
        img.style.minHeight = `${alturaPlaceholder}px`;
        stripWrapper.appendChild(img);
        elementosImg.push(img);
    }

    const posicionarEnPaginaObjetivo = () => {
        if (tokenSesionManga !== miToken) return;
        if (paginaMangaActual > 1 && elementosImg[paginaMangaActual - 1]) {
            elementosImg[paginaMangaActual - 1].scrollIntoView({ behavior: 'instant', block: 'start' });
        } else {
            mangaScrollContainer.scrollTop = 0;
        }
    };

    posicionarEnPaginaObjetivo();
    guardarProgresoManga(paginaMangaActual, totalPaginasMangaActual, false);

    const ordenCarga = generarOrdenCargaSecuencial(total, paginaMangaActual);

    const prioritarias = ordenCarga.slice(0, 3);
    for (const idx of prioritarias) {
        if (tokenSesionManga !== miToken) return;
        await cargarImagenElementoPromesa(elementosImg[idx], obtenerUrlPaginaCBZ(rutaArchivo, idx, rutasExtraidasPC));
    }

    if (paginaMangaActual > 1) {
        posicionarEnPaginaObjetivo();
    }

    const restantes = ordenCarga.slice(3);
    (async () => {
        for (const idx of restantes) {
            if (tokenSesionManga !== miToken) break;
            await cargarImagenElementoPromesa(elementosImg[idx], obtenerUrlPaginaCBZ(rutaArchivo, idx, rutasExtraidasPC));
            await new Promise((r) => setTimeout(r, 18));
        }
    })();
}

async function renderizarPDFEnTiraVerticalConColaContinua(urlPdf, paginaInicial, miToken) {
    const pdfjsLib = await cargarMotorPDFWeb();
    if (tokenSesionManga !== miToken) return;

    const loadingTask = pdfjsLib.getDocument({
        url: urlPdf,
        rangeChunkSize: 65536,
        disableAutoFetch: false,
        disableStream: false
    });

    const pdfDoc = await loadingTask.promise;
    if (tokenSesionManga !== miToken) {
        try { pdfDoc.destroy(); } catch (e) {}
        return;
    }

    docPDFActivo = pdfDoc;
    const total = pdfDoc.numPages || 1;
    totalPaginasMangaActual = total;
    paginaMangaActual = Math.min(paginaInicial, total);
    if (mangaPageCounter) mangaPageCounter.textContent = `Página ${paginaMangaActual} / ${total}`;

    const primeraPag = await pdfDoc.getPage(1);
    const vpBase = primeraPag.getViewport({ scale: 1 });
    const proporcion = vpBase.height / Math.max(1, vpBase.width);
    const anchoContenedor = Math.min(window.innerWidth || 860, 860);
    const alturaEstimadaPx = Math.round(anchoContenedor * proporcion);

    mangaScrollContainer.innerHTML = '';
    const stripWrapper = document.createElement('div');
    stripWrapper.className = 'manga-strip-wrapper';
    mangaScrollContainer.appendChild(stripWrapper);

    const canvases = [];
    for (let p = 1; p <= total; p++) {
        const canvas = document.createElement('canvas');
        canvas.className = 'manga-page-img';
        canvas.dataset.pageNumber = String(p);
        canvas.style.minHeight = `${alturaEstimadaPx}px`;
        stripWrapper.appendChild(canvas);
        canvases.push(canvas);
    }

    const posicionarEnCanvasObjetivo = () => {
        if (tokenSesionManga !== miToken) return;
        if (paginaMangaActual > 1 && canvases[paginaMangaActual - 1]) {
            canvases[paginaMangaActual - 1].scrollIntoView({ behavior: 'instant', block: 'start' });
        } else {
            mangaScrollContainer.scrollTop = 0;
        }
    };

    posicionarEnCanvasObjetivo();
    guardarProgresoManga(paginaMangaActual, totalPaginasMangaActual, false);

    const renderizarHojaPDF = async (idx0Based) => {
        if (tokenSesionManga !== miToken || !docPDFActivo) return;
        const canvasEl = canvases[idx0Based];
        if (!canvasEl || canvasEl.dataset.rendered === '1') return;
        canvasEl.dataset.rendered = '1';
        try {
            const page = await docPDFActivo.getPage(idx0Based + 1);
            if (tokenSesionManga !== miToken) return;
            const scaleOptimo = Math.min(1.75, (anchoContenedor / Math.max(1, page.getViewport({ scale: 1 }).width)) * 1.3);
            const viewport = page.getViewport({ scale: scaleOptimo });
            const ctx = canvasEl.getContext('2d', { alpha: false });
            canvasEl.width = viewport.width;
            canvasEl.height = viewport.height;
            canvasEl.style.minHeight = '0px';
            await page.render({ canvasContext: ctx, viewport }).promise;
            page.cleanup();
        } catch (err) {
            canvasEl.dataset.rendered = '0';
        }
    };

    const ordenCarga = generarOrdenCargaSecuencial(total, paginaMangaActual);

    for (const idx of ordenCarga.slice(0, 3)) {
        if (tokenSesionManga !== miToken) return;
        await renderizarHojaPDF(idx);
    }

    if (paginaMangaActual > 1) {
        posicionarEnCanvasObjetivo();
    }

    const restantes = ordenCarga.slice(3);
    (async () => {
        for (const idx of restantes) {
            if (tokenSesionManga !== miToken) break;
            await renderizarHojaPDF(idx);
            await new Promise((r) => setTimeout(r, 25));
        }
    })();
}

async function abrirLectorManga(rutaArchivo, nombreCap) {
    if (!modalLectorManga || !mangaScrollContainer) return;
    limpiarInstanciaMangaActiva();
    const miToken = tokenSesionManga;

    rutaMangaActual = rutaArchivo;
    nombreMangaActual = nombreCap || 'Capítulo';
    if (mangaReaderTitle) mangaReaderTitle.textContent = nombreMangaActual;
    mangaScrollContainer.innerHTML = '<div style="color:var(--text-muted); padding:60px 20px; text-align:center; font-size:0.95rem; line-height:1.5;">Abriendo capítulo...</div>';
    modalLectorManga.classList.remove('oculta');

    ocultarControlesMangaOverlay();

    if (btnPrevCapManga) {
        btnPrevCapManga.style.visibility = indexMangaActual > 0 ? 'visible' : 'hidden';
    }
    if (btnNextCapManga) {
        btnNextCapManga.style.visibility = (coleccionActual && indexMangaActual < coleccionActual.videos.length - 1) ? 'visible' : 'hidden';
    }

    if (coleccionActual && indexMangaActual > 0) {
        for (let i = 0; i < indexMangaActual; i++) {
            actualizarProgresoEnCache(coleccionActual.videos[i].rutaAbsoluta, undefined, true);
        }
    }

    const progPrevio = await obtenerProgresoConCache(rutaArchivo);
    let paginaInicial = Math.max(1, Math.floor(Number(progPrevio && progPrevio.tiempo) || 1));

    const esPDF = String(nombreMangaActual).toLowerCase().endsWith('.pdf') || String(rutaArchivo).toLowerCase().endsWith('.pdf');

    try {
        await asegurarServidorInternoElectron();

        const info = await peticionAPI('/api/manga/info', 'GET', null, { ruta: rutaArchivo });
        if (tokenSesionManga !== miToken) return;

        const total = Number(info && info.totalPaginas) || 0;
        const rutasExtraidasPC = (info && Array.isArray(info.archivosLocales)) ? info.archivosLocales : null;

        if (total <= 0 && esPDF) {
            const urlPdf = (esElectronFisico && usarModoLocal() && urlServidorInternoDesktop)
                ? `${urlServidorInternoDesktop}/api/media?ruta=${encodeURIComponent(rutaArchivo)}`
                : obtenerUrlFotoCompleta(rutaArchivo);
            await renderizarPDFEnTiraVerticalConColaContinua(urlPdf, paginaInicial, miToken);
            return;
        }

        if (total <= 0) {
            mangaScrollContainer.innerHTML = '<div style="color:var(--danger); padding:60px 20px; text-align:center; font-size:0.95rem; line-height:1.5;">No se pudieron extraer páginas de este archivo.</div>';
            return;
        }

        await iniciarLectorPorImagenesConColaContinua(rutaArchivo, total, paginaInicial, rutasExtraidasPC, miToken);
    } catch (err) {
        mangaScrollContainer.innerHTML = '<div style="color:var(--danger); padding:60px 20px; text-align:center; font-size:0.95rem;">Error al abrir el capítulo.</div>';
    }
}

async function guardarProgresoManga(pagina, totalPaginas, forzarLeido = false) {
    if (!rutaMangaActual) return;
    const leido = Boolean(forzarLeido || (totalPaginas > 1 && pagina >= totalPaginas));
    actualizarProgresoEnCache(rutaMangaActual, pagina, leido);

    await peticionAPI('/api/progreso', 'POST', {
        usuario: usuarioActual,
        rutaVideo: rutaMangaActual,
        videoNombre: nombreMangaActual,
        serieNombre: coleccionActual ? coleccionActual.nombre : 'Manga',
        origen: 'local',
        tiempo: pagina,
        duracion: totalPaginas,
        visto: leido,
        marcarAnteriores: true,
        actualizarHistorial: true
    });
}

if (mangaScrollContainer) {
    let debounceMangaScroll = null;
    mangaScrollContainer.addEventListener('scroll', () => {
        if (controlesMangaVisibles) {
            ocultarControlesMangaOverlay();
        }

        if (debounceMangaScroll) clearTimeout(debounceMangaScroll);
        debounceMangaScroll = setTimeout(() => {
            const imgs = Array.from(mangaScrollContainer.querySelectorAll('.manga-page-img'));
            if (imgs.length === 0) return;

            const centroVista = window.innerHeight / 2;
            let pagDetectada = 1;
            for (let i = 0; i < imgs.length; i++) {
                const r = imgs[i].getBoundingClientRect();
                if (r.top <= centroVista && r.bottom >= 0) {
                    pagDetectada = i + 1;
                    break;
                }
            }
            paginaMangaActual = pagDetectada;
            if (mangaPageCounter) {
                mangaPageCounter.textContent = `Página ${paginaMangaActual} / ${totalPaginasMangaActual}`;
            }
            const llegoAlFinal = (mangaScrollContainer.scrollTop + mangaScrollContainer.clientHeight) >= (mangaScrollContainer.scrollHeight - 80);
            guardarProgresoManga(paginaMangaActual, totalPaginasMangaActual, llegoAlFinal);
        }, 180);
    });

    mangaScrollContainer.addEventListener('click', (e) => {
        const w = window.innerWidth || 1;
        const h = window.innerHeight || 1;
        const xRatio = e.clientX / w;
        const yRatio = e.clientY / h;

        const tocoZonaCentral = xRatio >= 0.25 && xRatio <= 0.75 && yRatio >= 0.25 && yRatio <= 0.75;
        if (!tocoZonaCentral) {
            if (controlesMangaVisibles) ocultarControlesMangaOverlay();
            return;
        }

        if (controlesMangaVisibles) {
            ocultarControlesMangaOverlay();
        } else {
            mostrarControlesMangaOverlay();
        }
    });
}

if (btnPrevCapManga) {
    btnPrevCapManga.addEventListener('click', async () => {
        if (coleccionActual && indexMangaActual > 0) {
            await guardarProgresoManga(paginaMangaActual, totalPaginasMangaActual, false);
            indexMangaActual--;
            const ant = coleccionActual.videos[indexMangaActual];
            abrirLectorManga(ant.rutaAbsoluta, ant.nombre);
        }
    });
}

if (btnNextCapManga) {
    btnNextCapManga.addEventListener('click', async () => {
        if (coleccionActual && indexMangaActual < coleccionActual.videos.length - 1) {
            await guardarProgresoManga(totalPaginasMangaActual, totalPaginasMangaActual, true);
            indexMangaActual++;
            const sig = coleccionActual.videos[indexMangaActual];
            abrirLectorManga(sig.rutaAbsoluta, sig.nombre);
        }
    });
}

if (btnCerrarManga) {
    btnCerrarManga.addEventListener('click', async () => {
        await guardarProgresoManga(paginaMangaActual, totalPaginasMangaActual, false);
        limpiarInstanciaMangaActiva();
        ocultarControlesMangaOverlay();
        if (modalLectorManga) modalLectorManga.classList.add('oculta');
        if (mangaScrollContainer) mangaScrollContainer.innerHTML = '';
        rutaMangaActual = '';

        if (abrioVideoDesdeHome || seccionActiva === 'home') {
            abrioVideoDesdeHome = false;
            cargarDashboardHome();
        } else if (coleccionActual) {
            const idxCol = bibliotecaGlobal.findIndex((c) => c.nombre === coleccionActual.nombre);
            if (idxCol !== -1) abrirColeccionFotosOManga(idxCol, true);
        }
    });
}

function obtenerUrlFotoCompleta(rutaFoto) {
    if (esElectronFisico && usarModoLocal()) {
        return convertirRutaArchivoUrl(rutaFoto);
    }
    if (esAndroidNativo && usarModoLocal() && window.IntinetNative && typeof window.IntinetNative.obtenerUrlMediaLocal === 'function') {
        return window.IntinetNative.obtenerUrlMediaLocal(rutaFoto);
    }
    return `${obtenerBaseURL()}/api/media?ruta=${encodeURIComponent(rutaFoto)}`;
}

function obtenerUrlMiniaturaFoto(rutaFoto) {
    if (esElectronFisico && usarModoLocal()) {
        return convertirRutaArchivoUrl(rutaFoto);
    }
    if (esAndroidNativo && usarModoLocal() && window.IntinetNative && typeof window.IntinetNative.obtenerUrlMiniaturaLocal === 'function') {
        return window.IntinetNative.obtenerUrlMiniaturaLocal(rutaFoto);
    }
    return `${obtenerBaseURL()}/api/media?ruta=${encodeURIComponent(rutaFoto)}`;
}

function mostrarControlesFotoOverlay() {
    if (!fotoUI) return;
    fotoUI.style.opacity = '1';
    controlesFotoVisibles = true;
    if (timerOcultarFotoUI) clearTimeout(timerOcultarFotoUI);
    timerOcultarFotoUI = setTimeout(() => {
        fotoUI.style.opacity = '0';
        controlesFotoVisibles = false;
    }, 3500);
}

function abrirVisorFoto(idxFoto) {
    if (!coleccionActual || !modalVisorFoto || !fotoViewerImg) return;
    indexFotoActual = idxFoto;
    const item = coleccionActual.videos[indexFotoActual];
    if (!item) return;

    const urlFull = obtenerUrlFotoCompleta(item.rutaAbsoluta);
    fotoViewerImg.src = urlFull;
    if (fotoTitle) fotoTitle.textContent = item.nombre;
    if (fotoCounter) fotoCounter.textContent = `${indexFotoActual + 1} / ${coleccionActual.videos.length}`;
    if (btnDescargarFotoActual) {
        btnDescargarFotoActual.href = urlFull;
        btnDescargarFotoActual.setAttribute('download', item.nombre);
    }

    if (btnPrevFoto) btnPrevFoto.style.visibility = indexFotoActual > 0 ? 'visible' : 'hidden';
    if (btnNextFoto) btnNextFoto.style.visibility = indexFotoActual < coleccionActual.videos.length - 1 ? 'visible' : 'hidden';

    modalVisorFoto.classList.remove('oculta');
    mostrarControlesFotoOverlay();
}

if (btnPrevFoto) {
    btnPrevFoto.addEventListener('click', () => {
        if (coleccionActual && indexFotoActual > 0) abrirVisorFoto(indexFotoActual - 1);
    });
}
if (btnNextFoto) {
    btnNextFoto.addEventListener('click', () => {
        if (coleccionActual && indexFotoActual < coleccionActual.videos.length - 1) abrirVisorFoto(indexFotoActual + 1);
    });
}
if (btnAspectFoto && fotoViewerImg) {
    btnAspectFoto.addEventListener('click', () => {
        indiceAjusteFoto = (indiceAjusteFoto + 1) % modosAjusteVideo.length;
        fotoViewerImg.style.objectFit = modosAjusteVideo[indiceAjusteFoto];
        mostrarControlesFotoOverlay();
    });
}
if (fotoContainer) {
    fotoContainer.addEventListener('mousemove', mostrarControlesFotoOverlay);
    fotoContainer.addEventListener('click', (e) => {
        if (e.target === fotoViewerImg || e.target === fotoContainer) {
            if (controlesFotoVisibles && fotoUI) {
                fotoUI.style.opacity = '0';
                controlesFotoVisibles = false;
            } else {
                mostrarControlesFotoOverlay();
            }
        }
    });
}
if (btnCerrarFoto) {
    btnCerrarFoto.addEventListener('click', () => {
        const idxCerrado = indexFotoActual;
        if (modalVisorFoto) modalVisorFoto.classList.add('oculta');
        if (fotoViewerImg) fotoViewerImg.src = '';
        if (galeriaVideos && modoNavegacionTV) {
            requestAnimationFrame(() => {
                const cards = galeriaVideos.querySelectorAll('.video-card');
                if (cards[idxCerrado]) {
                    cards[idxCerrado].focus({ preventScroll: true });
                    asegurarVisibilidadScroll(cards[idxCerrado]);
                }
            });
        }
    });
}

// =========================================================================
//    VISTA DE CAPÍTULOS DE SERIES Y AUTO-SELECCIÓN DEL PRÓXIMO NO VISTO
// =========================================================================
async function obtenerProgresoConCache(rutaVideo) {
    const key = `${usuarioActual}::${rutaVideo}`;
    if (cacheProgresoRAM.has(key)) {
        return cacheProgresoRAM.get(key);
    }
    const data = await peticionAPI('/api/progreso', 'GET', null, { usuario: usuarioActual, rutaVideo })
        .catch(() => ({ tiempo: 0, visto: false }));
    const norm = { tiempo: Number(data && data.tiempo) || 0, visto: Boolean(data && data.visto) };
    cacheProgresoRAM.set(key, norm);
    return norm;
}

function actualizarProgresoEnCache(rutaVideo, tiempo, visto) {
    const key = `${usuarioActual}::${rutaVideo}`;
    const previo = cacheProgresoRAM.get(key) || { tiempo: 0, visto: false };
    cacheProgresoRAM.set(key, {
        tiempo: typeof tiempo === 'number' ? tiempo : previo.tiempo,
        visto: typeof visto === 'boolean' ? visto : previo.visto
    });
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
    actualizarUI();
    const base = obtenerBaseURL();
    if (!conservarScroll && mainScrollContent) {
        mainScrollContent.scrollTop = 0;
    }

    galeriaVideos.innerHTML = '';
    galeriaVideos.appendChild(crearCabeceraColeccionConEstrella(col));

    const fragment = document.createDocumentFragment();
    let urlBaseMiniaturaAndroid = '';
    if (esAndroidNativo && usarModoLocal() && window.IntinetNative && typeof window.IntinetNative.obtenerUrlMiniaturaLocal === 'function') {
        urlBaseMiniaturaAndroid = window.IntinetNative.obtenerUrlMiniaturaLocal('__ID__');
    }

    col.videos.forEach((v, vIndex) => {
        const tarjeta = document.createElement('div');
        tarjeta.className = 'video-card';
        tarjeta.tabIndex = 0;

        const keyProg = `${usuarioActual}::${v.rutaAbsoluta}`;
        const progEnCache = cacheProgresoRAM.get(keyProg);
        const claseVistoInicial = (progEnCache && progEnCache.visto) ? 'episodio-visto' : '';

        tarjeta.innerHTML = `
            <div id="thumb-ep-${vIndex}" class="${claseVistoInicial}" style="height: 110px; background: #09080d; display: flex; align-items: center; justify-content: center; overflow: hidden; position: relative;">
                <img id="img-ep-${vIndex}" src="${PIXEL_TRANSPARENTE}" loading="lazy" decoding="async" style="width: 100%; height: 100%; object-fit: cover; position: absolute; top: 0; left: 0;">
                <div class="mihon-badge-count">${vIndex + 1}</div>
            </div>
            <div style="padding: 8px;">
                <div class="video-titulo" style="font-size: 0.78rem;">${v.nombre}</div>
            </div>
        `;

        tarjeta.addEventListener('focus', () => asegurarVisibilidadScroll(tarjeta));

        const imgEl = tarjeta.querySelector(`#img-ep-${vIndex}`);
        if (imgEl) {
            if (cacheMiniaturasLocal.has(v.rutaAbsoluta)) {
                imgEl.src = cacheMiniaturasLocal.get(v.rutaAbsoluta);
            } else if (esElectronFisico && usarModoLocal()) {
                peticionAPI('/api/miniatura', 'GET', null, { ruta: v.rutaAbsoluta }).then((res) => {
                    if (res && res.success) {
                        const urlThumb = convertirRutaArchivoUrl(res.ruta);
                        cacheMiniaturasLocal.set(v.rutaAbsoluta, urlThumb);
                        imgEl.src = urlThumb;
                    }
                });
            } else if (urlBaseMiniaturaAndroid) {
                const urlCandidata = urlBaseMiniaturaAndroid.replace('__ID__', encodeURIComponent(v.rutaAbsoluta));
                cargarMiniaturaSegura(imgEl, urlCandidata, v.rutaAbsoluta);
            } else {
                const urlCandidata = `${base}/api/miniatura?ruta=${encodeURIComponent(v.rutaAbsoluta)}&v=4`;
                cargarMiniaturaSegura(imgEl, urlCandidata, v.rutaAbsoluta);
            }
        }

        const abrirEp = () => {
            coleccionActual = col;
            indexVideoActual = vIndex;
            abrioVideoDesdeHome = false;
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

    requestAnimationFrame(async () => {
        const tarjetas = galeriaVideos ? Array.from(galeriaVideos.querySelectorAll('.video-card')) : [];
        if (tarjetas.length === 0) return;

        try {
            const estados = await Promise.all(
                col.videos.map((v) => obtenerProgresoConCache(v.rutaAbsoluta))
            );

            if (nombreColeccionAbierta !== col.nombre) return;

            let primerNoVistoIndex = -1;
            estados.forEach((data, vIndex) => {
                const visto = Boolean(data && data.visto);
                const thumbEl = document.getElementById(`thumb-ep-${vIndex}`);
                if (visto) {
                    if (thumbEl) thumbEl.classList.add('episodio-visto');
                } else {
                    if (thumbEl) thumbEl.classList.remove('episodio-visto');
                    if (primerNoVistoIndex === -1) {
                        primerNoVistoIndex = vIndex;
                    }
                }
            });

            if (conservarScroll && indiceFocoManual === null) return;

            let indiceObjetivo = 0;
            if (typeof indiceFocoManual === 'number' && indiceFocoManual >= 0 && indiceFocoManual < tarjetas.length) {
                indiceObjetivo = indiceFocoManual;
            } else if (primerNoVistoIndex !== -1) {
                indiceObjetivo = primerNoVistoIndex;
            }

            const tarjetaObjetivo = tarjetas[indiceObjetivo] || tarjetas[0];
            if (tarjetaObjetivo) {
                if (modoNavegacionTV) {
                    tarjetaObjetivo.focus({ preventScroll: true });
                }
                asegurarVisibilidadScroll(tarjetaObjetivo);
            }
        } catch (err) {
            if (!conservarScroll && tarjetas[0] && modoNavegacionTV) {
                tarjetas[0].focus({ preventScroll: true });
            }
        }
    });
}

// =========================================================================
//    NAVEGACIÓN POR CUADRÍCULA EXACTA Y ZONAS PARA CHROMECAST / ANDROID TV
// =========================================================================
function obtenerContextoActivo() {
    if (modalLectorManga && !modalLectorManga.classList.contains('oculta')) return modalLectorManga;
    if (modalVisorFoto && !modalVisorFoto.classList.contains('oculta')) return modalVisorFoto;
    if (modalReproductor && !modalReproductor.classList.contains('oculta')) {
        if (menuTracksPopup && !menuTracksPopup.classList.contains('oculta')) return menuTracksPopup;
        return modalReproductor;
    }
    if (modalHistorialChk && !modalHistorialChk.classList.contains('oculta')) return modalHistorialChk;
    if (modalLogin && !modalLogin.classList.contains('oculta')) return modalLogin;
    if (modalGestion && !modalGestion.classList.contains('oculta')) return modalGestion;
    return document.body;
}

function esElementoVisible(el) {
    if (!el || el.disabled) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    return el.offsetWidth > 0 && el.offsetHeight > 0;
}

function obtenerElementosEnfocables() {
    const contenedor = obtenerContextoActivo();
    const nodos = Array.from(contenedor.querySelectorAll('button, select, a.btn-descargar-archivo, a.btn-player, input, .video-card, .mihon-chapter-row, .carpeta-item, .transfer-item, .servidor-card, .track-option-btn, .sub-size-btn, #progress-container, [tabindex="0"]'));
    return nodos.filter(esElementoVisible);
}

function enfocarElementoTV(el, hacerScroll = true) {
    if (!el) return false;
    activarModoVisualTV(true);
    if (seccionServer && seccionServer.contains(el)) {
        ultimoControlServerEnfocado = el;
    }
    if (document.activeElement && document.activeElement !== el) {
        try { document.activeElement.blur(); } catch (e) {}
    }
    el.focus({ preventScroll: true });
    if (hacerScroll) {
        asegurarVisibilidadScroll(el);
    }
    return true;
}

function calcularColumnasDeContenedor(items) {
    if (!items || items.length <= 1) return 1;
    const baseTop = items[0].getBoundingClientRect().top;
    let cols = 0;
    for (let i = 0; i < items.length; i++) {
        if (Math.abs(items[i].getBoundingClientRect().top - baseTop) < 28) {
            cols++;
        } else {
            break;
        }
    }
    return Math.max(1, cols);
}

function obtenerBotonBarraInferiorActivo() {
    const botonesNav = Array.from(document.querySelectorAll('.bottom-nav .bottom-nav-item')).filter(esElementoVisible);
    return botonesNav.find((b) => b.classList.contains('menu-activo')) || botonesNav[0] || null;
}

function obtenerPrimerItemContenidoPrincipal() {
    if (seccionActiva === 'home') {
        const histCards = Array.from(listaHistorialHome ? listaHistorialHome.querySelectorAll('.video-card') : []).filter(esElementoVisible);
        if (histCards.length > 0) return histCards[0];
        const favCards = Array.from(homeGaleriaReciente ? homeGaleriaReciente.querySelectorAll('.video-card') : []).filter(esElementoVisible);
        if (favCards.length > 0) return favCards[0];
    } else if (seccionActiva === 'videos' || seccionActiva === 'fotos') {
        const itemsBib = Array.from(galeriaVideos ? galeriaVideos.querySelectorAll('.video-card, .mihon-chapter-row') : []).filter(esElementoVisible);
        if (itemsBib.length > 0) return itemsBib[0];
        const subtabs = Array.from(subtabsBiblioteca ? subtabsBiblioteca.querySelectorAll('.subtab-btn') : []).filter(esElementoVisible);
        const subActiva = subtabs.find((b) => b.classList.contains('activo')) || subtabs[0];
        if (subActiva) return subActiva;
    } else if (seccionActiva === 'transferencias') {
        if (btnSeleccionarArchivos && esElementoVisible(btnSeleccionarArchivos)) return btnSeleccionarArchivos;
    } else if (seccionActiva === 'server') {
        if (ultimoControlServerEnfocado && esElementoVisible(ultimoControlServerEnfocado)) {
            return ultimoControlServerEnfocado;
        }
        const primerControlSrv = seccionServer ? Array.from(seccionServer.querySelectorAll('button, input, .servidor-card')).find(esElementoVisible) : null;
        if (primerControlSrv) return primerControlSrv;
    }
    return null;
}

function moverFocoEspacial(direccion) {
    activarModoVisualTV(true);
    const contexto = obtenerContextoActivo();
    const lista = obtenerElementosEnfocables();
    if (lista.length === 0) return false;

    const actual = document.activeElement;

    if (contexto === menuTracksPopup) {
        const opciones = Array.from(menuTracksPopup.querySelectorAll('.sub-size-btn, .track-option-btn')).filter(esElementoVisible);
        if (opciones.length === 0) return false;
        const idxOp = opciones.indexOf(actual);
        if (idxOp === -1) return enfocarElementoTV(opciones[0], false);
        if (direccion === 'ArrowDown' || direccion === 'ArrowRight') {
            return enfocarElementoTV(opciones[Math.min(opciones.length - 1, idxOp + 1)], false);
        }
        if (direccion === 'ArrowUp' || direccion === 'ArrowLeft') {
            return enfocarElementoTV(opciones[Math.max(0, idxOp - 1)], false);
        }
        return true;
    }

    if (contexto === modalLogin) {
        const controlesLogin = [inLoginUser, inLoginPass, btnEntrar, btnRegistrar].filter(esElementoVisible);
        if (controlesLogin.length === 0) return false;

        if (!actual || !controlesLogin.includes(actual)) {
            return enfocarElementoTV(inLoginUser || controlesLogin[0], false);
        }

        if (actual === inLoginUser) {
            if (direccion === 'ArrowDown') return enfocarElementoTV(inLoginPass || btnEntrar, false);
            return true;
        }
        if (actual === inLoginPass) {
            if (direccion === 'ArrowUp') return enfocarElementoTV(inLoginUser, false);
            if (direccion === 'ArrowDown') return enfocarElementoTV(btnEntrar || btnRegistrar, false);
            return true;
        }
        if (actual === btnEntrar) {
            if (direccion === 'ArrowUp') return enfocarElementoTV(inLoginPass || inLoginUser, false);
            if (direccion === 'ArrowRight' && btnRegistrar) return enfocarElementoTV(btnRegistrar, false);
            return true;
        }
        if (actual === btnRegistrar) {
            if (direccion === 'ArrowUp') return enfocarElementoTV(inLoginPass || inLoginUser, false);
            if (direccion === 'ArrowLeft' && btnEntrar) return enfocarElementoTV(btnEntrar, false);
            return true;
        }
        return true;
    }

    if (!actual || !lista.includes(actual)) {
        if (contexto === modalReproductor && progressContainer) {
            return enfocarElementoTV(progressContainer, false);
        }
        if (contexto !== document.body) {
            return enfocarElementoTV(lista[0], false);
        }
        const primerContenido = obtenerPrimerItemContenidoPrincipal();
        if (primerContenido) {
            return enfocarElementoTV(primerContenido, true);
        }
        const navInferior = obtenerBotonBarraInferiorActivo();
        if (navInferior) {
            return enfocarElementoTV(navInferior, false);
        }
        return enfocarElementoTV(lista[0], false);
    }

    if (contexto === document.body) {
        const botonesNav = Array.from(document.querySelectorAll('.bottom-nav .bottom-nav-item')).filter(esElementoVisible);
        const idxNav = botonesNav.indexOf(actual);
        if (idxNav !== -1) {
            if (direccion === 'ArrowRight') {
                const sig = botonesNav[Math.min(botonesNav.length - 1, idxNav + 1)];
                return enfocarElementoTV(sig, false);
            }
            if (direccion === 'ArrowLeft') {
                const ant = botonesNav[Math.max(0, idxNav - 1)];
                return enfocarElementoTV(ant, false);
            }
            if (direccion === 'ArrowUp') {
                const destinoArriba = obtenerPrimerItemContenidoPrincipal();
                if (destinoArriba) return enfocarElementoTV(destinoArriba, true);
                const topBtns = Array.from(document.querySelectorAll('.topbar-actions button')).filter(esElementoVisible);
                if (topBtns.length > 0) return enfocarElementoTV(topBtns[0], false);
            }
            return true;
        }

        const subtabs = Array.from(subtabsBiblioteca ? subtabsBiblioteca.querySelectorAll('.subtab-btn') : []).filter(esElementoVisible);
        const idxSub = subtabs.indexOf(actual);
        if (idxSub !== -1) {
            if (direccion === 'ArrowRight' && idxSub + 1 < subtabs.length) {
                const sigTab = subtabs[idxSub + 1];
                sigTab.click();
                return enfocarElementoTV(sigTab, false);
            }
            if (direccion === 'ArrowLeft' && idxSub - 1 >= 0) {
                const antTab = subtabs[idxSub - 1];
                antTab.click();
                return enfocarElementoTV(antTab, false);
            }
            if (direccion === 'ArrowDown') {
                const itemsBib = Array.from(galeriaVideos ? galeriaVideos.querySelectorAll('.video-card, .mihon-chapter-row') : []).filter(esElementoVisible);
                if (itemsBib.length > 0) return enfocarElementoTV(itemsBib[0], true);
                const btnAdmin = seccionCarpetas ? seccionCarpetas.querySelector('button') : null;
                if (btnAdmin && esElementoVisible(btnAdmin)) return enfocarElementoTV(btnAdmin, true);
                return enfocarElementoTV(obtenerBotonBarraInferiorActivo(), false);
            }
            if (direccion === 'ArrowUp') {
                if (searchBarWrap && !searchBarWrap.classList.contains('oculta') && inGlobalSearch) {
                    return enfocarElementoTV(inGlobalSearch, false);
                }
                const topBtns = Array.from(document.querySelectorAll('.topbar-actions button')).filter(esElementoVisible);
                if (topBtns.length > 0) return enfocarElementoTV(topBtns[0], false);
            }
            return true;
        }

        const topBtns = Array.from(document.querySelectorAll('.topbar-actions button')).filter(esElementoVisible);
        const idxTop = topBtns.indexOf(actual);
        if (idxTop !== -1) {
            if (direccion === 'ArrowRight' && idxTop + 1 < topBtns.length) {
                return enfocarElementoTV(topBtns[idxTop + 1], false);
            }
            if (direccion === 'ArrowLeft' && idxTop - 1 >= 0) {
                return enfocarElementoTV(topBtns[idxTop - 1], false);
            }
            if (direccion === 'ArrowDown') {
                if (searchBarWrap && !searchBarWrap.classList.contains('oculta') && inGlobalSearch) {
                    return enfocarElementoTV(inGlobalSearch, false);
                }
                if (subtabs.length > 0) {
                    const tabActiva = subtabs.find((b) => b.classList.contains('activo')) || subtabs[0];
                    return enfocarElementoTV(tabActiva, false);
                }
                const primero = obtenerPrimerItemContenidoPrincipal();
                if (primero) return enfocarElementoTV(primero, true);
                return enfocarElementoTV(obtenerBotonBarraInferiorActivo(), false);
            }
            return true;
        }

        const btnVolver = document.getElementById('btn-volver');
        const btnFavSerie = document.getElementById('btn-fav-serie');
        if (actual === btnVolver || actual === btnFavSerie) {
            if (direccion === 'ArrowRight' && actual === btnVolver && btnFavSerie && esElementoVisible(btnFavSerie)) {
                return enfocarElementoTV(btnFavSerie, false);
            }
            if (direccion === 'ArrowLeft' && actual === btnFavSerie && btnVolver && esElementoVisible(btnVolver)) {
                return enfocarElementoTV(btnVolver, false);
            }
            if (direccion === 'ArrowDown') {
                const items = Array.from(galeriaVideos ? galeriaVideos.querySelectorAll('.video-card, .mihon-chapter-row') : []).filter(esElementoVisible);
                if (items.length > 0) return enfocarElementoTV(items[0], true);
                return enfocarElementoTV(obtenerBotonBarraInferiorActivo(), false);
            }
            if (direccion === 'ArrowUp') {
                if (subtabs.length > 0) {
                    const tabActiva = subtabs.find((b) => b.classList.contains('activo')) || subtabs[0];
                    return enfocarElementoTV(tabActiva, false);
                }
                if (topBtns.length > 0) return enfocarElementoTV(topBtns[0], false);
            }
            return true;
        }

        const contenedoresGrid = [galeriaVideos, listaHistorialHome, homeGaleriaReciente].filter(Boolean);
        for (const gridCont of contenedoresGrid) {
            if (!gridCont.contains(actual)) continue;
            const tarjetas = Array.from(gridCont.querySelectorAll('.video-card, .mihon-chapter-row')).filter(esElementoVisible);
            const idx = tarjetas.indexOf(actual);
            if (idx === -1) break;

            const cols = calcularColumnasDeContenedor(tarjetas);

            if (direccion === 'ArrowRight') {
                if (idx + 1 < tarjetas.length) {
                    return enfocarElementoTV(tarjetas[idx + 1], true);
                }
                return true;
            }

            if (direccion === 'ArrowLeft') {
                if (idx - 1 >= 0) {
                    return enfocarElementoTV(tarjetas[idx - 1], true);
                }
                return true;
            }

            if (direccion === 'ArrowDown') {
                if (idx + cols < tarjetas.length) {
                    return enfocarElementoTV(tarjetas[idx + cols], true);
                }
                const filaActual = Math.floor(idx / cols);
                const ultimaFila = Math.floor((tarjetas.length - 1) / cols);
                if (filaActual < ultimaFila) {
                    return enfocarElementoTV(tarjetas[tarjetas.length - 1], true);
                }
                if (gridCont === listaHistorialHome && homeGaleriaReciente) {
                    const favCards = Array.from(homeGaleriaReciente.querySelectorAll('.video-card')).filter(esElementoVisible);
                    if (favCards.length > 0) {
                        const colActual = idx % cols;
                        return enfocarElementoTV(favCards[Math.min(colActual, favCards.length - 1)], true);
                    }
                }
                return enfocarElementoTV(obtenerBotonBarraInferiorActivo(), false);
            }

            if (direccion === 'ArrowUp') {
                if (idx - cols >= 0) {
                    return enfocarElementoTV(tarjetas[idx - cols], true);
                }
                if (gridCont === homeGaleriaReciente && listaHistorialHome) {
                    const histCards = Array.from(listaHistorialHome.querySelectorAll('.video-card')).filter(esElementoVisible);
                    if (histCards.length > 0) {
                        const colActual = idx % cols;
                        return enfocarElementoTV(histCards[Math.min(colActual, histCards.length - 1)], true);
                    }
                }
                if (btnVolver && esElementoVisible(btnVolver)) {
                    return enfocarElementoTV(btnVolver, true);
                }
                if (seccionCarpetas && esElementoVisible(seccionCarpetas)) {
                    const btnAdd = document.getElementById('btn-add-folder');
                    if (btnAdd && esElementoVisible(btnAdd)) return enfocarElementoTV(btnAdd, true);
                }
                if (subtabs.length > 0) {
                    const tabActiva = subtabs.find((b) => b.classList.contains('activo')) || subtabs[0];
                    return enfocarElementoTV(tabActiva, false);
                }
                if (topBtns.length > 0) {
                    return enfocarElementoTV(topBtns[0], false);
                }
                return true;
            }
        }

        if (seccionActiva === 'server' && seccionServer && seccionServer.contains(actual)) {
            const panelesVisibles = Array.from(seccionServer.querySelectorAll('.server-panel-card')).filter(esElementoVisible);
            const panelActual = actual.closest('.server-panel-card');

            if (panelActual && panelesVisibles.includes(panelActual)) {
                const idxPanel = panelesVisibles.indexOf(panelActual);
                const controlesPanel = Array.from(panelActual.querySelectorAll('button, input, .servidor-card')).filter(esElementoVisible);
                const idxCtrl = controlesPanel.indexOf(actual);
                const rectActual = actual.getBoundingClientRect();
                const cyActual = rectActual.top + rectActual.height / 2;

                if (direccion === 'ArrowDown') {
                    for (let i = idxCtrl + 1; i < controlesPanel.length; i++) {
                        const rSig = controlesPanel[i].getBoundingClientRect();
                        if ((rSig.top + rSig.height / 2) - cyActual > 12) {
                            return enfocarElementoTV(controlesPanel[i], true);
                        }
                    }
                    for (let p = idxPanel + 1; p < panelesVisibles.length; p++) {
                        const rPanelSig = panelesVisibles[p].getBoundingClientRect();
                        if (rPanelSig.top >= panelActual.getBoundingClientRect().bottom - 20) {
                            const ctrlsSig = Array.from(panelesVisibles[p].querySelectorAll('button, input, .servidor-card')).filter(esElementoVisible);
                            if (ctrlsSig.length > 0) return enfocarElementoTV(ctrlsSig[0], true);
                        }
                    }
                    return enfocarElementoTV(obtenerBotonBarraInferiorActivo(), false);
                }

                if (direccion === 'ArrowUp') {
                    for (let i = idxCtrl - 1; i >= 0; i--) {
                        const rAnt = controlesPanel[i].getBoundingClientRect();
                        if (cyActual - (rAnt.top + rAnt.height / 2) > 12) {
                            return enfocarElementoTV(controlesPanel[i], true);
                        }
                    }
                    for (let p = idxPanel - 1; p >= 0; p--) {
                        const rPanelAnt = panelesVisibles[p].getBoundingClientRect();
                        if (rPanelAnt.bottom <= panelActual.getBoundingClientRect().top + 20) {
                            const ctrlsAnt = Array.from(panelesVisibles[p].querySelectorAll('button, input, .servidor-card')).filter(esElementoVisible);
                            if (ctrlsAnt.length > 0) return enfocarElementoTV(ctrlsAnt[ctrlsAnt.length - 1], true);
                        }
                    }
                    if (topBtns.length > 0) return enfocarElementoTV(topBtns[0], false);
                    return true;
                }

                if (direccion === 'ArrowRight') {
                    for (let i = idxCtrl + 1; i < controlesPanel.length; i++) {
                        const rHermano = controlesPanel[i].getBoundingClientRect();
                        if (Math.abs((rHermano.top + rHermano.height / 2) - cyActual) <= 24 && rHermano.left > rectActual.left) {
                            return enfocarElementoTV(controlesPanel[i], true);
                        }
                    }
                    if (idxPanel + 1 < panelesVisibles.length) {
                        const panelDerecho = panelesVisibles[idxPanel + 1];
                        const ctrlsDerecho = Array.from(panelDerecho.querySelectorAll('button, input, .servidor-card')).filter(esElementoVisible);
                        if (ctrlsDerecho.length > 0) {
                            let mejor = ctrlsDerecho[0];
                            let menorDistY = Infinity;
                            ctrlsDerecho.forEach((c) => {
                                const rc = c.getBoundingClientRect();
                                const distY = Math.abs((rc.top + rc.height / 2) - cyActual);
                                if (distY < menorDistY) {
                                    menorDistY = distY;
                                    mejor = c;
                                }
                            });
                            return enfocarElementoTV(mejor, true);
                        }
                    }
                    return true;
                }

                if (direccion === 'ArrowLeft') {
                    for (let i = idxCtrl - 1; i >= 0; i--) {
                        const rHermano = controlesPanel[i].getBoundingClientRect();
                        if (Math.abs((rHermano.top + rHermano.height / 2) - cyActual) <= 24 && rHermano.left < rectActual.left) {
                            return enfocarElementoTV(controlesPanel[i], true);
                        }
                    }
                    if (idxPanel - 1 >= 0) {
                        const panelIzquierdo = panelesVisibles[idxPanel - 1];
                        const ctrlsIzquierdo = Array.from(panelIzquierdo.querySelectorAll('button, input, .servidor-card')).filter(esElementoVisible);
                        if (ctrlsIzquierdo.length > 0) {
                            let mejor = ctrlsIzquierdo[0];
                            let menorDistY = Infinity;
                            ctrlsIzquierdo.forEach((c) => {
                                const rc = c.getBoundingClientRect();
                                const distY = Math.abs((rc.top + rc.height / 2) - cyActual);
                                if (distY < menorDistY) {
                                    menorDistY = distY;
                                    mejor = c;
                                }
                            });
                            return enfocarElementoTV(mejor, true);
                        }
                    }
                    return true;
                }
            }
        }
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
        return enfocarElementoTV(mejorCandidato, contexto !== modalReproductor && contexto !== modalVisorFoto);
    }

    if (direccion === 'ArrowDown' && contexto === document.body) {
        return enfocarElementoTV(obtenerBotonBarraInferiorActivo(), false);
    }

    return false;
}

window.manejarFlechaControlTV = function (direccion) {
    activarModoVisualTV(true);
    const ev = new KeyboardEvent('keydown', {
        key: direccion,
        bubbles: true,
        cancelable: true
    });
    document.dispatchEvent(ev);
};

function formatoTiempo(segundos) {
    if (isNaN(segundos)) return '00:00';
    const h = Math.floor(segundos / 3600);
    const m = Math.floor((segundos % 3600) / 60);
    const s = Math.floor(segundos % 60);
    if (h > 0) return `${h}:${m < 10 ? '0' + m : m}:${s < 10 ? '0' + s : s}`;
    return `${m < 10 ? '0' + m : m}:${s < 10 ? '0' + s : s}`;
}

function programarOcultadoControles(tiempoMs = null) {
    if (timerOcultarUI) clearTimeout(timerOcultarUI);
    const espera = tiempoMs !== null ? tiempoMs : (estaReproductorPausado() ? 2200 : 3800);
    timerOcultarUI = setTimeout(() => {
        const menuAbierto = menuTracksPopup && !menuTracksPopup.classList.contains('oculta');
        if (!arrastrandoBarra && !menuAbierto) {
            ocultarControlesOverlay();
        }
    }, espera);
}

function mostrarControlesOverlay(tiempoMs = null) {
    if (!playerUI) return;
    playerUI.style.opacity = '1';
    controlesPlayerVisibles = true;
    if (playerTopBar) playerTopBar.style.pointerEvents = 'auto';
    const bottomBar = document.getElementById('player-bottom-bar');
    if (bottomBar) bottomBar.style.pointerEvents = 'auto';

    programarOcultadoControles(tiempoMs);
}

function ocultarControlesOverlay() {
    if (!playerUI) return;
    if (timerOcultarUI) clearTimeout(timerOcultarUI);
    cerrarMenuTracksPopup();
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
//    GESTOS TÁCTILES EN REPRODUCTOR Y PAUSA LIMPIA SIN INTERFAZ
// =========================================================================
if (videoContainer) {
    videoContainer.addEventListener('touchend', (e) => {
        if (arrastrandoBarra) return;
        const target = e.target;

        if (controlesPlayerVisibles && target && target.closest && target.closest('button, #progress-container, #menu-tracks-popup')) {
            programarOcultadoControles();
            return;
        }

        ignorarMousePorToque = true;
        setTimeout(() => { ignorarMousePorToque = false; }, 900);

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

        if (difTiempo < 350 && difX < 130 && (x < anchoPantalla * 0.35 || x > anchoPantalla * 0.65)) {
            if (timerToqueSimple) {
                clearTimeout(timerToqueSimple);
                timerToqueSimple = null;
            }
            ultimoToqueTiempo = ahora;

            if (x > anchoPantalla / 2) {
                ejecutarSaltoExponencial(1);
            } else {
                ejecutarSaltoExponencial(-1);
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
            }, 250);
        }
    }, { passive: false });
}

function alternarPlayPausa(mostrarUI = false) {
    if (usandoMotorMPVNativo && window.IntinetNative) {
        window.IntinetNative.mpvTogglePause();
    } else if (videoPlayer) {
        if (videoPlayer.paused) videoPlayer.play().catch(() => {});
        else videoPlayer.pause();
    }

    if (mostrarUI) {
        mostrarControlesOverlay(1800);
    } else if (controlesPlayerVisibles) {
        programarOcultadoControles(1800);
    }
}

if (btnPlayPause) {
    btnPlayPause.addEventListener('click', (e) => {
        e.stopPropagation();
        alternarPlayPausa(true);
    });
}

if (videoPlayer) {
    videoPlayer.addEventListener('click', () => {
        if (ignorarMousePorToque || esAndroidNativo) return;
        if (menuTracksPopup && !menuTracksPopup.classList.contains('oculta')) {
            cerrarMenuTracksPopup();
            return;
        }
        alternarPlayPausa(false);
    });
    videoPlayer.addEventListener('play', () => {
        if (!usandoMotorMPVNativo && btnPlayPause) btnPlayPause.innerHTML = SVG_PAUSE;
        if (controlesPlayerVisibles) programarOcultadoControles(3500);
    });
    videoPlayer.addEventListener('pause', () => {
        if (!usandoMotorMPVNativo && btnPlayPause) btnPlayPause.innerHTML = SVG_PLAY;
        if (controlesPlayerVisibles) programarOcultadoControles(1800);
    });
    videoPlayer.addEventListener('seeked', () => {
        actualizarSubtituloEnPantalla();
    });
    videoPlayer.addEventListener('timeupdate', () => {
        if (usandoMotorMPVNativo) return;
        actualizarSubtituloEnPantalla();
        if (rafBarraTiempo || arrastrandoBarra || tiempoVirtualObjetivoSeek !== null) return;
        rafBarraTiempo = requestAnimationFrame(() => {
            rafBarraTiempo = null;
            const duracion = obtenerDuracionActualVideo();
            if (!videoPlayer || !duracion) return;
            const tActual = obtenerTiempoActualVideo();
            const porcentaje = Math.min(100, (tActual / duracion) * 100);
            if (progressBar) progressBar.style.width = `${porcentaje}%`;
            if (timeDisplay) timeDisplay.textContent = `${formatoTiempo(tActual)} / ${formatoTiempo(duracion)}`;
        });
    });
}

if (btnAspectRatio) {
    btnAspectRatio.addEventListener('click', () => {
        indiceAjusteActual = (indiceAjusteActual + 1) % modosAjusteVideo.length;
        const modo = modosAjusteVideo[indiceAjusteActual];
        if (usandoMotorMPVNativo && window.IntinetNative && typeof window.IntinetNative.mpvSetAspectMode === 'function') {
            window.IntinetNative.mpvSetAspectMode(modo);
        } else if (videoPlayer) {
            videoPlayer.style.objectFit = modo;
        }
        mostrarControlesOverlay();
    });
}

// =========================================================================
//    CONTROL REMOTO / TECLADO: PAUSA LIMPIA Y APERTURA SOLO CON ARRIBA/ABAJO
// =========================================================================
document.addEventListener('keydown', (e) => {
    const mangaAbierto = modalLectorManga && !modalLectorManga.classList.contains('oculta');
    if (mangaAbierto && mangaScrollContainer) {
        if (e.key === 'Enter') {
            if (controlesMangaVisibles && document.activeElement && mangaUI && mangaUI.contains(document.activeElement)) {
                return;
            }
            e.preventDefault();
            if (controlesMangaVisibles) {
                ocultarControlesMangaOverlay();
            } else {
                mostrarControlesMangaOverlay();
                if (btnNextCapManga && btnNextCapManga.style.visibility !== 'hidden') {
                    btnNextCapManga.focus({ preventScroll: true });
                } else if (btnCerrarManga) {
                    btnCerrarManga.focus({ preventScroll: true });
                }
            }
            return;
        }
        if (controlesMangaVisibles && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
            e.preventDefault();
            moverFocoEspacial(e.key);
            return;
        }
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            ocultarControlesMangaOverlay();
            mangaScrollContainer.scrollBy({ top: 380, behavior: 'smooth' });
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            ocultarControlesMangaOverlay();
            mangaScrollContainer.scrollBy({ top: -380, behavior: 'smooth' });
        } else if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'GoBack') {
            e.preventDefault();
            if (controlesMangaVisibles) {
                ocultarControlesMangaOverlay();
            } else if (btnCerrarManga) {
                btnCerrarManga.click();
            }
        }
        return;
    }

    const fotoAbierta = modalVisorFoto && !modalVisorFoto.classList.contains('oculta');
    if (fotoAbierta) {
        if (e.key === 'ArrowRight') {
            e.preventDefault();
            if (btnNextFoto && btnNextFoto.style.visibility !== 'hidden') btnNextFoto.click();
        } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            if (btnPrevFoto && btnPrevFoto.style.visibility !== 'hidden') btnPrevFoto.click();
        } else if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'GoBack') {
            e.preventDefault();
            if (btnCerrarFoto) btnCerrarFoto.click();
        } else if (e.key === 'Enter') {
            mostrarControlesFotoOverlay();
        }
        return;
    }

    const repAbierto = modalReproductor && !modalReproductor.classList.contains('oculta');
    const code = e.keyCode || e.which;

    if (repAbierto) {
        if (menuTracksPopup && !menuTracksPopup.classList.contains('oculta')) {
            if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'GoBack') {
                e.preventDefault();
                cerrarMenuTracksPopup();
                if (btnAudioTracks) btnAudioTracks.focus({ preventScroll: true });
                return;
            }
            if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
                e.preventDefault();
                moverFocoEspacial(e.key);
                return;
            }
            return;
        }

        if (
            e.key === ' ' ||
            e.key === 'MediaPlayPause' ||
            e.key === 'PlayPause' ||
            code === 179 ||
            code === 85 ||
            (e.key === 'Enter' && !controlesPlayerVisibles)
        ) {
            e.preventDefault();
            alternarPlayPausa(false);
            return;
        }

        if (e.key === 'MediaPlay' || e.key === 'Play' || code === 126 || code === 415) {
            e.preventDefault();
            if (usandoMotorMPVNativo && window.IntinetNative) window.IntinetNative.mpvSetPause(false);
            else if (videoPlayer && videoPlayer.paused) videoPlayer.play().catch(() => {});
            return;
        }

        if (e.key === 'MediaPause' || e.key === 'Pause' || code === 127 || code === 19) {
            e.preventDefault();
            if (usandoMotorMPVNativo && window.IntinetNative) window.IntinetNative.mpvSetPause(true);
            else if (videoPlayer && !videoPlayer.paused) videoPlayer.pause();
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
            ejecutarSaltoExponencial(1);
            return;
        }
        if (e.key === 'MediaRewind' || e.key === 'Rewind' || code === 89 || code === 412) {
            e.preventDefault();
            ejecutarSaltoExponencial(-1);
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

        if (!controlesPlayerVisibles) {
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                e.preventDefault();
                ejecutarSaltoExponencial(e.key === 'ArrowRight' ? 1 : -1);
                return;
            }
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                mostrarControlesOverlay();
                if (e.key === 'ArrowUp' && progressContainer) {
                    progressContainer.focus({ preventScroll: true });
                } else if (btnPlayPause) {
                    btnPlayPause.focus({ preventScroll: true });
                }
                return;
            }
            return;
        }

        const focoActual = document.activeElement;
        const enFilaInferior = Boolean(playerControlsRow && focoActual && playerControlsRow.contains(focoActual));
        const enFilaSuperior = Boolean(playerTopBar && focoActual && playerTopBar.contains(focoActual));

        if ((e.key === 'ArrowDown' && enFilaInferior) || (e.key === 'ArrowUp' && enFilaSuperior)) {
            e.preventDefault();
            ocultarControlesOverlay();
            return;
        }

        mostrarControlesOverlay();

        const enBotonDeControl = Boolean(focoActual && playerUI && playerUI.contains(focoActual) && focoActual !== progressContainer);

        if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !enBotonDeControl) {
            e.preventDefault();
            ejecutarSaltoExponencial(e.key === 'ArrowRight' ? 1 : -1);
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
                alert('Verifica que tu Chromecast o TV esté en la misma red Wi-Fi.');
            });
        }
    });
}

// =========================================================================
//    BARRA DE PROGRESO INTERACTIVA (SIN EXTRACTOR DE MINIATURAS PESADO)
// =========================================================================
if (progressContainer) {
    const calcularPorcentajeDesdeX = (clientX) => {
        const rect = progressContainer.getBoundingClientRect();
        if (!rect.width) return 0;
        return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    };

    progressContainer.addEventListener('click', (e) => {
        e.stopPropagation();
        const dur = obtenerDuracionActualVideo();
        if (!dur) return;
        ocultarIndicadoresSalto();
        const porc = calcularPorcentajeDesdeX(e.clientX);
        saltarATiempoEnVideo(porc * dur);
        if (progressBar) progressBar.style.width = `${porc * 100}%`;
        mostrarControlesOverlay();
    });

    progressContainer.addEventListener('touchstart', (e) => {
        e.stopPropagation();
        const dur = obtenerDuracionActualVideo();
        if (!dur) return;
        arrastrandoBarra = true;
        ultimoToqueTiempo = 0;
        ocultarIndicadoresSalto();
        if (timerOcultarUI) clearTimeout(timerOcultarUI);
        const touch = e.touches[0];
        if (touch) {
            const porc = calcularPorcentajeDesdeX(touch.clientX);
            if (progressBar) progressBar.style.width = `${porc * 100}%`;
            if (timeDisplay) timeDisplay.textContent = `${formatoTiempo(porc * dur)} / ${formatoTiempo(dur)}`;
        }
    }, { passive: true });

    progressContainer.addEventListener('touchmove', (e) => {
        e.stopPropagation();
        const dur = obtenerDuracionActualVideo();
        if (!arrastrandoBarra || !dur) return;
        ocultarIndicadoresSalto();
        const touch = e.touches[0];
        if (touch) {
            const porc = calcularPorcentajeDesdeX(touch.clientX);
            if (progressBar) progressBar.style.width = `${porc * 100}%`;
            if (timeDisplay) timeDisplay.textContent = `${formatoTiempo(porc * dur)} / ${formatoTiempo(dur)}`;
        }
    }, { passive: true });

    progressContainer.addEventListener('touchend', (e) => {
        e.stopPropagation();
        if (!arrastrandoBarra) return;
        arrastrandoBarra = false;
        ultimoToqueTiempo = 0;
        ocultarIndicadoresSalto();
        const dur = obtenerDuracionActualVideo();
        const touch = e.changedTouches[0];
        if (touch && dur) {
            const porc = calcularPorcentajeDesdeX(touch.clientX);
            saltarATiempoEnVideo(porc * dur);
        }
        mostrarControlesOverlay();
    }, { passive: true });
}

// =========================================================================
//    REPRODUCCIÓN CON MOTOR NATIVO LIBMPV EN ANDROID/CHROMECAST Y PC
// =========================================================================
function obtenerUrlStreamDirectoSinRemux(ruta) {
    if (esElectronFisico && usarModoLocal()) {
        return convertirRutaArchivoUrl(ruta);
    }
    if (esAndroidNativo && usarModoLocal() && window.IntinetNative) {
        return window.IntinetNative.obtenerUrlStreamLocal(ruta);
    }
    return `${obtenerBaseURL()}/api/stream?ruta=${encodeURIComponent(ruta)}`;
}

async function aplicarFuenteDeVideoYAudio(ruta, segundoInicial = 0) {
    const urlDirecta = obtenerUrlStreamDirectoSinRemux(ruta);

    // 1. En Android y Chromecast usamos nuestro motor nativo libmpv integrado bajo el WebView:
    if (esAndroidNativo && window.IntinetNative && typeof window.IntinetNative.mpvPlayUrl === 'function') {
        usandoMotorMPVNativo = true;
        usandoRemuxActual = false;
        mpvTiempoActualJS = segundoInicial;
        mpvEstaPausadoJS = false;
        activarModoTransparenciaMPV(true);
        if (btnPlayPause) btnPlayPause.innerHTML = SVG_PAUSE;
        window.IntinetNative.mpvPlayUrl(ruta, urlDirecta, Math.max(0, Math.floor(segundoInicial || 0)));
        if (typeof window.IntinetNative.mpvSetSubScale === 'function') {
            window.IntinetNative.mpvSetSubScale(escalaSubtitulosActual);
        }
        return;
    }

    // 2. En App de Escritorio (Electron):
    usandoMotorMPVNativo = false;
    activarModoTransparenciaMPV(false);
    if (!videoPlayer) return;

    await asegurarServidorInternoElectron();

    const necesitaRemux = requiereRemuxAudio(ruta, pistasAudioActuales, indiceAudioSeleccionado);
    const baseMedia = obtenerBaseURLServidorMedia();
    const rutaTarget = obtenerRutaParaMotorDesktop(ruta);

    usandoRemuxActual = Boolean(necesitaRemux && servidorSoportaRemux);

    if (usandoRemuxActual) {
        offsetTiempoRemux = segundoInicial;
        const urlRemux = `${baseMedia}/api/stream?ruta=${encodeURIComponent(rutaTarget)}&remux=1&audioIndex=${indiceAudioSeleccionado}&startTime=${segundoInicial}`;
        videoPlayer.preload = 'auto';
        videoPlayer.src = urlRemux;
        videoPlayer.play().catch(() => {});
    } else {
        offsetTiempoRemux = 0;
        videoPlayer.preload = 'auto';
        videoPlayer.src = segundoInicial > 0 ? `${urlDirecta}#t=${segundoInicial}` : urlDirecta;

        if (segundoInicial > 0) {
            const asegurarSeek = () => {
                if (Math.abs(videoPlayer.currentTime - segundoInicial) > 3) {
                    try { videoPlayer.currentTime = segundoInicial; } catch (e) {}
                }
                videoPlayer.removeEventListener('loadedmetadata', asegurarSeek);
            };
            videoPlayer.addEventListener('loadedmetadata', asegurarSeek);
        }
        videoPlayer.play().catch(() => {});
    }
}

async function consultarTracksVideo(ruta) {
    const tieneMPVInterno = Boolean(esAndroidNativo && window.IntinetNative && typeof window.IntinetNative.mpvPlayUrl === 'function');
    if (tieneMPVInterno) return null;

    if (esElectronFisico && ipcRenderer) {
        await asegurarServidorInternoElectron();
        const rutaTarget = obtenerRutaParaMotorDesktop(ruta);
        return await ipcRenderer.invoke('api-call', {
            endpoint: '/api/media-tracks',
            method: 'GET',
            body: null,
            query: { ruta: rutaTarget }
        }).catch(() => null);
    }

    return await peticionAPI('/api/media-tracks', 'GET', null, { ruta }).catch(() => null);
}

async function iniciarReproduccion(ruta, nombreVideo) {
    if (!modalReproductor) return;
    asegurarComponentesVisualesReproductor();
    cerrarMenuTracksPopup();
    detenerRefrescoSubtituloProgresivo();

    if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
    }
    const screenOrientation = window.screen && window.screen.orientation ? window.screen.orientation : null;
    if (screenOrientation && typeof screenOrientation['lock'] === 'function') {
        screenOrientation['lock']('landscape').catch(() => {});
    }

    videoActualRuta = ruta;
    videoActualNombre = nombreVideo || 'Episodio';
    esVistoActual = false;
    pasoSaltoExponencial = 0;
    direccionSaltoActual = 0;
    tiempoVirtualObjetivoSeek = null;
    pistasAudioActuales = [];
    pistasSubActuales = [];
    indiceAudioSeleccionado = 0;
    indiceSubSeleccionado = -1;
    usandoRemuxActual = false;
    servidorSoportaRemux = Boolean(esElectronFisico);
    offsetTiempoRemux = 0;
    duracionTotalVideoActual = 0;
    mpvTiempoActualJS = 0;
    mpvDuracionTotalJS = 0;
    mpvEstaPausadoJS = false;
    mpvReglaIdiomaAplicada = false;
    cuesSubtitulosActivos = [];
    subtituloCubiertoHasta = 0;
    subtituloCompleto = false;

    if (customSubtitleOverlay) {
        customSubtitleOverlay.innerHTML = '';
        customSubtitleOverlay.classList.add('oculta');
    }

    if (playerTitle) playerTitle.textContent = videoActualNombre;
    if (progressBar) progressBar.style.width = '0%';
    if (timeDisplay) timeDisplay.textContent = '00:00 / 00:00';

    if (videoPlayer) {
        videoPlayer.setAttribute('poster', PIXEL_TRANSPARENTE);
    }
    modalReproductor.classList.remove('oculta');
    ocultarControlesOverlay();

    if (btnPrevVideo) {
        btnPrevVideo.style.visibility = (indexVideoActual > 0) ? 'visible' : 'hidden';
    }
    if (btnNextVideo) {
        btnNextVideo.style.visibility = (coleccionActual && indexVideoActual < coleccionActual.videos.length - 1) ? 'visible' : 'hidden';
    }

    if (coleccionActual && indexVideoActual > 0) {
        for (let i = 0; i < indexVideoActual; i++) {
            const rutaAnterior = coleccionActual.videos[i].rutaAbsoluta;
            actualizarProgresoEnCache(rutaAnterior, undefined, true);
        }
        peticionAPI('/api/progreso', 'POST', {
            usuario: usuarioActual,
            rutaVideo: ruta,
            videoNombre: videoActualNombre,
            serieNombre: coleccionActual.nombre,
            marcarAnteriores: true,
            actualizarHistorial: true
        });
    }

    const tieneMPVInterno = Boolean(esAndroidNativo && window.IntinetNative && typeof window.IntinetNative.mpvPlayUrl === 'function');

    const [progresoData, tracksData] = await Promise.all([
        obtenerProgresoConCache(ruta).catch(() => ({ tiempo: 0, visto: false })),
        consultarTracksVideo(ruta)
    ]);

    let segundoInicial = 0;
    if (progresoData) {
        esVistoActual = Boolean(progresoData.visto);
        if (progresoData.tiempo > 5) {
            segundoInicial = Math.floor(progresoData.tiempo);
        }
    }

    if (tracksData) {
        pistasAudioActuales = Array.isArray(tracksData.audio) ? tracksData.audio : [];
        pistasSubActuales = Array.isArray(tracksData.subtitles) ? tracksData.subtitles : [];
        duracionTotalVideoActual = Number(tracksData.duration) || 0;
        if (typeof tracksData.canRemux === 'boolean') {
            servidorSoportaRemux = tracksData.canRemux;
        }
    }

    if (!tieneMPVInterno) {
        const seleccion = elegirPistasPorDefecto(pistasAudioActuales, pistasSubActuales);
        indiceAudioSeleccionado = seleccion.audioIdx;
        indiceSubSeleccionado = seleccion.subIdx;
    }

    await aplicarFuenteDeVideoYAudio(ruta, segundoInicial);

    if (!tieneMPVInterno && indiceSubSeleccionado >= 0) {
        cargarSubtituloSeleccionado(ruta, indiceSubSeleccionado, false);
    }

    if (intervaloProgreso) clearInterval(intervaloProgreso);
    intervaloProgreso = setInterval(() => {
        if (!estaReproductorPausado()) {
            enviarProgreso(obtenerTiempoActualVideo());
        }
    }, 5000);
}

if (btnNextVideo) {
    btnNextVideo.addEventListener('click', async () => {
        if (coleccionActual && indexVideoActual < coleccionActual.videos.length - 1) {
            await guardarProgresoFinal(obtenerTiempoActualVideo(), true);
            indexVideoActual++;
            const sig = coleccionActual.videos[indexVideoActual];
            iniciarReproduccion(sig.rutaAbsoluta, sig.nombre);
        }
    });
}

if (btnPrevVideo) {
    btnPrevVideo.addEventListener('click', async () => {
        if (coleccionActual && indexVideoActual > 0) {
            await guardarProgresoFinal(obtenerTiempoActualVideo(), false);
            indexVideoActual--;
            const ant = coleccionActual.videos[indexVideoActual];
            iniciarReproduccion(ant.rutaAbsoluta, ant.nombre);
        }
    });
}

if (btnRestartVideo) {
    btnRestartVideo.addEventListener('click', async () => {
        esVistoActual = false;
        saltarATiempoEnVideo(0);
        if (usandoMotorMPVNativo && window.IntinetNative) {
            window.IntinetNative.mpvSetPause(false);
        } else if (videoPlayer) {
            videoPlayer.play().catch(() => {});
        }

        actualizarProgresoEnCache(videoActualRuta, 0, false);
        await peticionAPI('/api/progreso', 'POST', {
            usuario: usuarioActual,
            rutaVideo: videoActualRuta,
            videoNombre: videoActualNombre,
            serieNombre: coleccionActual ? coleccionActual.nombre : '',
            duracion: obtenerDuracionActualVideo(),
            tiempo: 0,
            visto: false,
            actualizarHistorial: true
        });

        if (coleccionActual) {
            for (let i = indexVideoActual + 1; i < coleccionActual.videos.length; i++) {
                const r = coleccionActual.videos[i].rutaAbsoluta;
                actualizarProgresoEnCache(r, 0, false);
                peticionAPI('/api/progreso', 'POST', {
                    usuario: usuarioActual,
                    rutaVideo: r,
                    tiempo: 0,
                    visto: false
                });
            }
        }
    });
}

if (videoPlayer) {
    videoPlayer.addEventListener('ended', async () => {
        if (usandoMotorMPVNativo) return;
        const dur = obtenerDuracionActualVideo();
        const tFin = dur > 0 ? dur : obtenerTiempoActualVideo();
        if (usandoRemuxActual && dur > 0 && (dur - obtenerTiempoActualVideo()) > 25) {
            return;
        }
        esVistoActual = true;
        await guardarProgresoFinal(tFin, true);

        if (coleccionActual && indexVideoActual + 1 < coleccionActual.videos.length) {
            indexVideoActual++;
            const sig = coleccionActual.videos[indexVideoActual];
            iniciarReproduccion(sig.rutaAbsoluta, sig.nombre);
        } else if (btnCerrarReproductor) {
            btnCerrarReproductor.click();
        }
    });
}

async function guardarProgresoFinal(t, forzarVisto = false) {
    if (!videoActualRuta) return;
    const dur = obtenerDuracionActualVideo();
    if (forzarVisto || (dur > 0 && (dur - t) <= 180)) {
        esVistoActual = true;
    }
    actualizarProgresoEnCache(videoActualRuta, t, esVistoActual);

    const anterioresIds = [];
    if (coleccionActual && indexVideoActual > 0) {
        for (let i = 0; i < indexVideoActual; i++) {
            const uAnt = coleccionActual.videos[i].rutaAbsoluta;
            anterioresIds.push(uAnt);
            actualizarProgresoEnCache(uAnt, undefined, true);
        }
    }

    await peticionAPI('/api/progreso', 'POST', {
        usuario: usuarioActual,
        rutaVideo: videoActualRuta,
        videoNombre: videoActualNombre,
        serieNombre: coleccionActual ? coleccionActual.nombre : '',
        origen: 'local',
        duracion: dur,
        tiempo: t,
        visto: esVistoActual,
        marcarAnteriores: true,
        anterioresIds,
        actualizarHistorial: true
    });
}

function enviarProgreso(t) {
    if (!videoActualRuta) return;
    const dur = obtenerDuracionActualVideo();
    if (dur > 0 && (dur - t) <= 180) {
        esVistoActual = true;
    }
    actualizarProgresoEnCache(videoActualRuta, t, esVistoActual);
    peticionAPI('/api/progreso', 'POST', {
        usuario: usuarioActual,
        rutaVideo: videoActualRuta,
        videoNombre: videoActualNombre,
        serieNombre: coleccionActual ? coleccionActual.nombre : '',
        origen: 'local',
        duracion: dur,
        tiempo: t,
        visto: esVistoActual,
        marcarAnteriores: true,
        actualizarHistorial: true
    });
}

if (btnCerrarReproductor) {
    btnCerrarReproductor.addEventListener('click', async () => {
        const indexCerrado = indexVideoActual;
        if (intervaloProgreso) clearInterval(intervaloProgreso);
        if (timerDebounceSeekRemux) clearTimeout(timerDebounceSeekRemux);
        detenerRefrescoSubtituloProgresivo();
        cerrarMenuTracksPopup();
        ocultarIndicadoresSalto();

        if (videoActualRuta) {
            await guardarProgresoFinal(obtenerTiempoActualVideo(), false);
        }
        const quedoVisto = esVistoActual;

        if (usandoMotorMPVNativo && window.IntinetNative && typeof window.IntinetNative.mpvStop === 'function') {
            window.IntinetNative.mpvStop();
        }
        usandoMotorMPVNativo = false;
        activarModoTransparenciaMPV(false);

        if (document.fullscreenElement && document.exitFullscreen) {
            document.exitFullscreen().catch(() => {});
        }
        const screenOrientation = window.screen && window.screen.orientation ? window.screen.orientation : null;
        if (screenOrientation && typeof screenOrientation['unlock'] === 'function') {
            screenOrientation['unlock']();
        }

        cuesSubtitulosActivos = [];
        subtituloCubiertoHasta = 0;
        subtituloCompleto = false;
        if (customSubtitleOverlay) {
            customSubtitleOverlay.innerHTML = '';
            customSubtitleOverlay.classList.add('oculta');
        }

        if (videoPlayer) {
            videoPlayer.pause();
            videoPlayer.removeAttribute('src');
            videoPlayer.load();
        }
        videoActualRuta = '';
        if (modalReproductor) modalReproductor.classList.add('oculta');

        if (abrioVideoDesdeHome || seccionActiva === 'home') {
            abrioVideoDesdeHome = false;
            cargarDashboardHome();
        } else if (coleccionActual) {
            const idxCol = bibliotecaGlobal.findIndex((c) => c.nombre === coleccionActual.nombre);
            const focoAlSalir = quedoVisto ? null : indexCerrado;
            dibujarEpisodios(idxCol, true, focoAlSalir);
        }
    });
}

iniciarApp();