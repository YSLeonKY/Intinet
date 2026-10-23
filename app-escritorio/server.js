const express = require('express');
const fs = require('fs');
const path = require('path');
const os = require('os');
const dgram = require('dgram');
const cors = require('cors');
const { dialog, ipcMain } = require('electron');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('ffmpeg-static');
const crypto = require('crypto');

let Bonjour = null;
try {
    const bonjourPkg = require('bonjour-service');
    Bonjour = bonjourPkg.Bonjour || bonjourPkg.default || bonjourPkg;
} catch (e) {
    Bonjour = null;
}

if (ffmpegPath) {
    ffmpeg.setFfmpegPath(ffmpegPath.replace('app.asar', 'app.asar.unpacked'));
}

const isWindows = process.platform === 'win32';
const fallbackAppData = isWindows
    ? process.env.APPDATA
    : (process.platform === 'darwin'
        ? path.join(process.env.HOME || '', 'Library', 'Application Support')
        : path.join(process.env.HOME || '', '.config'));

const dataPath = global.dataPath || path.join(fallbackAppData, 'Intinet', 'data');
const cachePath = path.join(dataPath, '.cache');

const archivoUsuarios = path.join(dataPath, 'usuarios.json');
const archivoVisibilidad = path.join(dataPath, 'visibilidad.json');
const archivoCarpetas = path.join(dataPath, 'carpetas.json');
const archivoProgreso = path.join(dataPath, 'progreso.json');
const archivoAjustes = path.join(dataPath, 'ajustes.json');

// Versión reactiva del catálogo: cambia cada vez que se agrega carpeta, video, portada o permiso
let catalogVersion = Date.now();
const watchersActivos = new Map();

function notificarCambioCatalogo() {
    catalogVersion = Date.now();
}

function inicializarEntorno() {
    if (!fs.existsSync(dataPath)) fs.mkdirSync(dataPath, { recursive: true });
    if (!fs.existsSync(cachePath)) fs.mkdirSync(cachePath, { recursive: true });
    if (!fs.existsSync(archivoCarpetas)) fs.writeFileSync(archivoCarpetas, '[]');
    if (!fs.existsSync(archivoProgreso)) fs.writeFileSync(archivoProgreso, '{}');
    if (!fs.existsSync(archivoUsuarios)) fs.writeFileSync(archivoUsuarios, '{}');
    if (!fs.existsSync(archivoVisibilidad)) fs.writeFileSync(archivoVisibilidad, '{}');
    if (!fs.existsSync(archivoAjustes)) {
        fs.writeFileSync(archivoAjustes, JSON.stringify({
            network: { localName: '', port: '', publicDomain: '' },
            isFirstRun: false
        }, null, 2));
    }
}
inicializarEntorno();

// Observador automático de archivos en disco para detectar nuevos videos o portadas al instante
function actualizarWatchersCarpetas() {
    try {
        const carpetas = JSON.parse(fs.readFileSync(archivoCarpetas, 'utf8'));
        const rutasActuales = new Set(carpetas.map((c) => c.ruta));

        for (const [ruta, watcher] of watchersActivos.entries()) {
            if (!rutasActuales.has(ruta)) {
                try { watcher.close(); } catch (e) {}
                watchersActivos.delete(ruta);
            }
        }

        rutasActuales.forEach((ruta) => {
            if (!watchersActivos.has(ruta) && fs.existsSync(ruta)) {
                try {
                    let debounceTimer = null;
                    const w = fs.watch(ruta, { recursive: true }, (eventType, filename) => {
                        if (!filename) return;
                        const norm = String(filename).replace(/\\/g, '/');
                        // Ignorar cambios en miniaturas o historial para no recargar innecesariamente
                        if (norm.includes('.miniaturas') || norm.includes('.historial')) return;
                        if (debounceTimer) clearTimeout(debounceTimer);
                        debounceTimer = setTimeout(() => {
                            notificarCambioCatalogo();
                        }, 600);
                    });
                    watchersActivos.set(ruta, w);
                } catch (e) {}
            }
        });
    } catch (e) {}
}
actualizarWatchersCarpetas();

