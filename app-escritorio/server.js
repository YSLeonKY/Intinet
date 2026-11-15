const express = require('express');
const fs = require('fs');
const path = require('path');
const os = require('os');
const dgram = require('dgram');
const zlib = require('zlib');
const cors = require('cors');
const { dialog, ipcMain, shell } = require('electron');
const { execFile, execFileSync, spawn } = require('child_process');
const ffmpegPath = require('ffmpeg-static');
const crypto = require('crypto');

let Bonjour = null;
try {
    const bonjourPkg = require('bonjour-service');
    Bonjour = bonjourPkg.Bonjour || bonjourPkg.default || bonjourPkg;
} catch (e) {
    Bonjour = null;
}

function resolverRutaFFmpeg() {
    const candidatos = [];
    if (ffmpegPath) {
        candidatos.push(ffmpegPath.replace('app.asar', 'app.asar.unpacked'));
        candidatos.push(ffmpegPath);
    }
    if (process.resourcesPath) {
        const exeName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
        candidatos.push(path.join(process.resourcesPath, 'app.asar.unpacked', 'node_modules', 'ffmpeg-static', exeName));
        candidatos.push(path.join(process.resourcesPath, 'ffmpeg', exeName));
        candidatos.push(path.join(process.resourcesPath, exeName));
    }
    for (const ruta of candidatos) {
        try {
            if (ruta && fs.existsSync(ruta)) return ruta;
        } catch (e) {}
    }
    return 'ffmpeg';
}

const rutaBinarioFFmpeg = resolverRutaFFmpeg();

function esUrlRemota(ruta) {
    return /^https?:\/\//i.test(String(ruta || '').trim());
}

const isWindows = process.platform === 'win32';
const fallbackAppData = isWindows
    ? process.env.APPDATA
    : (process.platform === 'darwin'
        ? path.join(process.env.HOME || '', 'Library', 'Application Support')
        : path.join(process.env.HOME || '', '.config'));

const dataPath = global.dataPath || path.join(fallbackAppData, 'Intinet', 'data');
const cachePath = path.join(dataPath, '.cache');
const cbzCacheRoot = path.join(cachePath, 'cbz_extracted');
const subsCacheRoot = path.join(cachePath, 'subs_vtt');
const transferPath = path.join(dataPath, 'Transferencias');

const archivoUsuarios = path.join(dataPath, 'usuarios.json');
const archivoVisibilidad = path.join(dataPath, 'visibilidad.json');
const archivoCarpetas = path.join(dataPath, 'carpetas.json');
const archivoProgreso = path.join(dataPath, 'progreso.json');
const archivoHistorial = path.join(dataPath, 'historial_reciente.json');
const archivoFavoritos = path.join(dataPath, 'favoritos.json');
const archivoTransferMeta = path.join(dataPath, 'transferencias_meta.json');
const archivoAjustes = path.join(dataPath, 'ajustes.json');

let catalogVersion = Date.now();
const watchersActivos = new Map();
const cacheEscaneoRAM = new Map();
const cacheStatVideos = new Map();
const cachePaginasCBZExtraidas = new Map();
const cacheTracksMultimedia = new Map();
const sesionesSubtitulosRAM = new Map();

function notificarCambioCatalogo() {
    catalogVersion = Date.now();
    cacheEscaneoRAM.clear();
    cacheStatVideos.clear();
}

