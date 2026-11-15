const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

// 1. Evitar múltiples instancias abiertas al mismo tiempo
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
    app.quit();
    process.exit(0);
}

// 2. Ruta de datos en %APPDATA%\Intinet\data (Windows) o ~/.config/Intinet/data (Linux)
app.setPath('userData', path.join(app.getPath('appData'), 'Intinet'));
const dataPath = path.join(app.getPath('userData'), 'data');
if (!fs.existsSync(dataPath)) {
    fs.mkdirSync(dataPath, { recursive: true });
}

global.dataPath = dataPath;

// 3. Cargar lógica del backend y controladores IPC (El servidor HTTP NO se enciende solo)
const backend = require('./server.js');

let ventanaPrincipal;

function crearVentana() {
    const rutaIcono = path.join(__dirname, 'icon.png');

    ventanaPrincipal = new BrowserWindow({
        width: 1100,
        height: 750,
        minWidth: 800,
        minHeight: 600,
        title: "Intinet",
        icon: fs.existsSync(rutaIcono) ? rutaIcono : undefined,
        autoHideMenuBar: true,
        backgroundColor: '#121212',
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false
        }
    });

    // Carga directa del archivo HTML desde el disco (No ocupa ni depende de ningún puerto)
    const indexHtml = path.join(backend.rutaUI, 'index.html');
    ventanaPrincipal.loadFile(indexHtml);

    ventanaPrincipal.on('closed', () => {
        ventanaPrincipal = null;
    });
}

app.commandLine.appendSwitch('js-flags', '--max-old-space-size=512');
app.commandLine.appendSwitch('enable-features', 'PlatformHEVCDecoderSupport,VaapiVideoDecoder');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

app.whenReady().then(crearVentana);

app.on('second-instance', () => {
    if (ventanaPrincipal) {
        if (ventanaPrincipal.isMinimized()) ventanaPrincipal.restore();
        ventanaPrincipal.focus();
    }
});

app.on('window-all-closed', () => {
    backend.detenerServidorRed();
    app.quit();
});

app.on('quit', () => {
    backend.detenerServidorRed();
    process.exit(0);
});