function obtenerIPLocal() {
    const interfaces = os.networkInterfaces();
    let ipCandidata = '127.0.0.1';
    for (const nombre of Object.keys(interfaces)) {
        const nMin = nombre.toLowerCase();
        if (nMin.includes('vethernet') || nMin.includes('vmware') || nMin.includes('vbox') || nMin.includes('wsl') || nMin.includes('docker')) {
            continue;
        }
        const lista = interfaces[nombre] || [];
        for (const iface of lista) {
            if (iface.family === 'IPv4' && !iface.internal) {
                if (iface.address.startsWith('192.168.') || iface.address.startsWith('10.')) {
                    return iface.address;
                }
                ipCandidata = iface.address;
            }
        }
    }
    return ipCandidata;
}

function limpiarNombreRed(nombre) {
    if (!nombre) return '';
    return String(nombre)
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9-]/g, '');
}

const posiblesRutasUI = [
    process.resourcesPath ? path.join(process.resourcesPath, 'src-ui') : null,
    path.join(__dirname, 'src-ui'),
    path.join(__dirname, '..', 'src-ui'),
    __dirname
].filter(Boolean);

let rutaUI = __dirname;
for (const r of posiblesRutasUI) {
    if (fs.existsSync(path.join(r, 'index.html'))) {
        rutaUI = r;
        break;
    }
}

function cifrarPassword(password) {
    return crypto.createHash('sha256').update(password).digest('hex');
}

function buscarClaveUsuario(usuariosObj, nombreBuscado) {
    if (!nombreBuscado) return null;
    const limpio = String(nombreBuscado).trim().toLowerCase();
    return Object.keys(usuariosObj).find((k) => k.toLowerCase() === limpio) || null;
}

function verificarEsHost(usuariosObj, nombreUsuario) {
    const clave = buscarClaveUsuario(usuariosObj, nombreUsuario);
    return Boolean(clave && usuariosObj[clave] && usuariosObj[clave].rol === 'host');
}

function estaEnWhitelist(listaPermitidos = [], nombreUsuario = '') {
    if (!nombreUsuario || !Array.isArray(listaPermitidos)) return false;
    const limpio = String(nombreUsuario).trim().toLowerCase();
    return listaPermitidos.some((u) => String(u).trim().toLowerCase() === limpio);
}

function obtenerInfoPortatil(rutaVideo) {
    try {
        const carpetas = JSON.parse(fs.readFileSync(archivoCarpetas, 'utf8'));
        const cBase = carpetas.find((c) => String(rutaVideo || '').startsWith(c.ruta));
        if (cBase) {
            const carpetaHistorial = path.join(cBase.ruta, '.datos', '.historial');
            if (!fs.existsSync(carpetaHistorial)) fs.mkdirSync(carpetaHistorial, { recursive: true });
            return {
                rutaArchivo: path.join(carpetaHistorial, 'resume_state.json'),
                rutaRelativa: String(rutaVideo).substring(cBase.ruta.length)
            };
        }
    } catch (e) {}
    return { rutaArchivo: archivoProgreso, rutaRelativa: String(rutaVideo || '') };
}

let instanciaServidor = null;
let servidorActivo = false;
let puertoActivo = null;
let instanciaBonjour = null;
let socketUDP = null;
const socketsActivos = new Set();