function inicializarEntorno() {
    if (!fs.existsSync(dataPath)) fs.mkdirSync(dataPath, { recursive: true });
    if (!fs.existsSync(cachePath)) fs.mkdirSync(cachePath, { recursive: true });
    if (!fs.existsSync(cbzCacheRoot)) fs.mkdirSync(cbzCacheRoot, { recursive: true });
    if (!fs.existsSync(subsCacheRoot)) fs.mkdirSync(subsCacheRoot, { recursive: true });
    if (!fs.existsSync(transferPath)) fs.mkdirSync(transferPath, { recursive: true });
    if (!fs.existsSync(archivoCarpetas)) fs.writeFileSync(archivoCarpetas, '[]');
    if (!fs.existsSync(archivoProgreso)) fs.writeFileSync(archivoProgreso, '{}');
    if (!fs.existsSync(archivoHistorial)) fs.writeFileSync(archivoHistorial, '{}');
    if (!fs.existsSync(archivoFavoritos)) fs.writeFileSync(archivoFavoritos, '{}');
    if (!fs.existsSync(archivoTransferMeta)) fs.writeFileSync(archivoTransferMeta, '{}');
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

// =========================================================================
//    INSPECTOR DE PISTAS Y EXTRACTOR EN MEMORIA (PIPE:1) SIN SATURAR WI-FI
// =========================================================================
function analizarPistasConFFmpeg(rutaVideo) {
    return new Promise((resolve) => {
        const esRemoto = esUrlRemota(rutaVideo);
        if (!rutaVideo || (!esRemoto && !fs.existsSync(rutaVideo))) {
            return resolve({ duration: 0, videoCodec: 'h264', audio: [], subtitles: [], canRemux: true });
        }

        let claveCache = rutaVideo;
        if (!esRemoto) {
            try {
                const st = fs.statSync(rutaVideo);
                claveCache = `${rutaVideo}::${st.size}::${st.mtimeMs}`;
            } catch (e) {}
        }

        if (cacheTracksMultimedia.has(claveCache)) {
            return resolve(cacheTracksMultimedia.get(claveCache));
        }

        const args = ['-hide_banner', '-analyzeduration', '10M', '-probesize', '10M'];
        if (esRemoto) {
            args.push('-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5');
        }
        args.push('-i', rutaVideo);

        execFile(rutaBinarioFFmpeg, args, { windowsHide: true, timeout: 15000 }, (err, stdout, stderr) => {
            const out = String(stderr || '') + '\n' + String(stdout || '');
            let duration = 0;
            let videoCodec = 'h264';
            const durMatch = out.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
            if (durMatch) {
                duration = (parseInt(durMatch[1], 10) * 3600) + (parseInt(durMatch[2], 10) * 60) + parseFloat(durMatch[3]);
            }

            const audio = [];
            const subtitles = [];
            const lineas = out.split(/\r?\n/);
            let currentTrack = null;
            let enMetadataDeStream = false;

            for (const rawLine of lineas) {
                const videoMatch = rawLine.match(/^\s*Stream #0:\d+(?:\[[^\]]+\])?(?:\([^)]+\))?:\s*Video:\s*([^\s,(]+)/i);
                if (videoMatch) {
                    const vCodecRaw = (videoMatch[1] || '').toLowerCase();
                    if (vCodecRaw.includes('hevc') || vCodecRaw.includes('h265')) {
                        videoCodec = 'hevc';
                    }
                    currentTrack = null;
                    enMetadataDeStream = false;
                    continue;
                }

                const streamMatch = rawLine.match(/^\s*Stream #0:(\d+)(?:\[[^\]]+\])?(?:\(([^)]+)\))?:\s*(Audio|Subtitle):\s*([^\s,(]+)(.*)/i);
                if (streamMatch) {
                    const streamIndex = parseInt(streamMatch[1], 10);
                    const langRaw = (streamMatch[2] || '').trim();
                    const tipo = streamMatch[3].toLowerCase();
                    const codec = (streamMatch[4] || '').toLowerCase();
                    const resto = (streamMatch[5] || '').toLowerCase();

                    let channels = 0;
                    if (resto.includes('5.1')) channels = 6;
                    else if (resto.includes('7.1')) channels = 8;
                    else if (resto.includes('stereo') || resto.includes('2 channels')) channels = 2;
                    else if (resto.includes('mono') || resto.includes('1 channels')) channels = 1;

                    currentTrack = {
                        streamIndex,
                        language: langRaw === 'und' ? '' : langRaw,
                        codec,
                        channels,
                        title: '',
                        default: resto.includes('(default)'),
                        forced: resto.includes('(forced)')
                    };
                    enMetadataDeStream = false;

                    if (tipo === 'audio') {
                        currentTrack.index = audio.length;
                        currentTrack.id = audio.length + 1;
                        audio.push(currentTrack);
                    } else if (tipo === 'subtitle') {
                        const codecsImagenNoTexto = ['hdmv_pgs_subtitle', 'dvd_subtitle', 'dvb_subtitle', 'xsub'];
                        if (!codecsImagenNoTexto.includes(codec)) {
                            currentTrack.index = subtitles.length;
                            currentTrack.id = subtitles.length + 1;
                            subtitles.push(currentTrack);
                        } else {
                            currentTrack = null;
                        }
                    }
                    continue;
                }

                if (currentTrack) {
                    if (/^\s*Metadata:/i.test(rawLine)) {
                        enMetadataDeStream = true;
                        continue;
                    }
                    if (enMetadataDeStream) {
                        const metaMatch = rawLine.match(/^\s+([A-Za-z0-9_-]+)\s*:\s*(.+)$/);
                        if (metaMatch) {
                            const k = metaMatch[1].toLowerCase();
                            const v = metaMatch[2].trim();
                            if (k === 'title' && !currentTrack.title) {
                                currentTrack.title = v;
                            } else if ((k === 'language' || k === 'lang' || k === 'ietf') && (!currentTrack.language || k === 'ietf')) {
                                currentTrack.language = v === 'und' ? '' : v;
                            }
                        } else if (!/^\s+/.test(rawLine) || /^\s*Stream #/i.test(rawLine) || /^\s*Chapter #/i.test(rawLine)) {
                            enMetadataDeStream = false;
                            currentTrack = null;
                        }
                    }
                }
            }

            if (!esRemoto) {
                try {
                    const dirVideo = path.dirname(rutaVideo);
                    const baseVideo = path.basename(rutaVideo, path.extname(rutaVideo));
                    const archivosDir = fs.readdirSync(dirVideo);
                    archivosDir.forEach((f) => {
                        const ext = path.extname(f).toLowerCase();
                        if ((ext === '.srt' || ext === '.vtt' || ext === '.ass') && f.toLowerCase().startsWith(baseVideo.toLowerCase())) {
                            const sufijo = f.substring(baseVideo.length, f.length - ext.length).replace(/^[._-\s]+/, '');
                            subtitles.push({
                                index: subtitles.length,
                                id: subtitles.length + 1,
                                streamIndex: -1,
                                externalPath: path.join(dirVideo, f),
                                language: sufijo || 'es-419',
                                codec: ext.substring(1),
                                title: sufijo ? `Externo (${sufijo})` : 'Subtítulo Externo',
                                default: true,
                                forced: false
                            });
                        }
                    });
                } catch (e) {}
            }

            const resultado = { duration, videoCodec, audio, subtitles, canRemux: true };
            if (audio.length > 0 || subtitles.length > 0 || duration > 0) {
                cacheTracksMultimedia.set(claveCache, resultado);
            }
            resolve(resultado);
        });
    });
}

function parsearSegundosVTT(str) {
    const limpio = String(str || '').trim().replace(',', '.');
    const partes = limpio.split(':');
    if (partes.length === 3) {
        return (parseFloat(partes[0]) * 3600) + (parseFloat(partes[1]) * 60) + parseFloat(partes[2]);
    }
    if (partes.length === 2) {
        return (parseFloat(partes[0]) * 60) + parseFloat(partes[1]);
    }
    return 0;
}

function incorporarBloquesVTTEnMapa(textoVtt, mapaBloques) {
    let maxEnd = 0;
    if (!textoVtt) return maxEnd;
    const bloques = String(textoVtt).replace(/\r\n/g, '\n').split(/\n\s*\n/);
    for (const b of bloques) {
        const trimB = b.trim();
        if (!trimB || /^WEBVTT/i.test(trimB) || !trimB.includes('-->')) continue;
        const lineas = trimB.split('\n');
        const lineaTiempo = lineas.find((l) => l.includes('-->'));
        if (!lineaTiempo) continue;
        const [iniRaw, finRaw] = lineaTiempo.split('-->');
        const finStr = (finRaw || '').trim().split(' ')[0];
        const endSeg = parsearSegundosVTT(finStr);
        if (endSeg > maxEnd) maxEnd = endSeg;
        mapaBloques.set(trimB, endSeg);
    }
    return maxEnd;
}

function construirTextoWebVTTDesdeMapa(mapaBloques) {
    if (!mapaBloques || mapaBloques.size === 0) return 'WEBVTT\n\n';
    return 'WEBVTT\n\n' + Array.from(mapaBloques.keys()).join('\n\n') + '\n\n';
}

async function obtenerSubtituloWebVTTProgresivo(rutaVideo, subIndex, startTime = 0) {
    const esRemoto = esUrlRemota(rutaVideo);
    if (!rutaVideo || (!esRemoto && !fs.existsSync(rutaVideo))) {
        return { vtt: 'WEBVTT\n\n', complete: true, coveredUntil: 999999 };
    }

    const infoTracks = await analizarPistasConFFmpeg(rutaVideo);
    const pistaSub = (infoTracks && Array.isArray(infoTracks.subtitles)) ? infoTracks.subtitles[subIndex] : null;
    if (!pistaSub) {
        return { vtt: 'WEBVTT\n\n', complete: true, coveredUntil: 999999 };
    }

    let hashBase = '';
    if (!esRemoto) {
        try {
            const st = fs.statSync(rutaVideo);
            hashBase = crypto.createHash('md5').update(`${rutaVideo}::${st.size}::${st.mtimeMs}::sub_${subIndex}`).digest('hex');
        } catch (e) {
            hashBase = crypto.createHash('md5').update(`${rutaVideo}::sub_${subIndex}`).digest('hex');
        }
    } else {
        hashBase = crypto.createHash('md5').update(`${rutaVideo}::sub_${subIndex}`).digest('hex');
    }

    let sesion = sesionesSubtitulosRAM.get(hashBase);
    if (!sesion) {
        sesion = {
            bloques: new Map(),
            complete: false,
            coveredFrom: 0,
            coveredUntil: 0,
            activeProc: null
        };
        sesionesSubtitulosRAM.set(hashBase, sesion);
    }

    if (sesion.complete || (sesion.bloques.size > 0 && startTime >= sesion.coveredFrom && startTime + 45 <= sesion.coveredUntil)) {
        return {
            vtt: construirTextoWebVTTDesdeMapa(sesion.bloques),
            complete: sesion.complete,
            coveredUntil: sesion.coveredUntil
        };
    }

    const saltoFueraDeVentana = esRemoto && (startTime < sesion.coveredFrom || startTime > sesion.coveredUntil + 30);
    if (saltoFueraDeVentana && sesion.activeProc) {
        try { sesion.activeProc.kill('SIGKILL'); } catch (e) {}
        sesion.activeProc = null;
    }

    if (!sesion.activeProc) {
        const seekInicio = esRemoto ? Math.max(0, Math.floor(startTime - 3)) : 0;
        const limiteVentanaSeg = esRemoto ? (seekInicio + 180) : 999999;
        sesion.coveredFrom = Math.min(sesion.coveredFrom, seekInicio);
        if (sesion.coveredUntil < seekInicio) {
            sesion.coveredUntil = seekInicio;
        }

        const args = ['-hide_banner', '-loglevel', 'error'];
        if (pistaSub.externalPath && fs.existsSync(pistaSub.externalPath)) {
            args.push('-i', pistaSub.externalPath, '-f', 'webvtt', 'pipe:1');
        } else {
            if (esRemoto) {
                args.push('-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5');
            }
            if (seekInicio > 0) {
                args.push('-ss', String(seekInicio), '-copyts');
            }
            const mapTarget = (typeof pistaSub.streamIndex === 'number' && pistaSub.streamIndex >= 0)
                ? `0:${pistaSub.streamIndex}`
                : `0:s:${subIndex}`;
            args.push(
                '-i', rutaVideo,
                '-vn',
                '-an',
                '-map', mapTarget,
                '-c:s', 'webvtt',
                '-flush_packets', '1',
                '-f', 'webvtt',
                'pipe:1'
            );
        }

        const proc = spawn(rutaBinarioFFmpeg, args, { windowsHide: true });
        sesion.activeProc = proc;
        let acumuladoStdout = '';

        const timerCorteRed = esRemoto ? setTimeout(() => {
            if (sesion.activeProc === proc) {
                sesion.coveredUntil = Math.max(sesion.coveredUntil, seekInicio + 120);
                try { proc.kill('SIGKILL'); } catch (e) {}
                sesion.activeProc = null;
            }
        }, 7000) : null;

        proc.stdout.on('data', (chunk) => {
            acumuladoStdout += chunk.toString('utf8');
            const maxT = incorporarBloquesVTTEnMapa(acumuladoStdout, sesion.bloques);
            if (maxT > sesion.coveredUntil) {
                sesion.coveredUntil = maxT;
            }
            if (esRemoto && maxT >= limiteVentanaSeg) {
                if (timerCorteRed) clearTimeout(timerCorteRed);
                try { proc.kill('SIGKILL'); } catch (e) {}
                sesion.activeProc = null;
            }
        });

        proc.stderr.on('data', () => {});

        proc.on('close', (code) => {
            if (timerCorteRed) clearTimeout(timerCorteRed);
            if (!esRemoto && code === 0) {
                sesion.complete = true;
                sesion.coveredUntil = 999999;
            } else if (esRemoto && code === 0) {
                sesion.complete = true;
                sesion.coveredUntil = 999999;
            }
            if (sesion.activeProc === proc) {
                sesion.activeProc = null;
            }
        });

        proc.on('error', () => {
            if (timerCorteRed) clearTimeout(timerCorteRed);
            if (sesion.activeProc === proc) {
                sesion.activeProc = null;
            }
        });
    }

    const inicioEspera = Date.now();
    while (Date.now() - inicioEspera < 850) {
        if (sesion.bloques.size > 0 && sesion.coveredUntil >= startTime + 8) {
            break;
        }
        if (!sesion.activeProc) {
            break;
        }
        await new Promise((r) => setTimeout(r, 90));
    }

    return {
        vtt: construirTextoWebVTTDesdeMapa(sesion.bloques),
        complete: sesion.complete,
        coveredUntil: sesion.coveredUntil
    };
}

// =========================================================================
//    CONTROL DE AUTORÍA DE ARCHIVOS EN TRANSFERENCIAS
// =========================================================================
function leerMetaTransferencias() {
    try {
        if (fs.existsSync(archivoTransferMeta)) {
            return JSON.parse(fs.readFileSync(archivoTransferMeta, 'utf8'));
        }
    } catch (e) {}
    return {};
}

function registrarPropietarioTransferencia(nombreArchivo, usuario) {
    if (!nombreArchivo) return;
    try {
        const meta = leerMetaTransferencias();
        meta[nombreArchivo] = String(usuario || '').trim() || 'Anónimo';
        fs.writeFileSync(archivoTransferMeta, JSON.stringify(meta, null, 2));
    } catch (e) {}
}

function obtenerPropietarioTransferencia(nombreArchivo) {
    if (!nombreArchivo) return '';
    const meta = leerMetaTransferencias();
    return String(meta[nombreArchivo] || '').trim();
}

function eliminarPropietarioTransferencia(nombreArchivo) {
    if (!nombreArchivo) return;
    try {
        const meta = leerMetaTransferencias();
        delete meta[nombreArchivo];
        fs.writeFileSync(archivoTransferMeta, JSON.stringify(meta, null, 2));
    } catch (e) {}
}

// =========================================================================
//    DESCOMPRESOR UNIVERSAL DE .CBZ A CACHÉ LOCAL (ZIP / RAR / 7Z / AVIF)
// =========================================================================
function esEntradaImagenCBZValida(rawName) {
    if (!rawName) return false;
    const norm = String(rawName).replace(/\\/g, '/');
    if (norm.endsWith('/') || norm.includes('__MACOSX')) return false;
    const base = path.posix.basename(norm);
    if (base.startsWith('.') || base.toLowerCase() === 'thumbs.db') return false;
    const ext = path.posix.extname(base).toLowerCase();
    return ['.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif', '.bmp'].includes(ext);
}

function recolectarImagenesRecursivo(directorio, acumulador = []) {
    if (!fs.existsSync(directorio)) return acumulador;
    const items = fs.readdirSync(directorio, { withFileTypes: true });
    for (const it of items) {
        const full = path.join(directorio, it.name);
        if (it.isDirectory()) {
            if (!it.name.startsWith('.') && it.name !== '__MACOSX') {
                recolectarImagenesRecursivo(full, acumulador);
            }
        } else if (it.isFile() && esEntradaImagenCBZValida(it.name)) {
            try {
                if (fs.statSync(full).size > 0) acumulador.push(full);
            } catch (e) {}
        }
    }
    return acumulador;
}

function extraerCBZPorDirectorioCentralNativo(rutaCBZ, destinoDir) {
    let fd = null;
    try {
        const stat = fs.statSync(rutaCBZ);
        const fileSize = stat.size;
        if (fileSize < 22) return false;

        fd = fs.openSync(rutaCBZ, 'r');
        const maxSearch = Math.min(fileSize, 65557);
        const tailBuf = Buffer.alloc(maxSearch);
        fs.readSync(fd, tailBuf, 0, maxSearch, fileSize - maxSearch);

        let eocdPos = -1;
        for (let i = maxSearch - 22; i >= 0; i--) {
            if (tailBuf.readUInt32LE(i) === 0x06054b50) {
                eocdPos = i;
                break;
            }
        }
        if (eocdPos === -1) return false;

        const cdSize = tailBuf.readUInt32LE(eocdPos + 12);
        const cdOffset = tailBuf.readUInt32LE(eocdPos + 16);
        if (cdOffset + cdSize > fileSize) return false;

        const cdBuf = Buffer.alloc(cdSize);
        fs.readSync(fd, cdBuf, 0, cdSize, cdOffset);

        const entradas = [];
        let ptr = 0;
        while (ptr + 46 <= cdSize) {
            if (cdBuf.readUInt32LE(ptr) !== 0x02014b50) break;
            const flags = cdBuf.readUInt16LE(ptr + 8);
            const method = cdBuf.readUInt16LE(ptr + 10);
            const compSize = cdBuf.readUInt32LE(ptr + 20);
            const nameLen = cdBuf.readUInt16LE(ptr + 28);
            const extraLen = cdBuf.readUInt16LE(ptr + 30);
            const commentLen = cdBuf.readUInt16LE(ptr + 32);
            const localHeaderOffset = cdBuf.readUInt32LE(ptr + 42);

            const isUtf8 = (flags & 0x0800) !== 0;
            const rawName = cdBuf.subarray(ptr + 46, ptr + 46 + nameLen).toString(isUtf8 ? 'utf8' : 'latin1');
            const normName = rawName.replace(/\\/g, '/');

            if (esEntradaImagenCBZValida(normName) && compSize > 0 && compSize < 0xFFFFFFFF) {
                entradas.push({ name: normName, method, compSize, localHeaderOffset });
            }
            ptr += 46 + nameLen + extraLen + commentLen;
        }

        entradas.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

        let extraidas = 0;
        entradas.forEach((entry, idx) => {
            const lhBuf = Buffer.alloc(30);
            fs.readSync(fd, lhBuf, 0, 30, entry.localHeaderOffset);
            if (lhBuf.readUInt32LE(0) !== 0x04034b50) return;

            const lNameLen = lhBuf.readUInt16LE(26);
            const lExtraLen = lhBuf.readUInt16LE(28);
            const dataOffset = entry.localHeaderOffset + 30 + lNameLen + lExtraLen;

            const compBuf = Buffer.alloc(entry.compSize);
            fs.readSync(fd, compBuf, 0, entry.compSize, dataOffset);

            let outBuf = null;
            if (entry.method === 0) outBuf = compBuf;
            else if (entry.method === 8) outBuf = zlib.inflateRawSync(compBuf);

            if (outBuf && outBuf.length > 0) {
                const ext = path.posix.extname(entry.name).toLowerCase() || '.jpg';
                const safeName = `page_${String(idx + 1).padStart(4, '0')}_${sanitizarNombreArchivo(path.posix.basename(entry.name, ext))}${ext}`;
                fs.writeFileSync(path.join(destinoDir, safeName), outBuf);
                extraidas++;
            }
        });

        return extraidas > 0;
    } catch (e) {
        return false;
    } finally {
        if (fd !== null) {
            try { fs.closeSync(fd); } catch (e) {}
        }
    }
}

function obtenerPaginasExtraidasCBZ(rutaCBZ) {
    if (!rutaCBZ || !fs.existsSync(rutaCBZ)) return [];
    if (String(rutaCBZ).toLowerCase().endsWith('.pdf')) return [];

    if (cachePaginasCBZExtraidas.has(rutaCBZ)) {
        const guardadas = cachePaginasCBZExtraidas.get(rutaCBZ);
        if (guardadas.length > 0 && fs.existsSync(guardadas[0])) {
            return guardadas;
        }
    }

    let hashCap = '';
    try {
        const st = fs.statSync(rutaCBZ);
        hashCap = crypto.createHash('md5').update(`${rutaCBZ}::${st.size}::${st.mtimeMs}`).digest('hex');
    } catch (e) {
        hashCap = crypto.createHash('md5').update(String(rutaCBZ)).digest('hex');
    }

    const capDir = path.join(cbzCacheRoot, hashCap);
    if (!fs.existsSync(capDir)) fs.mkdirSync(capDir, { recursive: true });

    let archivos = recolectarImagenesRecursivo(capDir);
    if (archivos.length === 0) {
        extraerCBZPorDirectorioCentralNativo(rutaCBZ, capDir);
        archivos = recolectarImagenesRecursivo(capDir);
    }

    if (archivos.length === 0) {
        try {
            execFileSync('tar', ['-xf', rutaCBZ, '-C', capDir], { windowsHide: true, timeout: 25000 });
            archivos = recolectarImagenesRecursivo(capDir);
        } catch (e) {}
    }

    archivos.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    if (archivos.length > 0) {
        cachePaginasCBZExtraidas.set(rutaCBZ, archivos);
    }
    return archivos;
}

function obtenerMimePorExtension(rutaArchivo) {
    const ext = path.extname(String(rutaArchivo || '')).toLowerCase();
    if (ext === '.pdf') return 'application/pdf';
    if (ext === '.png') return 'image/png';
    if (ext === '.webp') return 'image/webp';
    if (ext === '.avif') return 'image/avif';
    if (ext === '.gif') return 'image/gif';
    if (ext === '.bmp') return 'image/bmp';
    return 'image/jpeg';
}

function actualizarWatchersCarpetas() {
    try {
        const carpetas = JSON.parse(fs.readFileSync(archivoCarpetas, 'utf8'));
        const rutasActuales = new Set(carpetas.map((c) => c.ruta));
        rutasActuales.add(transferPath);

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
                        if (norm.includes('.miniaturas') || norm.includes('.historial')) return;
                        if (debounceTimer) clearTimeout(debounceTimer);
                        debounceTimer = setTimeout(() => {
                            notificarCambioCatalogo();
                        }, 500);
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
            const relRaw = String(rutaVideo).substring(cBase.ruta.length).replace(/\\/g, '/');
            const relNormalizada = relRaw.startsWith('/') ? relRaw : ('/' + relRaw);
            return {
                carpetaRaiz: cBase.ruta,
                carpetaHistorial,
                rutaArchivo: path.join(carpetaHistorial, 'resume_state.json'),
                rutaContinue: path.join(carpetaHistorial, 'continue_watching.json'),
                rutaFavoritos: path.join(carpetaHistorial, 'favoritos.json'),
                rutaRelativa: relNormalizada
            };
        }
    } catch (e) {}
    return {
        carpetaRaiz: null,
        carpetaHistorial: dataPath,
        rutaArchivo: archivoProgreso,
        rutaContinue: archivoHistorial,
        rutaFavoritos: archivoFavoritos,
        rutaRelativa: String(rutaVideo || '').replace(/\\/g, '/')
    };
}

function sanitizarNombreArchivo(nombre) {
    const base = path.basename(String(nombre || 'archivo_' + Date.now()));
    return base.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');
}

function extraerFrameConFFmpeg(rutaVideo, rutaDestino, segundoBusqueda) {
    return new Promise((resolve, reject) => {
        const args = [
            '-y',
            '-ss', String(segundoBusqueda),
            '-i', rutaVideo,
            '-frames:v', '1',
            '-vf', 'scale=320:180:force_original_aspect_ratio=increase,crop=320:180',
            '-q:v', '5',
            rutaDestino
        ];
        execFile(rutaBinarioFFmpeg, args, { windowsHide: true, timeout: 15000 }, (err) => {
            if (!err && fs.existsSync(rutaDestino) && fs.statSync(rutaDestino).size > 0) {
                resolve(rutaDestino);
            } else {
                reject(err || new Error('No se pudo extraer frame'));
            }
        });
    });
}

let instanciaServidor = null;
let instanciaLoopback = null;
let puertoLoopback = 0;
let servidorActivo = false;
let puertoActivo = null;
let instanciaBonjour = null;
let socketUDP = null;
const socketsActivos = new Set();

function obtenerUrlBaseLoopback() {
    if (servidorActivo && puertoActivo) {
        return `http://127.0.0.1:${puertoActivo}`;
    }
    return `http://127.0.0.1:${puertoLoopback}`;
}

const nucleo = {
    obtenerConfig: () => {
        const cfg = JSON.parse(fs.readFileSync(archivoAjustes, 'utf8'));
        cfg.serverRunning = servidorActivo;
        cfg.localIP = obtenerIPLocal();
        cfg.catalogVersion = catalogVersion;
        cfg.internalBaseUrl = obtenerUrlBaseLoopback();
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
    obtenerFavoritos: (usuario = '') => {
        const acumulados = new Set();
        if (!usuario) return [];
        try {
            const carpetas = JSON.parse(fs.readFileSync(archivoCarpetas, 'utf8'));
            carpetas.forEach((c) => {
                const rutaFav = path.join(c.ruta, '.datos', '.historial', 'favoritos.json');
                if (fs.existsSync(rutaFav)) {
                    try {
                        const obj = JSON.parse(fs.readFileSync(rutaFav, 'utf8'));
                        const claveUsr = buscarClaveUsuario(obj, usuario) || usuario;
                        const arr = Array.isArray(obj[claveUsr]) ? obj[claveUsr] : [];
                        arr.forEach((s) => { if (s) acumulados.add(String(s).trim()); });
                    } catch (e) {}
                }
            });
            if (fs.existsSync(archivoFavoritos)) {
                const objLocal = JSON.parse(fs.readFileSync(archivoFavoritos, 'utf8'));
                const claveUsr = buscarClaveUsuario(objLocal, usuario) || usuario;
                const arr = Array.isArray(objLocal[claveUsr]) ? objLocal[claveUsr] : [];
                arr.forEach((s) => { if (s) acumulados.add(String(s).trim()); });
            }
        } catch (e) {}
        return Array.from(acumulados);
    },
    alternarFavorito: ({ usuario, serie, rutaRaiz } = {}) => {
        if (!usuario || !serie) return { success: false };
        const serieLimpia = String(serie).trim();
        try {
            const actuales = nucleo.obtenerFavoritos(usuario);
            const yaEsFav = actuales.some((s) => s.toLowerCase() === serieLimpia.toLowerCase());

            const actualizarArchivoFav = (rutaArch) => {
                let obj = {};
                if (fs.existsSync(rutaArch)) {
                    try { obj = JSON.parse(fs.readFileSync(rutaArch, 'utf8')); } catch (e) {}
                }
                const claveUsr = buscarClaveUsuario(obj, usuario) || usuario;
                const lista = Array.isArray(obj[claveUsr]) ? obj[claveUsr] : [];
                const filtrada = lista.filter((s) => String(s).trim().toLowerCase() !== serieLimpia.toLowerCase());
                if (!yaEsFav) filtrada.push(serieLimpia);
                obj[claveUsr] = filtrada;
                fs.writeFileSync(rutaArch, JSON.stringify(obj, null, 2));
            };

            if (rutaRaiz && fs.existsSync(rutaRaiz)) {
                const dirHist = path.join(rutaRaiz, '.datos', '.historial');
                if (!fs.existsSync(dirHist)) fs.mkdirSync(dirHist, { recursive: true });
                actualizarArchivoFav(path.join(dirHist, 'favoritos.json'));
            }
            actualizarArchivoFav(archivoFavoritos);
            return { success: true, favorito: !yaEsFav };
        } catch (e) {
            return { success: false };
        }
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
    escanearMultimediaPorTipo: (usuarioRequest = '', extensionesValidas = [], nombrePorDefecto = 'Archivos Sueltos') => {
        const claveCache = `${catalogVersion}::${String(usuarioRequest).toLowerCase()}::${nombrePorDefecto}`;
        if (cacheEscaneoRAM.has(claveCache)) {
            return cacheEscaneoRAM.get(claveCache);
        }

        let usuarios = {};
        try { usuarios = JSON.parse(fs.readFileSync(archivoUsuarios, 'utf8')); } catch (e) {}
        const esHost = verificarEsHost(usuarios, usuarioRequest);

        let carpetas = [];
        try { carpetas = JSON.parse(fs.readFileSync(archivoCarpetas, 'utf8')); } catch (e) { return []; }
        let visibilidad = {};
        try { visibilidad = JSON.parse(fs.readFileSync(archivoVisibilidad, 'utf8')); } catch (e) {}

        const biblioteca = {};

        function escanear(directorio, nombreColeccion, raizCompartida) {
            try {
                const elementos = fs.readdirSync(directorio, { withFileTypes: true });
                elementos.forEach((el) => {
                    const rutaCompleta = path.join(directorio, el.name);
                    if (el.isDirectory() && !el.name.startsWith('.') && !el.name.startsWith('$')) {
                        escanear(rutaCompleta, nombreColeccion || el.name, raizCompartida);
                    } else if (el.isFile() && extensionesValidas.includes(path.extname(el.name).toLowerCase())) {
                        const grupo = nombreColeccion || path.basename(raizCompartida) || nombrePorDefecto;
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

        const resultado = Object.values(biblioteca);
        resultado.forEach((col) => {
            col.videos.sort((a, b) => a.nombre.localeCompare(b.nombre, undefined, { numeric: true, sensitivity: 'base' }));
            if (!col.portada && col.videos.length > 0) {
                const primeraImg = col.videos.find((x) => ['.jpg', '.jpeg', '.png', '.webp', '.avif'].includes(path.extname(x.nombre).toLowerCase()));
                if (primeraImg) {
                    col.portada = primeraImg.rutaAbsoluta;
                }
            }
        });

        cacheEscaneoRAM.set(claveCache, resultado);
        return resultado;
    },
    obtenerBiblioteca: (usuarioRequest = '') => {
        return nucleo.escanearMultimediaPorTipo(usuarioRequest, ['.mp4', '.mkv', '.avi', '.webm', '.ts'], 'Películas Sueltas');
    },
    obtenerBibliotecaFotos: (usuarioRequest = '') => {
        return nucleo.escanearMultimediaPorTipo(usuarioRequest, ['.cbz', '.pdf', '.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif', '.bmp'], 'Mangas e Imágenes');
    },
    asignarPortada: async ({ nombreColeccion, rutaRaiz } = {}) => {
        const result = await dialog.showOpenDialog({
            properties: ['openFile'],
            filters: [{ name: 'Imágenes', extensions: ['jpg', 'jpeg', 'png', 'webp'] }]
        });
        if (result.canceled || result.filePaths.length === 0) return { success: false };
        fs.copyFileSync(result.filePaths[0], path.join(rutaRaiz, '.datos', '.portadas', `${nombreColeccion}.jpg`));
        notificarCambioCatalogo();
        return { success: true };
    },
    generarMiniatura: async (rutaVideo) => {
        if (!rutaVideo || !fs.existsSync(rutaVideo)) throw new Error('No existe');
        const carpetas = JSON.parse(fs.readFileSync(archivoCarpetas, 'utf8'));
        const carpetaBase = carpetas.find((c) => rutaVideo.startsWith(c.ruta));

        const carpetaMiniaturas = carpetaBase
            ? path.join(carpetaBase.ruta, '.datos', '.miniaturas')
            : cachePath;

        if (!fs.existsSync(carpetaMiniaturas)) {
            fs.mkdirSync(carpetaMiniaturas, { recursive: true });
        }

        const nombreSeguro = Buffer.from(rutaVideo).toString('base64').replace(/[/+=]/g, '') + '.jpg';
        const rutaMiniatura = path.join(carpetaMiniaturas, nombreSeguro);

        if (fs.existsSync(rutaMiniatura) && fs.statSync(rutaMiniatura).size > 0) {
            return rutaMiniatura;
        }

        if (rutaVideo.toLowerCase().endsWith('.cbz')) {
            const extraidas = obtenerPaginasExtraidasCBZ(rutaVideo);
            if (extraidas.length > 0 && fs.existsSync(extraidas[0])) {
                fs.copyFileSync(extraidas[0], rutaMiniatura);
                return rutaMiniatura;
            }
            throw new Error('Sin portada CBZ');
        }

        try {
            return await extraerFrameConFFmpeg(rutaVideo, rutaMiniatura, 15);
        } catch (err) {
            return await extraerFrameConFFmpeg(rutaVideo, rutaMiniatura, 2);
        }
    },
    guardarMiniaturaBase64: ({ ruta, dataUrl } = {}) => {
        try {
            if (!ruta || !dataUrl || !dataUrl.includes(',')) return { success: false };
            const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
            if (buf.length < 400) return { success: false };

            const carpetas = JSON.parse(fs.readFileSync(archivoCarpetas, 'utf8'));
            const carpetaBase = carpetas.find((c) => String(ruta).startsWith(c.ruta));
            const carpetaMiniaturas = carpetaBase
                ? path.join(carpetaBase.ruta, '.datos', '.miniaturas')
                : cachePath;

            if (!fs.existsSync(carpetaMiniaturas)) {
                fs.mkdirSync(carpetaMiniaturas, { recursive: true });
            }
            const nombreSeguro = Buffer.from(String(ruta)).toString('base64').replace(/[/+=]/g, '') + '.jpg';
            fs.writeFileSync(path.join(carpetaMiniaturas, nombreSeguro), buf);
            return { success: true };
        } catch (e) {
            return { success: false };
        }
    },
    obtenerProgreso: (usuario, rutaVideo) => {
        const { rutaArchivo, rutaRelativa } = obtenerInfoPortatil(rutaVideo);
        let progreso = {};
        if (fs.existsSync(rutaArchivo)) {
            try { progreso = JSON.parse(fs.readFileSync(rutaArchivo, 'utf8')); } catch (e) {}
        }
        const claveUsr = buscarClaveUsuario(progreso, usuario) || usuario;
        const userMap = progreso[claveUsr] || {};
        const relWin = rutaRelativa.replace(/\//g, '\\');
        const p = userMap[rutaRelativa] || userMap[relWin] || null;
        if (typeof p !== 'object' || p === null) return { tiempo: Number(p) || 0, visto: false };
        return p;
    },
    guardarProgreso: (payload = {}) => {
        const { usuario, rutaVideo, tiempo, visto, marcarAnteriores, anterioresIds } = payload;
        const { carpetaRaiz, rutaArchivo, rutaRelativa } = obtenerInfoPortatil(rutaVideo);
        let progreso = {};
        if (fs.existsSync(rutaArchivo)) {
            try { progreso = JSON.parse(fs.readFileSync(rutaArchivo, 'utf8')); } catch (e) {}
        }
        const claveUsr = buscarClaveUsuario(progreso, usuario) || usuario;
        if (!progreso[claveUsr]) progreso[claveUsr] = {};

        const relWin = rutaRelativa.replace(/\//g, '\\');
        let p = progreso[claveUsr][rutaRelativa] || progreso[claveUsr][relWin];
        if (typeof p !== 'object' || p === null) p = { tiempo: Number(p) || 0, visto: false };

        if (typeof tiempo === 'number') p.tiempo = tiempo;
        if (typeof visto === 'boolean') p.visto = visto;

        delete progreso[claveUsr][relWin];
        progreso[claveUsr][rutaRelativa] = p;

        if (marcarAnteriores && Array.isArray(anterioresIds)) {
            anterioresIds.forEach((antId) => {
                if (antId) {
                    const prev = progreso[claveUsr][antId] || { tiempo: 0, visto: false };
                    progreso[claveUsr][antId] = { tiempo: Number(prev.tiempo) || 0, visto: true };
                }
            });
        }

        if (marcarAnteriores && carpetaRaiz) {
            try {
                const dirSerie = path.dirname(rutaVideo);
                if (fs.existsSync(dirSerie)) {
                    const exts = ['.mp4', '.mkv', '.avi', '.webm', '.ts', '.cbz', '.pdf'];
                    const archivosSerie = fs.readdirSync(dirSerie)
                        .filter((f) => exts.includes(path.extname(f).toLowerCase()))
                        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

                    const nombreActual = path.basename(rutaVideo);
                    for (const nombreEp of archivosSerie) {
                        if (nombreEp === nombreActual) break;
                        const fullEp = path.join(dirSerie, nombreEp);
                        const relEpRaw = fullEp.substring(carpetaRaiz.length).replace(/\\/g, '/');
                        const relEp = relEpRaw.startsWith('/') ? relEpRaw : ('/' + relEpRaw);
                        const relEpWin = relEp.replace(/\//g, '\\');
                        const prev = progreso[claveUsr][relEp] || progreso[claveUsr][relEpWin] || { tiempo: 0, visto: false };
                        delete progreso[claveUsr][relEpWin];
                        progreso[claveUsr][relEp] = { tiempo: Number(prev.tiempo) || 0, visto: true };
                    }
                }
            } catch (e) {}
        }

        fs.writeFileSync(rutaArchivo, JSON.stringify(progreso, null, 2));

        if (payload.actualizarHistorial || (typeof tiempo === 'number' && tiempo > 1) || Boolean(visto)) {
            nucleo.actualizarEntradaHistorial(usuario, payload);
        }
        return { success: true };
    },
    actualizarEntradaHistorial: (usuario, payload = {}) => {
        if (!usuario) return;
        try {
            let rutaVideo = String(payload.rutaVideo || '');
            if (!rutaVideo) return;
            const infoPortatil = obtenerInfoPortatil(rutaVideo);
            const archivoGuardar = infoPortatil.rutaContinue || archivoHistorial;

            let todoHistorial = {};
            if (fs.existsSync(archivoGuardar)) {
                try { todoHistorial = JSON.parse(fs.readFileSync(archivoGuardar, 'utf8')); } catch (e) {}
            }
            const claveUsr = buscarClaveUsuario(todoHistorial, usuario) || usuario;
            const listaUsuario = Array.isArray(todoHistorial[claveUsr]) ? todoHistorial[claveUsr] : [];

            let videoNombre = String(payload.videoNombre || path.basename(rutaVideo));
            const serieNombre = String(payload.serieNombre || path.basename(path.dirname(rutaVideo)) || 'Biblioteca');
            let tiempo = Number(payload.tiempo) || 0;
            let duracion = Number(payload.duracion) || 0;
            let visto = Boolean(payload.visto);
            let rutaRelativaGuardar = infoPortatil.rutaRelativa;
            const esManga = videoNombre.toLowerCase().endsWith('.cbz') || videoNombre.toLowerCase().endsWith('.pdf');

            if (!esManga && duracion > 0 && (duracion - tiempo) <= 180) {
                visto = true;
            }

            if (visto && !rutaVideo.startsWith('http') && fs.existsSync(path.dirname(rutaVideo))) {
                try {
                    const dirSerie = path.dirname(rutaVideo);
                    const exts = esManga ? ['.cbz', '.pdf'] : ['.mp4', '.mkv', '.avi', '.webm', '.ts'];
                    const archivosSerie = fs.readdirSync(dirSerie)
                        .filter((f) => exts.includes(path.extname(f).toLowerCase()))
                        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
                    const idxActual = archivosSerie.findIndex((f) => f.toLowerCase() === videoNombre.toLowerCase());
                    if (idxActual !== -1 && (idxActual + 1) < archivosSerie.length) {
                        const sigNombre = archivosSerie[idxActual + 1];
                        rutaVideo = path.join(dirSerie, sigNombre);
                        videoNombre = sigNombre;
                        rutaRelativaGuardar = obtenerInfoPortatil(rutaVideo).rutaRelativa;
                        tiempo = 0;
                        duracion = 0;
                        visto = false;
                    }
                } catch (e) {}
            }

            const nuevoItem = {
                rutaVideo,
                rutaRelativa: rutaRelativaGuardar,
                videoNombre,
                serieNombre,
                origen: 'local',
                tiempo,
                duracion,
                visto,
                fecha: Date.now()
            };

            const filtrados = listaUsuario.filter((item) => {
                if (item.rutaVideo === rutaVideo || item.rutaRelativa === rutaRelativaGuardar) return false;
                if (serieNombre && String(item.serieNombre).toLowerCase() === serieNombre.toLowerCase()) return false;
                return true;
            });

            todoHistorial[claveUsr] = [nuevoItem, ...filtrados].slice(0, 25);
            fs.writeFileSync(archivoGuardar, JSON.stringify(todoHistorial, null, 2));
        } catch (e) {}
    },
    obtenerHistorial: (usuario) => {
        const acumulados = [];
        try {
            const carpetas = JSON.parse(fs.readFileSync(archivoCarpetas, 'utf8'));
            carpetas.forEach((c) => {
                const rutaCont = path.join(c.ruta, '.datos', '.historial', 'continue_watching.json');
                if (fs.existsSync(rutaCont)) {
                    try {
                        const obj = JSON.parse(fs.readFileSync(rutaCont, 'utf8'));
                        const claveUsr = buscarClaveUsuario(obj, usuario) || usuario;
                        const arr = Array.isArray(obj[claveUsr]) ? obj[claveUsr] : [];
                        arr.forEach((item) => {
                            const rel = String(item.rutaRelativa || '');
                            const rutaCandidata = rel ? path.join(c.ruta, rel) : item.rutaVideo;
                            if (rutaCandidata && fs.existsSync(rutaCandidata)) {
                                acumulados.push({ ...item, rutaVideo: rutaCandidata });
                            }
                        });
                    } catch (e) {}
                }
            });

            if (fs.existsSync(archivoHistorial)) {
                const todo = JSON.parse(fs.readFileSync(archivoHistorial, 'utf8'));
                const claveUsr = buscarClaveUsuario(todo, usuario) || usuario;
                const arrLocal = Array.isArray(todo[claveUsr]) ? todo[claveUsr] : [];
                arrLocal.forEach((item) => {
                    if (!acumulados.some((a) => String(a.serieNombre).toLowerCase() === String(item.serieNombre).toLowerCase())) {
                        acumulados.push(item);
                    }
                });
            }
            acumulados.sort((a, b) => (Number(b.fecha) || 0) - (Number(a.fecha) || 0));
        } catch (e) {}
        return acumulados.slice(0, 25);
    },
    eliminarItemHistorial: ({ usuario, rutaVideo, borrarTodo } = {}) => {
        try {
            if (borrarTodo) {
                const carpetas = JSON.parse(fs.readFileSync(archivoCarpetas, 'utf8'));
                carpetas.forEach((c) => {
                    // 1. Limpiar continue_watching.json en cada carpeta/USB
                    const rutaCont = path.join(c.ruta, '.datos', '.historial', 'continue_watching.json');
                    if (fs.existsSync(rutaCont)) {
                        try {
                            const todo = JSON.parse(fs.readFileSync(rutaCont, 'utf8'));
                            const claveUsr = buscarClaveUsuario(todo, usuario) || usuario;
                            todo[claveUsr] = [];
                            fs.writeFileSync(rutaCont, JSON.stringify(todo, null, 2));
                        } catch (e) {}
                    }
                    // 2. Limpiar resume_state.json (minutos guardados y vistos) en cada carpeta/USB
                    const rutaRes = path.join(c.ruta, '.datos', '.historial', 'resume_state.json');
                    if (fs.existsSync(rutaRes)) {
                        try {
                            const prog = JSON.parse(fs.readFileSync(rutaRes, 'utf8'));
                            const claveUsrP = buscarClaveUsuario(prog, usuario) || usuario;
                            prog[claveUsrP] = {};
                            fs.writeFileSync(rutaRes, JSON.stringify(prog, null, 2));
                        } catch (e) {}
                    }
                });
                if (fs.existsSync(archivoHistorial)) {
                    const todo = JSON.parse(fs.readFileSync(archivoHistorial, 'utf8'));
                    const claveUsr = buscarClaveUsuario(todo, usuario) || usuario;
                    todo[claveUsr] = [];
                    fs.writeFileSync(archivoHistorial, JSON.stringify(todo, null, 2));
                }
                if (fs.existsSync(archivoProgreso)) {
                    const prog = JSON.parse(fs.readFileSync(archivoProgreso, 'utf8'));
                    const claveUsrP = buscarClaveUsuario(prog, usuario) || usuario;
                    prog[claveUsrP] = {};
                    fs.writeFileSync(archivoProgreso, JSON.stringify(prog, null, 2));
                }
                return { success: true };
            }

            const info = obtenerInfoPortatil(rutaVideo);
            const dirVideo = rutaVideo ? path.dirname(rutaVideo) : '';
            const nombreSerie = dirVideo ? path.basename(dirVideo) : '';

            // 1. Eliminar de continue_watching.json (portátil) y archivoHistorial
            const archivosRevisar = [info.rutaContinue, archivoHistorial].filter(Boolean);
            archivosRevisar.forEach((arch) => {
                if (fs.existsSync(arch)) {
                    const todo = JSON.parse(fs.readFileSync(arch, 'utf8'));
                    const claveUsr = buscarClaveUsuario(todo, usuario) || usuario;
                    if (Array.isArray(todo[claveUsr])) {
                        todo[claveUsr] = todo[claveUsr].filter((i) => {
                            if (i.rutaVideo === rutaVideo || i.rutaRelativa === info.rutaRelativa) return false;
                            if (nombreSerie && String(i.serieNombre || '').toLowerCase() === nombreSerie.toLowerCase()) return false;
                            return true;
                        });
                        fs.writeFileSync(arch, JSON.stringify(todo, null, 2));
                    }
                }
            });

            // 2. Eliminar minuto guardado y estado visto de resume_state.json (portátil) y archivoProgreso
            const relUnix = info.rutaRelativa;
            const relWin = relUnix.replace(/\//g, '\\');
            const dirRelUnix = path.posix.dirname(relUnix);
            const prefijoSerieUnix = (dirRelUnix && dirRelUnix !== '/' && dirRelUnix !== '.') ? (dirRelUnix + '/') : null;
            const prefijoSerieWin = prefijoSerieUnix ? prefijoSerieUnix.replace(/\//g, '\\') : null;

            const archivosProgresoRevisar = [info.rutaArchivo, archivoProgreso].filter(Boolean);
            archivosProgresoRevisar.forEach((archProg) => {
                if (fs.existsSync(archProg)) {
                    try {
                        const prog = JSON.parse(fs.readFileSync(archProg, 'utf8'));
                        const claveUsrP = buscarClaveUsuario(prog, usuario) || usuario;
                        const mapaUsr = prog[claveUsrP];
                        if (mapaUsr && typeof mapaUsr === 'object') {
                            delete mapaUsr[relUnix];
                            delete mapaUsr[relWin];
                            delete mapaUsr[rutaVideo];
                            if (prefijoSerieUnix) {
                                Object.keys(mapaUsr).forEach((k) => {
                                    if (k.startsWith(prefijoSerieUnix) || (prefijoSerieWin && k.startsWith(prefijoSerieWin))) {
                                        delete mapaUsr[k];
                                    }
                                });
                            }
                            fs.writeFileSync(archProg, JSON.stringify(prog, null, 2));
                        }
                    } catch (e) {}
                }
            });

            return { success: true };
        } catch (e) {
            return { success: false };
        }
    },
    listarTransferencias: () => {
        try {
            if (!fs.existsSync(transferPath)) fs.mkdirSync(transferPath, { recursive: true });
            const meta = leerMetaTransferencias();
            const archivos = fs.readdirSync(transferPath, { withFileTypes: true });
            const lista = [];
            archivos.forEach((el) => {
                if (el.isFile() && !el.name.startsWith('.')) {
                    const rutaCompleta = path.join(transferPath, el.name);
                    const st = fs.statSync(rutaCompleta);
                    lista.push({
                        nombre: el.name,
                        tamano: st.size,
                        fecha: st.mtimeMs,
                        propietario: String(meta[el.name] || '').trim()
                    });
                }
            });
            lista.sort((a, b) => b.fecha - a.fecha);
            return lista;
        } catch (e) {
            return [];
        }
    },
    eliminarTransferencia: (nombreArchivo, usuarioSolicitante = '') => {
        try {
            const limpio = sanitizarNombreArchivo(nombreArchivo);
            const propietarioReal = obtenerPropietarioTransferencia(limpio);
            const solicitanteLimpio = String(usuarioSolicitante || '').trim();

            if (propietarioReal && propietarioReal.toLowerCase() !== solicitanteLimpio.toLowerCase()) {
                return {
                    success: false,
                    message: 'Solo el usuario que subió este archivo puede borrarlo.'
                };
            }

            const ruta = path.join(transferPath, limpio);
            if (fs.existsSync(ruta)) {
                fs.unlinkSync(ruta);
                eliminarPropietarioTransferencia(limpio);
                notificarCambioCatalogo();
            }
            return { success: true };
        } catch (e) {
            return { success: false };
        }
    },
    seleccionarArchivosParaTransferirPC: async (usuarioSubida = '') => {
        const result = await dialog.showOpenDialog({
            properties: ['openFile', 'multiSelections'],
            title: 'Seleccionar archivo(s) para compartir en Transferencias'
        });
        if (result.canceled || result.filePaths.length === 0) return { success: false };
        if (!fs.existsSync(transferPath)) fs.mkdirSync(transferPath, { recursive: true });
        result.filePaths.forEach((origen) => {
            const nombre = sanitizarNombreArchivo(path.basename(origen));
            fs.copyFileSync(origen, path.join(transferPath, nombre));
            registrarPropietarioTransferencia(nombre, usuarioSubida);
        });
        notificarCambioCatalogo();
        return { success: true };
    },
    abrirCarpetaTransferenciasPC: () => {
        if (!fs.existsSync(transferPath)) fs.mkdirSync(transferPath, { recursive: true });
        shell.openPath(transferPath);
        return { success: true };
    }
};

const app = express();
app.use(cors({
    origin: '*',
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    exposedHeaders: ['Accept-Ranges', 'Content-Range', 'Content-Length', 'Content-Type']
}));

app.post('/api/transferencias/subir', (req, res) => {
    try {
        if (!fs.existsSync(transferPath)) fs.mkdirSync(transferPath, { recursive: true });
        const rawName = req.query.nombre || req.headers['x-file-name'] || ('archivo_' + Date.now());
        const usuarioSubida = req.query.usuario ? decodeURIComponent(String(req.query.usuario)) : '';
        const nombreSeguro = sanitizarNombreArchivo(decodeURIComponent(String(rawName)));
        const destino = path.join(transferPath, nombreSeguro);
        const writeStream = fs.createWriteStream(destino, { highWaterMark: 1024 * 1024 });

        req.pipe(writeStream);

        writeStream.on('finish', () => {
            registrarPropietarioTransferencia(nombreSeguro, usuarioSubida);
            notificarCambioCatalogo();
            res.json({ success: true, nombre: nombreSeguro });
        });
        writeStream.on('error', (err) => {
            res.status(500).json({ success: false, message: err.message });
        });
    } catch (e) {
        res.status(500).json({ success: false });
    }
});

app.use(express.json({ limit: '15mb' }));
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
app.get('/api/favoritos', (req, res) => res.json(nucleo.obtenerFavoritos(req.query.usuario)));
app.post('/api/favoritos', (req, res) => res.json(nucleo.alternarFavorito(req.body)));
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
app.get('/api/fotos', (req, res) => res.json(nucleo.obtenerBibliotecaFotos(req.query.usuario)));
app.post('/api/asignar-portada', async (req, res) => {
    try { res.json(await nucleo.asignarPortada(req.body)); } catch (e) { res.status(500).json({ success: false }); }
});
app.get('/api/progreso', (req, res) => res.json(nucleo.obtenerProgreso(req.query.usuario, req.query.rutaVideo)));
app.post('/api/progreso', (req, res) => res.json(nucleo.guardarProgreso(req.body)));

app.get('/api/historial', (req, res) => res.json(nucleo.obtenerHistorial(req.query.usuario)));
app.delete('/api/historial', (req, res) => res.json(nucleo.eliminarItemHistorial(req.body)));

app.get('/api/media-tracks', async (req, res) => {
    try {
        const info = await analizarPistasConFFmpeg(req.query.ruta || '');
        res.json(info);
    } catch (e) {
        res.json({ duration: 0, videoCodec: 'h264', audio: [], subtitles: [], canRemux: true });
    }
});

app.get('/api/subtitles', async (req, res) => {
    try {
        const ruta = req.query.ruta || '';
        const subIndex = parseInt(req.query.subIndex || '0', 10);
        const startTime = parseFloat(req.query.startTime || '0') || 0;
        const resSub = await obtenerSubtituloWebVTTProgresivo(ruta, isNaN(subIndex) ? 0 : subIndex, startTime);
        res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.send(resSub.vtt || 'WEBVTT\n\n');
    } catch (e) {
        res.status(404).send('WEBVTT\n\n');
    }
});

app.get('/api/manga/info', (req, res) => {
    const ruta = req.query.ruta || '';
    if (String(ruta).toLowerCase().endsWith('.pdf')) {
        return res.json({ totalPaginas: 0 });
    }
    const extraidas = obtenerPaginasExtraidasCBZ(ruta);
    res.json({ totalPaginas: extraidas.length });
});

app.get('/api/manga/pagina', (req, res) => {
    const extraidas = obtenerPaginasExtraidasCBZ(req.query.ruta || '');
    const idx = parseInt(req.query.index || 0, 10);
    if (!isNaN(idx) && idx >= 0 && idx < extraidas.length && fs.existsSync(extraidas[idx])) {
        res.setHeader('Content-Type', obtenerMimePorExtension(extraidas[idx]));
        res.setHeader('Cache-Control', 'max-age=86400');
        res.sendFile(extraidas[idx], { dotfiles: 'allow' });
    } else {
        res.status(404).send('Página no encontrada');
    }
});

app.get('/api/transferencias', (req, res) => res.json(nucleo.listarTransferencias()));
app.delete('/api/transferencias', (req, res) => {
    const nombre = req.body ? req.body.nombre : '';
    const usuario = req.body ? req.body.usuario : '';
    res.json(nucleo.eliminarTransferencia(nombre, usuario));
});
app.get('/api/transferencias/descargar', (req, res) => {
    const limpio = sanitizarNombreArchivo(req.query.nombre || '');
    const ruta = path.join(transferPath, limpio);
    if (limpio && fs.existsSync(ruta)) {
        res.download(ruta, limpio);
    } else {
        res.status(404).send('Archivo no encontrado');
    }
});

app.get('/api/media', (req, res) => {
    const rutaImagen = req.query.ruta;
    if (rutaImagen && fs.existsSync(rutaImagen)) {
        res.setHeader('Content-Type', obtenerMimePorExtension(rutaImagen));
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cache-Control', 'max-age=3600');
        res.sendFile(rutaImagen, { dotfiles: 'allow', acceptRanges: true });
    } else {
        res.status(404).send('Archivo no encontrado');
    }
});

app.get('/api/miniatura', async (req, res) => {
    try {
        const rutaMini = await nucleo.generarMiniatura(req.query.ruta);
        res.setHeader('Cache-Control', 'max-age=86400');
        res.sendFile(rutaMini, { dotfiles: 'allow' });
    } catch (e) {
        res.status(404).end();
    }
});

app.post('/api/miniatura/guardar', (req, res) => {
    res.json(nucleo.guardarMiniaturaBase64(req.body));
});

app.get('/api/stream', async (req, res) => {
    const rutaVideo = req.query.ruta;
    const esRemoto = esUrlRemota(rutaVideo);
    if (!rutaVideo || (!esRemoto && !fs.existsSync(rutaVideo))) {
        return res.status(404).end();
    }

    if (req.socket) {
        req.socket.setNoDelay(true);
        req.socket.setKeepAlive(true, 60000);
    }

    if (req.query.remux === '1') {
        const audioIdx = Math.max(0, parseInt(req.query.audioIndex || '0', 10) || 0);
        const startTime = Math.max(0, parseFloat(req.query.startTime || '0') || 0);

        res.writeHead(200, {
            'Content-Type': 'video/x-matroska',
            'Cache-Control': 'no-store',
            'Access-Control-Allow-Origin': '*',
            'Connection': 'keep-alive'
        });

        const ffArgs = [];
        if (esRemoto) {
            ffArgs.push('-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5');
        }
        if (startTime > 0) {
            ffArgs.push('-ss', String(startTime));
        }
        ffArgs.push(
            '-i', rutaVideo,
            '-map', '0:v:0',
            '-map', `0:a:${audioIdx}?`,
            '-c:v', 'copy',
            '-c:a', 'aac',
            '-ac', '2',
            '-b:a', '192k',
            '-sn',
            '-avoid_negative_ts', 'make_zero',
            '-flush_packets', '1',
            '-live', '1',
            '-f', 'matroska',
            'pipe:1'
        );

        const ffProc = spawn(rutaBinarioFFmpeg, ffArgs, { windowsHide: true });
        ffProc.stdout.pipe(res);
        ffProc.stderr.on('data', () => {});
        ffProc.on('error', () => {
            try { res.end(); } catch (e) {}
        });

        const limpiarProceso = () => {
            try { ffProc.kill('SIGKILL'); } catch (e) {}
        };
        req.on('close', limpiarProceso);
        res.on('close', limpiarProceso);
        return;
    }

    if (esRemoto) {
        return res.redirect(rutaVideo);
    }

    let fileSize = cacheStatVideos.get(rutaVideo);
    if (!fileSize) {
        fileSize = fs.statSync(rutaVideo).size;
        cacheStatVideos.set(rutaVideo, fileSize);
    }

    const rango = req.headers.range;
    const ext = path.extname(rutaVideo).toLowerCase();
    const mapaTipos = { '.mp4': 'video/mp4', '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.avi': 'video/x-msvideo', '.ts': 'video/mp2t' };
    const tipoVideo = mapaTipos[ext] || 'video/mp4';

    if (rango) {
        const partes = rango.replace(/bytes=/, '').split('-');
        const inicio = parseInt(partes[0], 10) || 0;
        const finSolicitado = partes[1] ? parseInt(partes[1], 10) : (fileSize - 1);
        const fin = Math.min(finSolicitado, fileSize - 1);

        if (inicio >= fileSize || inicio > fin) {
            res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
            return res.end();
        }

        res.writeHead(206, {
            'Content-Range': `bytes ${inicio}-${fin}/${fileSize}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': (fin - inicio) + 1,
            'Content-Type': tipoVideo,
            'Cache-Control': 'no-transform',
            'Connection': 'keep-alive'
        });

        const stream = fs.createReadStream(rutaVideo, {
            start: inicio,
            end: fin,
            highWaterMark: 2 * 1024 * 1024
        });
        req.on('close', () => stream.destroy());
        stream.pipe(res);
    } else {
        res.writeHead(200, {
            'Content-Length': fileSize,
            'Content-Type': tipoVideo,
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'no-transform',
            'Connection': 'keep-alive'
        });
        const stream = fs.createReadStream(rutaVideo, {
            highWaterMark: 2 * 1024 * 1024
        });
        req.on('close', () => stream.destroy());
        stream.pipe(res);
    }
});

function iniciarLoopbackInterno() {
    if (instanciaLoopback) return;
    try {
        const srv = app.listen(0, '127.0.0.1', () => {
            instanciaLoopback = srv;
            const addr = srv.address();
            puertoLoopback = (addr && typeof addr === 'object') ? addr.port : 0;
        });
        srv.on('error', () => {});
    } catch (e) {}
}
iniciarLoopbackInterno();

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
            console.log(`Servidor Intinet ENCENDIDO en puerto ${puerto}`);
            resolve({ success: true, running: true, port: puerto, localIP: obtenerIPLocal(), localName: nombreRed });
        });

        srv.on('connection', (socket) => {
            socket.setNoDelay(true);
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
            console.log('Servidor Intinet APAGADO');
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
        if (endpoint === '/api/favoritos' && method === 'GET') {
            return nucleo.obtenerFavoritos(query ? query.usuario : '');
        }
        if (endpoint === '/api/favoritos' && method === 'POST') {
            return nucleo.alternarFavorito(body);
        }
        if (endpoint === '/api/carpetas' && method === 'GET') return nucleo.obtenerCarpetas(query ? query.usuario : '');
        if (endpoint === '/api/carpetas' && method === 'DELETE') return nucleo.eliminarCarpeta(body ? body.ruta : '');
        if (endpoint === '/api/seleccionar-carpeta') return await nucleo.seleccionarCarpeta();
        if (endpoint === '/api/visibilidad' && method === 'GET') return nucleo.obtenerVisibilidad();
        if (endpoint === '/api/visibilidad' && method === 'POST') return nucleo.modificarVisibilidad(body);
        if (endpoint === '/api/biblioteca') return nucleo.obtenerBiblioteca(query ? query.usuario : '');
        if (endpoint === '/api/fotos') return nucleo.obtenerBibliotecaFotos(query ? query.usuario : '');
        if (endpoint === '/api/media-tracks') {
            return await analizarPistasConFFmpeg(query ? query.ruta : '');
        }
        if (endpoint === '/api/subtitles') {
            const ruta = query ? query.ruta : '';
            const subIndex = parseInt(query && query.subIndex !== undefined ? query.subIndex : '0', 10);
            const startTime = parseFloat(query && query.startTime !== undefined ? query.startTime : '0') || 0;
            return await obtenerSubtituloWebVTTProgresivo(ruta, isNaN(subIndex) ? 0 : subIndex, startTime);
        }
        if (endpoint === '/api/manga/info') {
            const ruta = query ? query.ruta : '';
            if (String(ruta).toLowerCase().endsWith('.pdf')) {
                return { totalPaginas: 0 };
            }
            const extraidas = obtenerPaginasExtraidasCBZ(ruta);
            return {
                totalPaginas: extraidas.length,
                archivosLocales: extraidas
            };
        }
        if (endpoint === '/api/asignar-portada') return await nucleo.asignarPortada(body);
        if (endpoint === '/api/progreso' && method === 'GET') {
            return nucleo.obtenerProgreso(query ? query.usuario : '', query ? query.rutaVideo : '');
        }
        if (endpoint === '/api/progreso' && method === 'POST') return nucleo.guardarProgreso(body);
        if (endpoint === '/api/historial' && method === 'GET') {
            return nucleo.obtenerHistorial(query ? query.usuario : '');
        }
        if (endpoint === '/api/historial' && method === 'DELETE') {
            return nucleo.eliminarItemHistorial(body);
        }
        if (endpoint === '/api/miniatura') {
            const rutaMini = await nucleo.generarMiniatura(query ? query.ruta : '');
            return { success: true, ruta: rutaMini };
        }
        if (endpoint === '/api/miniatura/guardar' && method === 'POST') {
            return nucleo.guardarMiniaturaBase64(body);
        }
        if (endpoint === '/api/transferencias' && method === 'GET') return nucleo.listarTransferencias();
        if (endpoint === '/api/transferencias' && method === 'DELETE') {
            return nucleo.eliminarTransferencia(body ? body.nombre : '', body ? body.usuario : '');
        }
        if (endpoint === '/api/transferencias/seleccionar-pc') {
            return await nucleo.seleccionarArchivosParaTransferirPC(query ? query.usuario : '');
        }
        if (endpoint === '/api/transferencias/abrir-carpeta') return nucleo.abrirCarpetaTransferenciasPC();
        if (endpoint === '/api/transferencias/guardar-local-pc') {
            const origen = path.join(transferPath, sanitizarNombreArchivo(body ? body.nombre : ''));
            if (!fs.existsSync(origen)) return { success: false };
            const saveRes = await dialog.showSaveDialog({ defaultPath: path.basename(origen) });
            if (!saveRes.canceled && saveRes.filePath) {
                fs.copyFileSync(origen, saveRes.filePath);
                return { success: true };
            }
            return { success: false };
        }
        return {};
    } catch (e) {
        return { error: e.message || 'Error interno' };
    }
});

module.exports = { rutaUI, detenerServidorRed };