const nucleo = {
    obtenerConfig: () => {
        const cfg = JSON.parse(fs.readFileSync(archivoAjustes, 'utf8'));
        cfg.serverRunning = servidorActivo;
        cfg.localIP = obtenerIPLocal();
        cfg.catalogVersion = catalogVersion;
        return cfg;
    },
    guardarConfig: (nuevosDatos = {}) => {
        const configActual = JSON.parse(fs.readFileSync(archivoAjustes, 'utf8'));
        configActual.isFirstRun = false;
        configActual.network.localName = limpiarNombreRed(nuevosDatos.localName);
        const puertoNum = parseInt(nuevosDatos.port, 10);
        configActual.network.port = (!isNaN(puertoNum) && puertoNum > 0) ? puertoNum : '';
        if (nuevosDatos.publicDomain !== undefined) {
            configActual.network.publicDomain = String(nuevosDatos.publicDomain).trim().toLowerCase();
        }
        fs.writeFileSync(archivoAjustes, JSON.stringify(configActual, null, 2));
        return { success: true, config: nucleo.obtenerConfig() };
    },
    registro: ({ usuario, password } = {}) => {
        const userLimpio = String(usuario || '').trim();
        if (!userLimpio) return { success: false, message: 'Escribe un nombre de usuario válido.' };

        const usuarios = JSON.parse(fs.readFileSync(archivoUsuarios, 'utf8'));
        const claveExistente = buscarClaveUsuario(usuarios, userLimpio);

        if (claveExistente && !usuarios[claveExistente].isLocal) {
            return { success: false, message: 'Este usuario ya está registrado con contraseña.' };
        }

        const existeHostReal = Object.values(usuarios).some((u) => u.rol === 'host' && !u.isLocal);
        let rolAsignado = 'guest';
        let esLocal = true;
        let hashGuardado = null;

        if (password) {
            esLocal = false;
            hashGuardado = cifrarPassword(password);
            rolAsignado = !existeHostReal ? 'host' : 'user';
        }

        const nombreGuardar = claveExistente || userLimpio;
        usuarios[nombreGuardar] = { hash: hashGuardado, isLocal: esLocal, rol: rolAsignado };
        fs.writeFileSync(archivoUsuarios, JSON.stringify(usuarios, null, 2));
        return { success: true, rol: rolAsignado };
    },
    login: ({ usuario, password } = {}) => {
        const userLimpio = String(usuario || '').trim();
        const usuarios = JSON.parse(fs.readFileSync(archivoUsuarios, 'utf8'));
        const claveReal = buscarClaveUsuario(usuarios, userLimpio);

        if (password) {
            const hashIntento = cifrarPassword(password);
            if (claveReal && !usuarios[claveReal].isLocal && usuarios[claveReal].hash === hashIntento) {
                return { success: true, usuarioFinal: claveReal, rol: usuarios[claveReal].rol };
            }
            return { success: false, message: 'Contraseña incorrecta o usuario no existe.' };
        }

        if (claveReal && !usuarios[claveReal].isLocal) {
            return { success: false, message: 'Esta cuenta requiere contraseña para ingresar.' };
        }
        const nombreFinal = claveReal || userLimpio;
        if (!usuarios[nombreFinal]) {
            usuarios[nombreFinal] = { hash: null, isLocal: true, rol: 'guest' };
            fs.writeFileSync(archivoUsuarios, JSON.stringify(usuarios, null, 2));
        }
        return { success: true, usuarioFinal: nombreFinal, rol: 'guest' };
    },
    obtenerCarpetas: (usuarioRequest = '') => {
        let usuarios = {};
        try { usuarios = JSON.parse(fs.readFileSync(archivoUsuarios, 'utf8')); } catch (e) {}
        const esHost = verificarEsHost(usuarios, usuarioRequest);

        let carpetas = [];
        try { carpetas = JSON.parse(fs.readFileSync(archivoCarpetas, 'utf8')); } catch (e) { return []; }
        let visibilidad = {};
        try { visibilidad = JSON.parse(fs.readFileSync(archivoVisibilidad, 'utf8')); } catch (e) {}

        return carpetas.map((c) => {
            const v = visibilidad[c.ruta] || { estado: 'normal', permitidos: [] };
            return { ...c, estadoVisual: v.estado };
        }).filter((c) => {
            const v = visibilidad[c.ruta] || { estado: 'normal', permitidos: [] };
            if (v.estado === 'privado' && !esHost) return false;
            if (v.estado === 'restringido' && !esHost && !estaEnWhitelist(v.permitidos, usuarioRequest)) return false;
            return true;
        });
    },
    seleccionarCarpeta: async () => {
        const result = await dialog.showOpenDialog({ properties: ['openDirectory'], title: 'Seleccionar carpeta' });
        if (result.canceled || result.filePaths.length === 0) return { success: false };
        let carpetas = [];
        try { carpetas = JSON.parse(fs.readFileSync(archivoCarpetas, 'utf8')); } catch (e) {}
        if (!carpetas.find((c) => c.ruta === result.filePaths[0])) {
            carpetas.push({ ruta: result.filePaths[0], fecha: new Date().toISOString() });
            fs.writeFileSync(archivoCarpetas, JSON.stringify(carpetas, null, 2));
            actualizarWatchersCarpetas();
            notificarCambioCatalogo();
        }
        return { success: true, ruta: result.filePaths[0] };
    },
    eliminarCarpeta: (ruta) => {
        let carpetas = JSON.parse(fs.readFileSync(archivoCarpetas, 'utf8'));
        carpetas = carpetas.filter((c) => c.ruta !== ruta);
        fs.writeFileSync(archivoCarpetas, JSON.stringify(carpetas, null, 2));
        actualizarWatchersCarpetas();
        notificarCambioCatalogo();
        return { success: true };
    },
    obtenerVisibilidad: () => {
        try { return JSON.parse(fs.readFileSync(archivoVisibilidad, 'utf8')); } catch (e) { return {}; }
    },
    modificarVisibilidad: ({ serie, accion, usuarioPermitido } = {}) => {
        let visibilidad = {};
        try { visibilidad = JSON.parse(fs.readFileSync(archivoVisibilidad, 'utf8')); } catch (e) {}
        if (!visibilidad[serie]) visibilidad[serie] = { estado: 'normal', permitidos: [] };

        if (accion === 'restringir') {
            visibilidad[serie].estado = visibilidad[serie].estado === 'restringido' ? 'normal' : 'restringido';
        } else if (accion === 'privar') {
            visibilidad[serie].estado = visibilidad[serie].estado === 'privado' ? 'normal' : 'privado';
        } else if (accion === 'permitir' && usuarioPermitido) {
            if (visibilidad[serie].permitidos.includes(usuarioPermitido)) {
                visibilidad[serie].permitidos = visibilidad[serie].permitidos.filter((u) => u !== usuarioPermitido);
            } else {
                visibilidad[serie].permitidos.push(usuarioPermitido);
            }
        }
        if (visibilidad[serie].estado === 'normal' && visibilidad[serie].permitidos.length === 0) {
            delete visibilidad[serie];
        }
        fs.writeFileSync(archivoVisibilidad, JSON.stringify(visibilidad, null, 2));
        notificarCambioCatalogo();
        return { success: true, visibilidad };
    },
    obtenerBiblioteca: (usuarioRequest = '') => {
        let usuarios = {};
        try { usuarios = JSON.parse(fs.readFileSync(archivoUsuarios, 'utf8')); } catch (e) {}
        const esHost = verificarEsHost(usuarios, usuarioRequest);

        let carpetas = [];
        try { carpetas = JSON.parse(fs.readFileSync(archivoCarpetas, 'utf8')); } catch (e) { return []; }
        let visibilidad = {};
        try { visibilidad = JSON.parse(fs.readFileSync(archivoVisibilidad, 'utf8')); } catch (e) {}

        const biblioteca = {};
        const formatosValidos = ['.mp4', '.mkv', '.avi', '.webm', '.ts'];

        function escanear(directorio, nombreColeccion, raizCompartida) {
            try {
                const elementos = fs.readdirSync(directorio, { withFileTypes: true });
                elementos.forEach((el) => {
                    const rutaCompleta = path.join(directorio, el.name);
                    if (el.isDirectory() && !el.name.startsWith('.') && !el.name.startsWith('$')) {
                        escanear(rutaCompleta, nombreColeccion || el.name, raizCompartida);
                    } else if (el.isFile() && formatosValidos.includes(path.extname(el.name).toLowerCase())) {
                        const grupo = nombreColeccion || 'Películas Sueltas';
                        const infoVisibilidad = visibilidad[grupo] || { estado: 'normal', permitidos: [] };

                        if (infoVisibilidad.estado === 'privado' && !esHost) return;
                        if (infoVisibilidad.estado === 'restringido' && !esHost && !estaEnWhitelist(infoVisibilidad.permitidos, usuarioRequest)) return;

                        if (!biblioteca[grupo]) {
                            const rutaPortada = path.join(raizCompartida, '.datos', '.portadas', `${grupo}.jpg`);
                            const existePortada = fs.existsSync(rutaPortada);
                            let portadaMtime = 0;
                            if (existePortada) {
                                try { portadaMtime = Math.floor(fs.statSync(rutaPortada).mtimeMs); } catch (e) {}
                            }
                            biblioteca[grupo] = {
                                nombre: grupo,
                                rutaRaiz: raizCompartida,
                                portada: existePortada ? rutaPortada : null,
                                portadaVersion: portadaMtime || catalogVersion,
                                estadoVisual: infoVisibilidad.estado,
                                videos: []
                            };
                        }
                        biblioteca[grupo].videos.push({ nombre: el.name, rutaAbsoluta: rutaCompleta });
                    }
                });
            } catch (error) {}
        }

        carpetas.forEach((carpeta) => {
            const v = visibilidad[carpeta.ruta] || { estado: 'normal', permitidos: [] };
            if (v.estado === 'privado' && !esHost) return;
            if (v.estado === 'restringido' && !esHost && !estaEnWhitelist(v.permitidos, usuarioRequest)) return;

            if (fs.existsSync(carpeta.ruta)) {
                const carpetaDatos = path.join(carpeta.ruta, '.datos');
                if (!fs.existsSync(carpetaDatos)) fs.mkdirSync(carpetaDatos, { recursive: true });
                const carpetaPortadas = path.join(carpetaDatos, '.portadas');
                if (!fs.existsSync(carpetaPortadas)) fs.mkdirSync(carpetaPortadas, { recursive: true });
                escanear(carpeta.ruta, null, carpeta.ruta);
            }
        });
        return Object.values(biblioteca);
    },
    asignarPortada: async ({ nombreColeccion, rutaRaiz } = {}) => {
        const result = await dialog.showOpenDialog({
            properties: ['openFile'],
            filters: [{ name: 'Imágenes', extensions: ['jpg', 'jpeg', 'png'] }]
        });
        if (result.canceled || result.filePaths.length === 0) return { success: false };
        fs.copyFileSync(result.filePaths[0], path.join(rutaRaiz, '.datos', '.portadas', `${nombreColeccion}.jpg`));
        notificarCambioCatalogo();
        return { success: true };
    },
    generarMiniatura: (rutaVideo) => {
        return new Promise((resolve, reject) => {
            if (!rutaVideo || !fs.existsSync(rutaVideo)) return reject(new Error('No existe'));
            const carpetas = JSON.parse(fs.readFileSync(archivoCarpetas, 'utf8'));
            const carpetaBase = carpetas.find((c) => rutaVideo.startsWith(c.ruta));
            if (!carpetaBase) return reject(new Error('Sin carpeta base'));

            const carpetaMiniaturas = path.join(carpetaBase.ruta, '.datos', '.miniaturas');
            if (!fs.existsSync(carpetaMiniaturas)) fs.mkdirSync(carpetaMiniaturas, { recursive: true });

            const nombreSeguro = Buffer.from(rutaVideo).toString('base64').replace(/[/+=]/g, '') + '.jpg';
            const rutaMiniatura = path.join(carpetaMiniaturas, nombreSeguro);

            if (fs.existsSync(rutaMiniatura)) return resolve(rutaMiniatura);

            ffmpeg(rutaVideo)
                .screenshots({ timestamps: ['15%'], filename: nombreSeguro, folder: carpetaMiniaturas, size: '320x180' })
                .on('end', () => resolve(rutaMiniatura))
                .on('error', (err) => reject(err));
        });
    },
    obtenerProgreso: (usuario, rutaVideo) => {
        const { rutaArchivo, rutaRelativa } = obtenerInfoPortatil(rutaVideo);
        let progreso = {};
        if (fs.existsSync(rutaArchivo)) {
            try { progreso = JSON.parse(fs.readFileSync(rutaArchivo, 'utf8')); } catch (e) {}
        }
        const p = progreso[usuario] ? progreso[usuario][rutaRelativa] : null;
        if (typeof p !== 'object' || p === null) return { tiempo: Number(p) || 0, visto: false };
        return p;
    },
    guardarProgreso: ({ usuario, rutaVideo, tiempo, visto } = {}) => {
        const { rutaArchivo, rutaRelativa } = obtenerInfoPortatil(rutaVideo);
        let progreso = {};
        if (fs.existsSync(rutaArchivo)) {
            try { progreso = JSON.parse(fs.readFileSync(rutaArchivo, 'utf8')); } catch (e) {}
        }
        if (!progreso[usuario]) progreso[usuario] = {};

        let p = progreso[usuario][rutaRelativa];
        if (typeof p !== 'object' || p === null) p = { tiempo: Number(p) || 0, visto: false };

        if (typeof tiempo === 'number') p.tiempo = tiempo;
        if (typeof visto === 'boolean') p.visto = visto;

        progreso[usuario][rutaRelativa] = p;
        fs.writeFileSync(rutaArchivo, JSON.stringify(progreso, null, 2));
        return { success: true };
    }
};

const app = express();
app.use(cors({ origin: '*', methods: ['GET', 'POST', 'DELETE', 'OPTIONS'] }));
app.use(express.json());
app.use(express.static(rutaUI));

app.get('/', (req, res) => res.sendFile(path.join(rutaUI, 'index.html')));

app.get('/api/ping', (req, res) => {
    const cfg = nucleo.obtenerConfig();
    res.json({
        intinet: true,
        localName: cfg.network.localName || '',
        port: cfg.network.port,
        ip: cfg.localIP,
        catalogVersion: catalogVersion
    });
});

app.get('/api/config', (req, res) => {
    try { res.json(nucleo.obtenerConfig()); } catch (e) { res.status(500).json({ error: 'Error' }); }
});
app.post('/api/config', (req, res) => {
    try { res.json(nucleo.guardarConfig(req.body)); } catch (e) { res.status(500).json({ error: 'Error' }); }
});
app.post('/api/registro', (req, res) => res.json(nucleo.registro(req.body)));
app.post('/api/login', (req, res) => res.json(nucleo.login(req.body)));
app.get('/api/carpetas', (req, res) => res.json(nucleo.obtenerCarpetas(req.query.usuario)));
app.get('/api/seleccionar-carpeta', async (req, res) => {
    try { res.json(await nucleo.seleccionarCarpeta()); } catch (e) { res.status(500).json({ success: false }); }
});
app.delete('/api/carpetas', (req, res) => {
    try { res.json(nucleo.eliminarCarpeta(req.body.ruta)); } catch (e) { res.status(500).json({ success: false }); }
});
app.get('/api/visibilidad', (req, res) => res.json(nucleo.obtenerVisibilidad()));
app.post('/api/visibilidad', (req, res) => res.json(nucleo.modificarVisibilidad(req.body)));
app.get('/api/biblioteca', (req, res) => res.json(nucleo.obtenerBiblioteca(req.query.usuario)));
app.post('/api/asignar-portada', async (req, res) => {
    try { res.json(await nucleo.asignarPortada(req.body)); } catch (e) { res.status(500).json({ success: false }); }
});
app.get('/api/progreso', (req, res) => res.json(nucleo.obtenerProgreso(req.query.usuario, req.query.rutaVideo)));
app.post('/api/progreso', (req, res) => res.json(nucleo.guardarProgreso(req.body)));

app.get('/api/media', (req, res) => {
    const rutaImagen = req.query.ruta;
    if (rutaImagen && fs.existsSync(rutaImagen)) {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(rutaImagen, { dotfiles: 'allow' });
    } else {
        res.status(404).send('Imagen no encontrada');
    }
});

app.get('/api/miniatura', async (req, res) => {
    try {
        const rutaMini = await nucleo.generarMiniatura(req.query.ruta);
        res.sendFile(rutaMini, { dotfiles: 'allow' });
    } catch (e) {
        res.status(404).end();
    }
});

app.get('/api/stream', (req, res) => {
    const rutaVideo = req.query.ruta;
    if (!rutaVideo || !fs.existsSync(rutaVideo)) return res.status(404).end();
    const stat = fs.statSync(rutaVideo);
    const rango = req.headers.range;
    const ext = path.extname(rutaVideo).toLowerCase();
    const mapaTipos = { '.mp4': 'video/mp4', '.mkv': 'video/x-matroska', '.webm': 'video/webm' };
    const tipoVideo = mapaTipos[ext] || 'video/mp4';

    if (rango) {
        const partes = rango.replace(/bytes=/, '').split('-');
        const inicio = parseInt(partes[0], 10);
        const fin = partes[1] ? parseInt(partes[1], 10) : stat.size - 1;
        res.writeHead(206, {
            'Content-Range': `bytes ${inicio}-${fin}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': (fin - inicio) + 1,
            'Content-Type': tipoVideo
        });
        fs.createReadStream(rutaVideo, { start: inicio, end: fin }).pipe(res);
    } else {
        res.writeHead(200, { 'Content-Length': stat.size, 'Content-Type': tipoVideo });
        fs.createReadStream(rutaVideo).pipe(res);
    }
});

function iniciarRadarUDP(nombreLocal, puertoHTTP) {
    detenerRadarUDP();
    try {
        socketUDP = dgram.createSocket({ type: 'udp4', reuseAddr: true });
        socketUDP.on('message', (msg, rinfo) => {
            const texto = msg.toString().trim();
            if (texto.startsWith('INTINET_DISCOVER')) {
                const partes = texto.split(':');
                const nombreBuscado = partes[1] ? partes[1].toLowerCase() : '';
                if (!nombreBuscado || (nombreLocal && nombreLocal.toLowerCase() === nombreBuscado)) {
                    const respuesta = JSON.stringify({
                        intinet: true,
                        localName: nombreLocal || 'intinet',
                        ip: obtenerIPLocal(),
                        port: puertoHTTP
                    });
                    socketUDP.send(Buffer.from(respuesta), rinfo.port, rinfo.address);
                }
            }
        });
        socketUDP.bind(41234, '0.0.0.0', () => {
            try { socketUDP.setBroadcast(true); } catch (e) {}
        });
    } catch (e) {}
}

function detenerRadarUDP() {
    if (socketUDP) {
        try { socketUDP.close(); } catch (e) {}
        socketUDP = null;
    }
}

function publicarMDNS(nombreLocal, puerto) {
    detenerMDNS();
    if (!Bonjour || !nombreLocal) return;
    try {
        const ipActual = obtenerIPLocal();
        instanciaBonjour = new Bonjour();
        instanciaBonjour.publish({
            name: `intinet-${nombreLocal}`,
            type: 'http',
            port: puerto,
            host: `${nombreLocal}.local`,
            txt: { app: 'intinet', localName: nombreLocal, ip: ipActual, port: String(puerto) }
        });
    } catch (e) {}
}

function detenerMDNS() {
    if (instanciaBonjour) {
        try {
            instanciaBonjour.unpublishAll(() => {
                try { instanciaBonjour.destroy(); } catch (e) {}
            });
        } catch (e) {}
        instanciaBonjour = null;
    }
}

function iniciarServidorRed() {
    return new Promise((resolve) => {
        if (servidorActivo && instanciaServidor) {
            return resolve({ success: true, running: true, port: puertoActivo, localIP: obtenerIPLocal() });
        }
        let puerto = null;
        let nombreRed = '';
        try {
            const conf = JSON.parse(fs.readFileSync(archivoAjustes, 'utf8'));
            if (conf && conf.network && conf.network.port) puerto = parseInt(conf.network.port, 10);
            if (conf && conf.network && conf.network.localName) nombreRed = limpiarNombreRed(conf.network.localName);
        } catch (e) {}

        if (!puerto || isNaN(puerto) || puerto <= 0 || puerto > 65535) {
            return resolve({
                success: false,
                running: false,
                message: 'Ingresa un número de puerto válido antes de encender el servidor.'
            });
        }

        const srv = app.listen(puerto, '0.0.0.0', () => {
            instanciaServidor = srv;
            servidorActivo = true;
            puertoActivo = puerto;
            publicarMDNS(nombreRed, puerto);
            iniciarRadarUDP(nombreRed, puerto);
            console.log(`🚀 Servidor Intinet ENCENDIDO en puerto ${puerto}`);
            resolve({ success: true, running: true, port: puerto, localIP: obtenerIPLocal(), localName: nombreRed });
        });

        srv.on('connection', (socket) => {
            socketsActivos.add(socket);
            socket.on('close', () => socketsActivos.delete(socket));
        });

        srv.on('error', (err) => {
            servidorActivo = false;
            instanciaServidor = null;
            resolve({
                success: false,
                running: false,
                message: err.code === 'EADDRINUSE' ? `El puerto ${puerto} está ocupado.` : err.message
            });
        });
    });
}

function detenerServidorRed() {
    return new Promise((resolve) => {
        detenerMDNS();
        detenerRadarUDP();
        if (!instanciaServidor || !servidorActivo) {
            servidorActivo = false;
            instanciaServidor = null;
            return resolve({ success: true, running: false });
        }
        for (const socket of socketsActivos) {
            socket.destroy();
        }
        socketsActivos.clear();
        if (typeof instanciaServidor.closeAllConnections === 'function') {
            instanciaServidor.closeAllConnections();
        }
        instanciaServidor.close(() => {
            servidorActivo = false;
            instanciaServidor = null;
            console.log('🛑 Servidor Intinet APAGADO');
            resolve({ success: true, running: false });
        });
    });
}

function escanearRedUDP(nombreFiltro = '') {
    return new Promise((resolve) => {
        const encontrados = new Map();
        const client = dgram.createSocket('udp4');
        client.on('message', (msg) => {
            try {
                const data = JSON.parse(msg.toString());
                if (data && data.intinet && data.ip && data.port) {
                    const url = `http://${data.ip}:${data.port}`;
                    encontrados.set(url, { ...data, url });
                }
            } catch (e) {}
        });
        client.bind(() => {
            try {
                client.setBroadcast(true);
                const payload = Buffer.from(`INTINET_DISCOVER:${String(nombreFiltro || '').trim().toLowerCase()}`);
                client.send(payload, 0, payload.length, 41234, '255.255.255.255');
            } catch (e) {}
        });
        setTimeout(() => {
            try { client.close(); } catch (e) {}
            resolve(Array.from(encontrados.values()));
        }, 1200);
    });
}

ipcMain.handle('api-call', async (event, { endpoint, method, body, query } = {}) => {
    try {
        if (endpoint === '/api/ping') {
            const cfg = nucleo.obtenerConfig();
            return {
                intinet: true,
                localName: cfg.network.localName || '',
                port: cfg.network.port,
                ip: cfg.localIP,
                catalogVersion: catalogVersion
            };
        }
        if (endpoint === '/api/config' && method === 'GET') return nucleo.obtenerConfig();
        if (endpoint === '/api/config' && method === 'POST') return nucleo.guardarConfig(body);
        if (endpoint === '/api/server/toggle' && method === 'POST') {
            return servidorActivo ? await detenerServidorRed() : await iniciarServidorRed();
        }
        if (endpoint === '/api/radar/scan') return await escanearRedUDP(query ? query.nombre : '');
        if (endpoint === '/api/login') return nucleo.login(body);
        if (endpoint === '/api/registro') return nucleo.registro(body);
        if (endpoint === '/api/carpetas' && method === 'GET') return nucleo.obtenerCarpetas(query ? query.usuario : '');
        if (endpoint === '/api/carpetas' && method === 'DELETE') return nucleo.eliminarCarpeta(body ? body.ruta : '');
        if (endpoint === '/api/seleccionar-carpeta') return await nucleo.seleccionarCarpeta();
        if (endpoint === '/api/visibilidad' && method === 'GET') return nucleo.obtenerVisibilidad();
        if (endpoint === '/api/visibilidad' && method === 'POST') return nucleo.modificarVisibilidad(body);
        if (endpoint === '/api/biblioteca') return nucleo.obtenerBiblioteca(query ? query.usuario : '');
        if (endpoint === '/api/asignar-portada') return await nucleo.asignarPortada(body);
        if (endpoint === '/api/progreso' && method === 'GET') {
            return nucleo.obtenerProgreso(query ? query.usuario : '', query ? query.rutaVideo : '');
        }
        if (endpoint === '/api/progreso' && method === 'POST') return nucleo.guardarProgreso(body);
        if (endpoint === '/api/miniatura') {
            const rutaMini = await nucleo.generarMiniatura(query ? query.ruta : '');
            return { success: true, ruta: rutaMini };
        }
        return {};
    } catch (e) {
        return { error: e.message || 'Error interno' };
    }
});

module.exports = { rutaUI, detenerServidorRed };