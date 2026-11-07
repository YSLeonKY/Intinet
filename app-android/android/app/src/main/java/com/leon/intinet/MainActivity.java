package com.leon.intinet;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.util.LruCache;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import com.getcapacitor.BridgeActivity;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Enumeration;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipInputStream;

public class MainActivity extends BridgeActivity {
    private static final int PICK_FOLDER_REQUEST = 9002;
    private static final int PICK_COVER_REQUEST = 9003;
    private static final int PICK_TRANSFER_FILES_REQUEST = 9004;

    private static final Map<String, List<VideoLocal>> bibliotecaCarpetas = new LinkedHashMap<>();
    private static final Map<String, List<VideoLocal>> bibliotecaFotos = new LinkedHashMap<>();
    private static final Map<String, VideoLocal> mapaVideosPorId = new ConcurrentHashMap<>();
    private static final Map<String, VideoLocal> mapaFotosPorId = new ConcurrentHashMap<>();
    private static final Map<String, Uri> mapaPortadasPorColeccion = new ConcurrentHashMap<>();
    private static final Map<String, Uri> mapaRaizPorColeccion = new ConcurrentHashMap<>();
    private static final Map<String, Uri> mapaMiniaturasDisco = new ConcurrentHashMap<>();

    private static final Map<String, List<String>> cacheNombresPaginasCBZ = new ConcurrentHashMap<>();
    private static final Map<String, List<File>> cachePaginasExtraidasCBZ = new ConcurrentHashMap<>();
    private static final Map<String, Integer> cacheConteoPaginasPDF = new ConcurrentHashMap<>();
    private static final Map<String, File> cacheArchivosTempPDF = new ConcurrentHashMap<>();

    private static final Map<String, JSONObject> cacheProgresoPorRaiz = new ConcurrentHashMap<>();
    private static final Map<String, JSONObject> cacheHistorialPorRaiz = new ConcurrentHashMap<>();
    private static final Map<String, JSONObject> cacheFavoritosPorRaiz = new ConcurrentHashMap<>();
    private static final Map<String, Object> locksEscrituraUSB = new ConcurrentHashMap<>();

    private static final ExecutorService httpThreadPool = Executors.newCachedThreadPool();

    private static final LruCache<String, byte[]> cacheMiniaturasRAM = new LruCache<String, byte[]>(32 * 1024 * 1024) {
        @Override
        protected int sizeOf(String key, byte[] value) {
            return value.length;
        }
    };

    private static ServerSocket httpServerSocket;
    private static DatagramSocket udpServerSocket;
    private static ServerSocket internalStreamSocket;
    private static int puertoInternoStream = 0;

    private static boolean servidorMovilActivo = false;
    private static int puertoMovil = 0;
    private static String nombreServidorMovil = "";
    private static volatile long catalogVersion = System.currentTimeMillis();

    private String coleccionPendientePortada = null;
    private String usuarioPendienteTransferencia = "";
    private String urlServidorPendienteTransferencia = "";

    private static class VideoLocal {
        String id;
        String nombre;
        String coleccion;
        String rutaRelativa;
        String treeUriStr;
        Uri treeUri;
        Uri uri;
        long tamano;
        String mime;
        boolean esFoto;
        boolean esManga;
    }

    private static void actualizarVersionCatalogo() {
        catalogVersion = System.currentTimeMillis();
    }

    private static int compararNombresNatural(String a, String b) {
        if (a == null || b == null) return 0;
        int ia = 0, ib = 0;
        int nza, nzb;
        char ca, cb;
        while (true) {
            nza = nzb = 0;
            ca = ia < a.length() ? a.charAt(ia) : 0;
            cb = ib < b.length() ? b.charAt(ib) : 0;
            while (Character.isSpaceChar(ca) || ca == '0') {
                if (ca == '0') nza++; else nza = 0;
                ca = ++ia < a.length() ? a.charAt(ia) : 0;
            }
            while (Character.isSpaceChar(cb) || cb == '0') {
                if (cb == '0') nzb++; else nzb = 0;
                cb = ++ib < b.length() ? b.charAt(ib) : 0;
            }
            if (Character.isDigit(ca) && Character.isDigit(cb)) {
                int bias = 0;
                for (;; ia++, ib++) {
                    char da = ia < a.length() ? a.charAt(ia) : 0;
                    char db = ib < b.length() ? b.charAt(ib) : 0;
                    if (!Character.isDigit(da) && !Character.isDigit(db)) break;
                    if (!Character.isDigit(da)) return -1;
                    if (!Character.isDigit(db)) return 1;
                    if (da < db) { if (bias == 0) bias = -1; }
                    else if (da > db) { if (bias == 0) bias = 1; }
                    else if (da == 0 && db == 0) break;
                }
                if (bias != 0) return bias;
            }
            if (ca == 0 && cb == 0) return nza - nzb;
            ca = Character.toLowerCase(ca);
            cb = Character.toLowerCase(cb);
            if (ca < cb) return -1;
            if (ca > cb) return 1;
            ia++;
            ib++;
        }
    }

    private VideoLocal buscarItemMultimediaPorId(String id) {
        if (id == null || id.isEmpty()) return null;
        VideoLocal v = mapaVideosPorId.get(id);
        if (v != null) return v;
        v = mapaFotosPorId.get(id);
        if (v != null) return v;

        for (VideoLocal cand : mapaFotosPorId.values()) {
            if (cand.nombre.equalsIgnoreCase(id) || cand.rutaRelativa.equalsIgnoreCase(id)) return cand;
        }
        for (VideoLocal cand : mapaVideosPorId.values()) {
            if (cand.nombre.equalsIgnoreCase(id) || cand.rutaRelativa.equalsIgnoreCase(id)) return cand;
        }
        return null;
    }

    private List<VideoLocal> obtenerColeccionDeItem(VideoLocal item) {
        if (item == null) return null;
        if (bibliotecaCarpetas.containsKey(item.coleccion)) {
            return bibliotecaCarpetas.get(item.coleccion);
        }
        if (bibliotecaFotos.containsKey(item.coleccion)) {
            return bibliotecaFotos.get(item.coleccion);
        }
        return null;
    }

    private Object obtenerLockRaiz(String treeUriStr) {
        if (treeUriStr == null) return this;
        synchronized (locksEscrituraUSB) {
            if (!locksEscrituraUSB.containsKey(treeUriStr)) {
                locksEscrituraUSB.put(treeUriStr, new Object());
            }
            return locksEscrituraUSB.get(treeUriStr);
        }
    }

    private File obtenerDirectorioTransferencias() {
        File dir = new File(getFilesDir(), "Transferencias");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private String sanitizarNombreArchivo(String nombre) {
        if (nombre == null || nombre.trim().isEmpty()) return "archivo_" + System.currentTimeMillis();
        String base = new File(nombre).getName();
        return base.replaceAll("[<>:\"/\\\\|?*\\x00-\\x1F]", "_");
    }

    // Registro de propietarios de archivos en Transferencias (solo quien lo subió puede borrarlo)
    private synchronized void registrarPropietarioTransferencia(String nombreArchivo, String usuario) {
        if (nombreArchivo == null || nombreArchivo.isEmpty()) return;
        SharedPreferences prefs = getSharedPreferences("IntinetMovilData", MODE_PRIVATE);
        try {
            JSONObject meta = new JSONObject(prefs.getString("transfer_owners_json", "{}"));
            meta.put(nombreArchivo, (usuario != null && !usuario.trim().isEmpty()) ? usuario.trim() : "Anónimo");
            prefs.edit().putString("transfer_owners_json", meta.toString()).apply();
        } catch (Exception ignored) {}
    }

    private synchronized String obtenerPropietarioTransferencia(String nombreArchivo) {
        if (nombreArchivo == null || nombreArchivo.isEmpty()) return "";
        SharedPreferences prefs = getSharedPreferences("IntinetMovilData", MODE_PRIVATE);
        try {
            JSONObject meta = new JSONObject(prefs.getString("transfer_owners_json", "{}"));
            return meta.optString(nombreArchivo, "");
        } catch (Exception ignored) {}
        return "";
    }

    private synchronized void eliminarPropietarioTransferencia(String nombreArchivo) {
        if (nombreArchivo == null || nombreArchivo.isEmpty()) return;
        SharedPreferences prefs = getSharedPreferences("IntinetMovilData", MODE_PRIVATE);
        try {
            JSONObject meta = new JSONObject(prefs.getString("transfer_owners_json", "{}"));
            meta.remove(nombreArchivo);
            prefs.edit().putString("transfer_owners_json", meta.toString()).apply();
        } catch (Exception ignored) {}
    }

    private String obtenerNombreArchivoDesdeUri(Uri uri) {
        if (uri == null) return "archivo_" + System.currentTimeMillis();
        try (Cursor cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String name = cursor.getString(idx);
                    if (name != null && !name.trim().isEmpty()) return sanitizarNombreArchivo(name);
                }
            }
        } catch (Exception ignored) {}
        String pathSeg = uri.getLastPathSegment();
        if (pathSeg != null && pathSeg.contains("/")) {
            pathSeg = pathSeg.substring(pathSeg.lastIndexOf('/') + 1);
        }
        return sanitizarNombreArchivo(pathSeg);
    }

    private long obtenerTamanoArchivoDesdeUri(Uri uri) {
        if (uri == null) return 0;
        try (Cursor cursor = getContentResolver().query(uri, new String[]{OpenableColumns.SIZE}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.SIZE);
                if (idx >= 0 && !cursor.isNull(idx)) {
                    return cursor.getLong(idx);
                }
            }
        } catch (Exception ignored) {}
        try (ParcelFileDescriptor pfd = getContentResolver().openFileDescriptor(uri, "r")) {
            if (pfd != null && pfd.getStatSize() > 0) return pfd.getStatSize();
        } catch (Exception ignored) {}
        return 0;
    }

    private void notificarProgresoTransferenciaUI(final String nombreArchivo, final int porcentaje, final boolean finalizado, final boolean error) {
        runOnUiThread(() -> {
            if (bridge != null && bridge.getWebView() != null) {
                String safeName = nombreArchivo != null ? nombreArchivo.replace("\\", "\\\\").replace("'", "\\'") : "";
                String js = String.format(
                    "if(window.onProgresoSubidaNativaAndroid) window.onProgresoSubidaNativaAndroid('%s', %d, %b, %b);",
                    safeName, porcentaje, finalizado, error
                );
                bridge.getWebView().evaluateJavascript(js, null);
            }
        });
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_FULL_USER);

        SharedPreferences prefs = getSharedPreferences("IntinetMovilData", MODE_PRIVATE);
        nombreServidorMovil = prefs.getString("cfg_localName", "");
        puertoMovil = prefs.getInt("cfg_port", 0);

        iniciarStreamerInternoLocal();
        if (bibliotecaCarpetas.isEmpty() && bibliotecaFotos.isEmpty()) {
            httpThreadPool.execute(this::recargarCarpetasGuardadas);
        }

        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().addJavascriptInterface(new RadarNativo(), "IntinetNative");

            this.bridge.getWebView().setWebChromeClient(new WebChromeClient() {
                @Override
                public Bitmap getDefaultVideoPoster() {
                    Bitmap bmp = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
                    bmp.eraseColor(Color.TRANSPARENT);
                    return bmp;
                }
            });
        }

        activarPantallaCompletaPura();
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int keyCode = event.getKeyCode();

        if (keyCode == KeyEvent.KEYCODE_DPAD_UP
                || keyCode == KeyEvent.KEYCODE_DPAD_DOWN
                || keyCode == KeyEvent.KEYCODE_DPAD_LEFT
                || keyCode == KeyEvent.KEYCODE_DPAD_RIGHT) {

            if (event.getAction() == KeyEvent.ACTION_DOWN) {
                final String dir;
                if (keyCode == KeyEvent.KEYCODE_DPAD_UP) dir = "ArrowUp";
                else if (keyCode == KeyEvent.KEYCODE_DPAD_DOWN) dir = "ArrowDown";
                else if (keyCode == KeyEvent.KEYCODE_DPAD_LEFT) dir = "ArrowLeft";
                else dir = "ArrowRight";

                if (this.bridge != null && this.bridge.getWebView() != null) {
                    this.bridge.getWebView().evaluateJavascript(
                        "if(window.manejarFlechaControlTV) window.manejarFlechaControlTV('" + dir + "');",
                        null
                    );
                    return true;
                }
            }
            return true;
        }

        if (keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
                || keyCode == KeyEvent.KEYCODE_MEDIA_PLAY
                || keyCode == KeyEvent.KEYCODE_MEDIA_PAUSE
                || keyCode == KeyEvent.KEYCODE_MEDIA_NEXT
                || keyCode == KeyEvent.KEYCODE_MEDIA_PREVIOUS
                || keyCode == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD
                || keyCode == KeyEvent.KEYCODE_MEDIA_REWIND) {

            if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                final String accion;
                if (keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) accion = "TOGGLE";
                else if (keyCode == KeyEvent.KEYCODE_MEDIA_PLAY) accion = "PLAY";
                else if (keyCode == KeyEvent.KEYCODE_MEDIA_PAUSE) accion = "PAUSE";
                else if (keyCode == KeyEvent.KEYCODE_MEDIA_NEXT) accion = "NEXT";
                else if (keyCode == KeyEvent.KEYCODE_MEDIA_PREVIOUS) accion = "PREV";
                else if (keyCode == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD) accion = "FF";
                else accion = "RW";

                if (this.bridge != null && this.bridge.getWebView() != null) {
                    this.bridge.getWebView().evaluateJavascript(
                        "if(window.manejarTeclaMultimediaNativa) window.manejarTeclaMultimediaNativa('" + accion + "');",
                        null
                    );
                    return true;
                }
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().evaluateJavascript(
                "(function(){ return window.manejarBotonAtrasNativo ? window.manejarBotonAtrasNativo() : false; })()",
                result -> {
                    if (!"true".equals(result)) {
                        runOnUiThread(() -> moveTaskToBack(true));
                    }
                }
            );
        } else {
            super.onBackPressed();
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) activarPantallaCompletaPura();
    }

    @Override
    public void onDestroy() {
        if (!servidorMovilActivo) {
            try { if (internalStreamSocket != null) { internalStreamSocket.close(); internalStreamSocket = null; } } catch (Exception ignored) {}
        }
        super.onDestroy();
    }

    private void activarPantallaCompletaPura() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_FULLSCREEN
            );
        }
    }

    private void iniciarStreamerInternoLocal() {
        if (internalStreamSocket != null && !internalStreamSocket.isClosed()) return;
        new Thread(() -> {
            try {
                internalStreamSocket = new ServerSocket(0, 128, InetAddress.getByName("127.0.0.1"));
                puertoInternoStream = internalStreamSocket.getLocalPort();
                while (internalStreamSocket != null && !internalStreamSocket.isClosed()) {
                    Socket s = internalStreamSocket.accept();
                    httpThreadPool.execute(() -> manejarClienteHTTP(s));
                }
            } catch (Exception ignored) {}
        }).start();
    }

    private String obtenerIPTelefono() {
        try {
            Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
            while (interfaces.hasMoreElements()) {
                NetworkInterface iface = interfaces.nextElement();
                if (iface.isLoopback() || !iface.isUp()) continue;
                Enumeration<InetAddress> addresses = iface.getInetAddresses();
                while (addresses.hasMoreElements()) {
                    InetAddress addr = addresses.nextElement();
                    if (addr instanceof Inet4Address) {
                        String ip = addr.getHostAddress();
                        if (ip.startsWith("192.168.") || ip.startsWith("10.")) return ip;
                    }
                }
            }
        } catch (Exception ignored) {}
        return "127.0.0.1";
    }

    private String sha256(String base) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(base.getBytes(StandardCharsets.UTF_8));
            StringBuilder hexString = new StringBuilder();
            for (byte b : hash) {
                String hex = Integer.toHexString(0xff & b);
                if (hex.length() == 1) hexString.append('0');
                hexString.append(hex);
            }
            return hexString.toString();
        } catch (Exception ex) { return ""; }
    }

    // =========================================================================
    //    LECTURA Y ESCRITURA DIRECTA EN EL USB (.datos/.historial/*.json)
    // =========================================================================
    private JSONObject leerJSONDesdeHistorialUSB(Uri treeUri, String nombreArchivo) {
        try {
            String rootDocId = DocumentsContract.getTreeDocumentId(treeUri);
            String datosId = buscarHijoPorNombre(treeUri, rootDocId, ".datos");
            if (datosId == null) return new JSONObject();
            String histId = buscarHijoPorNombre(treeUri, datosId, ".historial");
            if (histId == null) return new JSONObject();
            String fileId = buscarHijoPorNombre(treeUri, histId, nombreArchivo);
            if (fileId == null) return new JSONObject();

            Uri fileUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, fileId);
            try (InputStream is = getContentResolver().openInputStream(fileUri)) {
                if (is == null) return new JSONObject();
                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                byte[] buf = new byte[16384];
                int r;
                while ((r = is.read(buf)) != -1) baos.write(buf, 0, r);
                String txt = new String(baos.toByteArray(), StandardCharsets.UTF_8).trim();
                if (!txt.isEmpty()) return new JSONObject(txt);
            }
        } catch (Exception ignored) {}
        return new JSONObject();
    }

    private void escribirJSONEnHistorialUSBAsync(final Uri treeUri, final String nombreArchivo, final String contenidoJSON) {
        if (treeUri == null) return;
        final String keyLock = treeUri.toString();
        httpThreadPool.execute(() -> {
            synchronized (obtenerLockRaiz(keyLock)) {
                try {
                    String rootDocId = DocumentsContract.getTreeDocumentId(treeUri);
                    Uri rootDocUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, rootDocId);

                    String datosId = buscarOCrearSubcarpeta(treeUri, rootDocId, rootDocUri, ".datos");
                    if (datosId == null) return;
                    Uri datosUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, datosId);

                    String histId = buscarOCrearSubcarpeta(treeUri, datosId, datosUri, ".historial");
                    if (histId == null) return;
                    Uri histUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, histId);

                    String fileId = buscarHijoPorNombre(treeUri, histId, nombreArchivo);
                    Uri targetUri = null;

                    if (fileId != null) {
                        Uri existenteUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, fileId);
                        try {
                            DocumentsContract.deleteDocument(getContentResolver(), existenteUri);
                        } catch (Exception ignored) {
                            targetUri = existenteUri;
                        }
                    }

                    if (targetUri == null) {
                        targetUri = DocumentsContract.createDocument(getContentResolver(), histUri, "application/json", nombreArchivo);
                    }

                    if (targetUri != null) {
                        try (OutputStream out = getContentResolver().openOutputStream(targetUri, "wt")) {
                            if (out != null) {
                                out.write(contenidoJSON.getBytes(StandardCharsets.UTF_8));
                                out.flush();
                            }
                        }
                    }
                } catch (Exception ignored) {}
            }
        });
    }

    private JSONObject buscarEstadoVideoEnJSONUsuario(JSONObject progUsuario, VideoLocal v) {
        if (progUsuario == null || v == null) return null;
        String relUnix = v.rutaRelativa;
        String relWin = v.rutaRelativa.replace("/", "\\");
        String sinSlash = v.rutaRelativa.startsWith("/") ? v.rutaRelativa.substring(1) : v.rutaRelativa;

        String[] posiblesClaves = new String[]{relUnix, relWin, sinSlash, v.id, v.nombre};
        for (String k : posiblesClaves) {
            if (progUsuario.has(k)) {
                Object val = progUsuario.opt(k);
                try {
                    if (val instanceof JSONObject) return (JSONObject) val;
                    if (val instanceof Number) {
                        JSONObject o = new JSONObject();
                        o.put("tiempo", ((Number) val).doubleValue());
                        o.put("visto", false);
                        return o;
                    }
                } catch (Exception ignored) {}
            }
        }
        return null;
    }

    private void guardarEstadoVideoEnJSONUsuario(JSONObject progUsuario, VideoLocal v, Double tiempo, Boolean visto) throws Exception {
        if (progUsuario == null || v == null) return;
        JSONObject actual = buscarEstadoVideoEnJSONUsuario(progUsuario, v);
        if (actual == null) {
            actual = new JSONObject();
            actual.put("tiempo", 0);
            actual.put("visto", false);
        }
        if (tiempo != null) actual.put("tiempo", tiempo);
        if (visto != null) actual.put("visto", visto);

        String relWin = v.rutaRelativa.replace("/", "\\");
        if (!relWin.equals(v.rutaRelativa)) progUsuario.remove(relWin);

        progUsuario.put(v.rutaRelativa, actual);
    }

    // =========================================================================
    //    MOTOR RÁPIDO BAJO DEMANDA PARA .CBZ Y .PDF (CON ARGB_8888 OBLIGATORIO)
    // =========================================================================
    private boolean esEntradaImagenCBZ(String rawName) {
        if (rawName == null) return false;
        String norm = rawName.replace('\\', '/');
        if (norm.endsWith("/") || norm.contains("__MACOSX")) return false;
        String baseName = norm.contains("/") ? norm.substring(norm.lastIndexOf('/') + 1) : norm;
        if (baseName.startsWith(".") || baseName.equalsIgnoreCase("Thumbs.db")) return false;
        String low = baseName.toLowerCase();
        return low.endsWith(".jpg") || low.endsWith(".jpeg") || low.endsWith(".png") || low.endsWith(".webp") || low.endsWith(".avif") || low.endsWith(".gif") || low.endsWith(".bmp");
    }

    private String obtenerMimeDeEntradaCBZ(String rawName) {
        if (rawName == null) return "image/jpeg";
        String low = rawName.toLowerCase();
        if (low.endsWith(".png")) return "image/png";
        if (low.endsWith(".webp")) return "image/webp";
        if (low.endsWith(".avif")) return "image/avif";
        if (low.endsWith(".gif")) return "image/gif";
        if (low.endsWith(".bmp")) return "image/bmp";
        return "image/jpeg";
    }

    private InputStream abrirStreamDocumento(Uri docUri) throws Exception {
        try {
            ParcelFileDescriptor pfd = getContentResolver().openFileDescriptor(docUri, "r");
            if (pfd != null) {
                return new ParcelFileDescriptor.AutoCloseInputStream(pfd);
            }
        } catch (Exception ignored) {}
        return getContentResolver().openInputStream(docUri);
    }

    private void listarArchivosImagenesRecursivo(File dir, List<File> acumulador) {
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (f.isDirectory()) {
                if (!f.getName().startsWith(".") && !f.getName().equals("__MACOSX")) {
                    listarArchivosImagenesRecursivo(f, acumulador);
                }
            } else if (f.isFile() && f.length() > 0 && esEntradaImagenCBZ(f.getName())) {
                acumulador.add(f);
            }
        }
    }

    private File obtenerDescriptorPDFRapido(VideoLocal item) {
        if (item == null || item.uri == null) return null;
        File enCache = cacheArchivosTempPDF.get(item.id);
        if (enCache != null && enCache.exists() && enCache.length() > 0) return enCache;

        File baseCacheDir = new File(getCacheDir(), "pdf_cache");
        if (!baseCacheDir.exists()) baseCacheDir.mkdirs();
        File tempPdf = new File(baseCacheDir, item.id + ".pdf");
        if (!tempPdf.exists() || tempPdf.length() == 0) {
            try (InputStream in = abrirStreamDocumento(item.uri);
                 FileOutputStream fos = new FileOutputStream(tempPdf)) {
                byte[] buf = new byte[65536];
                int r;
                while ((r = in.read(buf)) != -1) fos.write(buf, 0, r);
                fos.flush();
            } catch (Exception ignored) {}
        }
        if (tempPdf.exists() && tempPdf.length() > 0) {
            cacheArchivosTempPDF.put(item.id, tempPdf);
            return tempPdf;
        }
        return null;
    }

    private ParcelFileDescriptor abrirDescriptorParaPdfRenderer(VideoLocal item) {
        if (item == null || item.uri == null) return null;
        try {
            ParcelFileDescriptor pfd = getContentResolver().openFileDescriptor(item.uri, "r");
            if (pfd != null && pfd.getStatSize() > 0) {
                return pfd;
            }
            if (pfd != null) {
                try { pfd.close(); } catch (Exception ignored) {}
            }
        } catch (Exception ignored) {}

        try {
            File f = obtenerDescriptorPDFRapido(item);
            if (f != null && f.exists()) {
                return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
            }
        } catch (Exception ignored) {}
        return null;
    }

    private int obtenerCantidadPaginasMangaRapido(VideoLocal item) {
        if (item == null || item.uri == null) return 0;
        if (item.nombre != null && item.nombre.toLowerCase().endsWith(".pdf")) {
            Integer cached = cacheConteoPaginasPDF.get(item.id);
            if (cached != null && cached > 0) return cached;

            synchronized (obtenerLockRaiz(item.id)) {
                ParcelFileDescriptor pfd = null;
                try {
                    pfd = abrirDescriptorParaPdfRenderer(item);
                    if (pfd != null) {
                        try (PdfRenderer renderer = new PdfRenderer(pfd)) {
                            int count = renderer.getPageCount();
                            if (count > 0) {
                                cacheConteoPaginasPDF.put(item.id, count);
                            }
                            return count;
                        }
                    }
                } catch (Exception ignored) {
                } finally {
                    if (pfd != null) { try { pfd.close(); } catch (Exception ignored) {} }
                }
            }
            return 0;
        }
        return obtenerPaginasCBZExtraidas(item).size();
    }

    private byte[] extraerPaginaPDFIndividual(VideoLocal item, int pageIndex) {
        String keyRam = "pdf_" + item.id + "_" + pageIndex;
        byte[] enRam = cacheMiniaturasRAM.get(keyRam);
        if (enRam != null && enRam.length > 0) return enRam;

        File baseCacheDir = new File(getCacheDir(), "pdf_pages_" + item.id);
        if (!baseCacheDir.exists()) baseCacheDir.mkdirs();
        File pageFile = new File(baseCacheDir, String.format("page_%04d.jpg", pageIndex));

        if (pageFile.exists() && pageFile.length() > 0) {
            try (FileInputStream fis = new FileInputStream(pageFile)) {
                byte[] bytes = new byte[(int) pageFile.length()];
                int readTotal = 0;
                while (readTotal < bytes.length) {
                    int r = fis.read(bytes, readTotal, bytes.length - readTotal);
                    if (r == -1) break;
                    readTotal += r;
                }
                if (bytes.length > 0) {
                    cacheMiniaturasRAM.put(keyRam, bytes);
                    return bytes;
                }
            } catch (Exception ignored) {}
        }

        synchronized (obtenerLockRaiz(item.id)) {
            ParcelFileDescriptor pfd = null;
            try {
                pfd = abrirDescriptorParaPdfRenderer(item);
                if (pfd != null) {
                    try (PdfRenderer renderer = new PdfRenderer(pfd)) {
                        if (pageIndex < 0 || pageIndex >= renderer.getPageCount()) return null;
                        try (PdfRenderer.Page page = renderer.openPage(pageIndex)) {
                            int w = Math.min(1240, Math.max(860, page.getWidth() * 2));
                            int h = Math.max(1, (int) ((long) w * page.getHeight() / Math.max(1, page.getWidth())));
                            Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                            bmp.eraseColor(Color.WHITE);
                            page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);

                            ByteArrayOutputStream baos = new ByteArrayOutputStream();
                            bmp.compress(Bitmap.CompressFormat.JPEG, 84, baos);
                            bmp.recycle();
                            byte[] bytes = baos.toByteArray();

                            if (bytes.length > 0) {
                                try (FileOutputStream fos = new FileOutputStream(pageFile)) {
                                    fos.write(bytes);
                                    fos.flush();
                                } catch (Exception ignored) {}

                                cacheMiniaturasRAM.put(keyRam, bytes);
                                return bytes;
                            }
                        }
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (pfd != null) { try { pfd.close(); } catch (Exception ignored) {} }
            }
        }
        return null;
    }

    private synchronized List<File> obtenerPaginasCBZExtraidas(VideoLocal item) {
        if (item == null || item.uri == null) return Collections.emptyList();
        List<File> enCache = cachePaginasExtraidasCBZ.get(item.id);
        if (enCache != null && !enCache.isEmpty() && enCache.get(0).exists()) {
            return enCache;
        }

        File baseCacheDir = new File(getCacheDir(), "cbz_extracted");
        File capDir = new File(baseCacheDir, item.id);
        if (!capDir.exists()) capDir.mkdirs();

        List<File> existentes = new ArrayList<>();
        listarArchivosImagenesRecursivo(capDir, existentes);
        if (!existentes.isEmpty()) {
            Collections.sort(existentes, (a, b) -> compararNombresNatural(a.getAbsolutePath(), b.getAbsolutePath()));
            cachePaginasExtraidasCBZ.put(item.id, existentes);
            return existentes;
        }

        int contador = 0;
        try (InputStream is = abrirStreamDocumento(item.uri);
             ZipInputStream zis = new ZipInputStream(new BufferedInputStream(is, 65536))) {
            ZipEntry entry;
            byte[] buf = new byte[32768];
            while ((entry = zis.getNextEntry()) != null) {
                if (!entry.isDirectory() && esEntradaImagenCBZ(entry.getName())) {
                    String cleanRel = entry.getName().replace('\\', '/').replaceAll("\\.\\./", "");
                    String safeFileName = String.format("%04d_", contador++) + cleanRel.replace('/', '_');
                    File outFile = new File(capDir, safeFileName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        int r;
                        while ((r = zis.read(buf)) != -1) {
                            fos.write(buf, 0, r);
                        }
                        fos.flush();
                    }
                    if (outFile.length() == 0) outFile.delete();
                }
                zis.closeEntry();
            }
        } catch (Exception ignored) {}

        listarArchivosImagenesRecursivo(capDir, existentes);

        if (existentes.isEmpty()) {
            File tempZip = new File(baseCacheDir, item.id + "_temp.cbz");
            try {
                try (InputStream in = abrirStreamDocumento(item.uri);
                     FileOutputStream fos = new FileOutputStream(tempZip)) {
                    byte[] buf = new byte[65536];
                    int r;
                    while ((r = in.read(buf)) != -1) fos.write(buf, 0, r);
                    fos.flush();
                }
                try (ZipFile zf = new ZipFile(tempZip)) {
                    Enumeration<? extends ZipEntry> entries = zf.entries();
                    List<ZipEntry> validEntries = new ArrayList<>();
                    while (entries.hasMoreElements()) {
                        ZipEntry ze = entries.nextElement();
                        if (!ze.isDirectory() && esEntradaImagenCBZ(ze.getName())) {
                            validEntries.add(ze);
                        }
                    }
                    Collections.sort(validEntries, (a, b) -> compararNombresNatural(a.getName().replace('\\', '/'), b.getName().replace('\\', '/')));
                    int idx = 0;
                    byte[] buf = new byte[32768];
                    for (ZipEntry ze : validEntries) {
                        String ext = ze.getName().contains(".") ? ze.getName().substring(ze.getName().lastIndexOf('.')) : ".jpg";
                        File outFile = new File(capDir, String.format("page_%04d%s", idx++, ext));
                        try (InputStream zis = zf.getInputStream(ze);
                             FileOutputStream fos = new FileOutputStream(outFile)) {
                            int r;
                            while ((r = zis.read(buf)) != -1) fos.write(buf, 0, r);
                            fos.flush();
                        }
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (tempZip.exists()) tempZip.delete();
            }
            listarArchivosImagenesRecursivo(capDir, existentes);
        }

        Collections.sort(existentes, (a, b) -> compararNombresNatural(a.getName(), b.getName()));
        if (!existentes.isEmpty()) {
            cachePaginasExtraidasCBZ.put(item.id, existentes);
        }
        return existentes;
    }

    private byte[] extraerBytesPaginaCBZ(VideoLocal item, int pageIndex) {
        if (item == null) return null;
        if (item.nombre != null && item.nombre.toLowerCase().endsWith(".pdf")) {
            return extraerPaginaPDFIndividual(item, pageIndex);
        }

        String keyRam = "cbz_" + item.id + "_" + pageIndex;
        byte[] enRam = cacheMiniaturasRAM.get(keyRam);
        if (enRam != null) return enRam;

        List<File> paginas = obtenerPaginasCBZExtraidas(item);
        if (pageIndex < 0 || pageIndex >= paginas.size()) return null;
        File archivoPag = paginas.get(pageIndex);

        try (FileInputStream fis = new FileInputStream(archivoPag)) {
            ByteArrayOutputStream baos = new ByteArrayOutputStream((int) archivoPag.length());
            byte[] buf = new byte[32768];
            int r;
            while ((r = fis.read(buf)) != -1) baos.write(buf, 0, r);
            byte[] bytes = baos.toByteArray();
            if (bytes.length > 0 && bytes.length < 8 * 1024 * 1024) {
                cacheMiniaturasRAM.put(keyRam, bytes);
            }
            return bytes;
        } catch (Exception ignored) {}
        return null;
    }

    // =========================================================================
    //    FAVORITOS EN USB (.datos/.historial/favoritos.json) + PREFERENCIAS
    // =========================================================================
    private JSONArray obtenerFavoritosUnificadosUsuario(SharedPreferences prefs, String usuario) {
        Set<String> conjunto = new LinkedHashSet<>();
        if (usuario == null || usuario.trim().isEmpty()) return new JSONArray();

        try {
            for (JSONObject favRaiz : cacheFavoritosPorRaiz.values()) {
                String claveUsr = buscarClave(favRaiz, usuario);
                if (claveUsr != null) {
                    JSONArray arr = favRaiz.optJSONArray(claveUsr);
                    if (arr != null) {
                        for (int i = 0; i < arr.length(); i++) {
                            String s = arr.optString(i, "").trim();
                            if (!s.isEmpty()) conjunto.add(s);
                        }
                    }
                }
            }
            JSONObject localFavs = new JSONObject(prefs.getString("favoritos_json", "{}"));
            String claveLocal = buscarClave(localFavs, usuario);
            if (claveLocal != null) {
                JSONArray arr = localFavs.optJSONArray(claveLocal);
                if (arr != null) {
                    for (int i = 0; i < arr.length(); i++) {
                        String s = arr.optString(i, "").trim();
                        if (!s.isEmpty()) conjunto.add(s);
                    }
                }
            }
        } catch (Exception ignored) {}

        JSONArray salida = new JSONArray();
        for (String item : conjunto) salida.put(item);
        return salida;
    }

    private void alternarFavoritoUsuario(SharedPreferences prefs, String usuario, String serie) {
        if (usuario == null || usuario.trim().isEmpty() || serie == null || serie.trim().isEmpty()) return;
        String serieLimpia = serie.trim();

        try {
            boolean yaEsFavorito = false;
            JSONArray actuales = obtenerFavoritosUnificadosUsuario(prefs, usuario);
            for (int i = 0; i < actuales.length(); i++) {
                if (actuales.optString(i).equalsIgnoreCase(serieLimpia)) {
                    yaEsFavorito = true;
                    break;
                }
            }

            Uri treeUriSerie = mapaRaizPorColeccion.get(serieLimpia);
            if (treeUriSerie != null) {
                String treeKey = treeUriSerie.toString();
                JSONObject favRaiz = cacheFavoritosPorRaiz.get(treeKey);
                if (favRaiz == null) {
                    favRaiz = new JSONObject();
                    cacheFavoritosPorRaiz.put(treeKey, favRaiz);
                }
                String claveUsr = buscarClave(favRaiz, usuario);
                String usrKey = claveUsr != null ? claveUsr : usuario;
                JSONArray arr = favRaiz.optJSONArray(usrKey);
                if (arr == null) arr = new JSONArray();

                JSONArray nuevoArr = new JSONArray();
                for (int i = 0; i < arr.length(); i++) {
                    String s = arr.optString(i, "").trim();
                    if (!s.equalsIgnoreCase(serieLimpia)) nuevoArr.put(s);
                }
                if (!yaEsFavorito) nuevoArr.put(serieLimpia);
                favRaiz.put(usrKey, nuevoArr);
                escribirJSONEnHistorialUSBAsync(treeUriSerie, "favoritos.json", favRaiz.toString());
            }

            JSONObject localFavs = new JSONObject(prefs.getString("favoritos_json", "{}"));
            String claveLocal = buscarClave(localFavs, usuario);
            String usrLocalKey = claveLocal != null ? claveLocal : usuario;
            JSONArray arrLocal = localFavs.optJSONArray(usrLocalKey);
            if (arrLocal == null) arrLocal = new JSONArray();

            JSONArray nuevoLocal = new JSONArray();
            for (int i = 0; i < arrLocal.length(); i++) {
                String s = arrLocal.optString(i, "").trim();
                if (!s.equalsIgnoreCase(serieLimpia)) nuevoLocal.put(s);
            }
            if (!yaEsFavorito) nuevoLocal.put(serieLimpia);
            localFavs.put(usrLocalKey, nuevoLocal);
            prefs.edit().putString("favoritos_json", localFavs.toString()).apply();
        } catch (Exception ignored) {}
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);

        if (requestCode == PICK_FOLDER_REQUEST && resultCode == Activity.RESULT_OK && data != null && data.getData() != null) {
            Uri treeUri = data.getData();
            try {
                getContentResolver().takePersistableUriPermission(
                    treeUri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                );
            } catch (Exception e) {
                try {
                    getContentResolver().takePersistableUriPermission(treeUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                } catch (Exception ignored) {}
            }

            SharedPreferences prefs = getSharedPreferences("IntinetMovilData", MODE_PRIVATE);
            try {
                JSONArray carpetas = new JSONArray(prefs.getString("carpetas_json", "[]"));
                String uriStr = treeUri.toString();
                boolean existe = false;
                for (int i = 0; i < carpetas.length(); i++) {
                    if (carpetas.getJSONObject(i).optString("ruta").equals(uriStr)) existe = true;
                }
                if (!existe) {
                    String docId = DocumentsContract.getTreeDocumentId(treeUri);
                    String nombreVisible = docId.contains(":") ? docId.substring(docId.indexOf(":") + 1) : docId;
                    JSONObject nueva = new JSONObject();
                    nueva.put("ruta", uriStr);
                    nueva.put("nombre", nombreVisible.isEmpty() ? "Carpeta" : nombreVisible);
                    carpetas.put(nueva);
                    prefs.edit().putString("carpetas_json", carpetas.toString()).apply();
                }
            } catch (Exception ignored) {}

            httpThreadPool.execute(() -> {
                recargarCarpetasGuardadas();
                actualizarVersionCatalogo();
                runOnUiThread(() -> {
                    if (bridge != null && bridge.getWebView() != null) {
                        bridge.getWebView().evaluateJavascript("if(window.onCarpetaAndroidAgregada) window.onCarpetaAndroidAgregada();", null);
                    }
                });
            });
        }

        if (requestCode == PICK_COVER_REQUEST && resultCode == Activity.RESULT_OK && data != null && data.getData() != null) {
            final Uri imgUri = data.getData();
            final String colName = coleccionPendientePortada;
            if (colName != null) {
                httpThreadPool.execute(() -> {
                    guardarPortadaEnCarpetaDatos(colName, imgUri);
                    actualizarVersionCatalogo();
                    runOnUiThread(() -> {
                        if (bridge != null && bridge.getWebView() != null) {
                            bridge.getWebView().evaluateJavascript("if(window.onPortadaAndroidAsignada) window.onPortadaAndroidAsignada();", null);
                        }
                    });
                });
            }
        }

        if (requestCode == PICK_TRANSFER_FILES_REQUEST && resultCode == Activity.RESULT_OK && data != null) {
            final List<Uri> urisSeleccionadas = new ArrayList<>();
            if (data.getClipData() != null) {
                ClipData clip = data.getClipData();
                for (int i = 0; i < clip.getItemCount(); i++) {
                    Uri u = clip.getItemAt(i).getUri();
                    if (u != null) urisSeleccionadas.add(u);
                }
            } else if (data.getData() != null) {
                urisSeleccionadas.add(data.getData());
            }

            if (!urisSeleccionadas.isEmpty()) {
                final String usrSubida = usuarioPendienteTransferencia;
                final String urlRemota = urlServidorPendienteTransferencia;
                httpThreadPool.execute(() -> procesarArchivosTransferenciaSeleccionados(urisSeleccionadas, usrSubida, urlRemota));
            }
        }
    }

    private void procesarArchivosTransferenciaSeleccionados(List<Uri> uris, String usuario, String urlServidorRemoto) {
        boolean huboError = false;
        String ultimoNombre = "";

        for (Uri uri : uris) {
            String nombreArchivo = obtenerNombreArchivoDesdeUri(uri);
            ultimoNombre = nombreArchivo;
            long totalBytes = obtenerTamanoArchivoDesdeUri(uri);
            notificarProgresoTransferenciaUI(nombreArchivo, 0, false, false);

            if (urlServidorRemoto == null || urlServidorRemoto.trim().isEmpty()) {
                // Modo Local: Copiar directamente a la bandeja local de Transferencias
                File destino = new File(obtenerDirectorioTransferencias(), nombreArchivo);
                try (InputStream in = abrirStreamDocumento(uri);
                     FileOutputStream fos = new FileOutputStream(destino)) {
                    if (in != null) {
                        byte[] buf = new byte[131072];
                        long copiados = 0;
                        int r;
                        int ultimoPorc = 0;
                        while ((r = in.read(buf)) != -1) {
                            fos.write(buf, 0, r);
                            copiados += r;
                            if (totalBytes > 0) {
                                int porc = (int) Math.min(99, (copiados * 100L) / totalBytes);
                                if (porc >= ultimoPorc + 4) {
                                    ultimoPorc = porc;
                                    notificarProgresoTransferenciaUI(nombreArchivo, porc, false, false);
                                }
                            }
                        }
                        fos.flush();
                        registrarPropietarioTransferencia(nombreArchivo, usuario);
                        actualizarVersionCatalogo();
                    }
                } catch (Exception e) {
                    huboError = true;
                }
            } else {
                // Modo Remoto: Enviar por streaming HTTP directo al servidor conectado
                HttpURLConnection conn = null;
                try {
                    String base = urlServidorRemoto.trim().replaceAll("/+$", "");
                    String targetUrl = base + "/api/transferencias/subir?nombre=" + Uri.encode(nombreArchivo)
                            + "&usuario=" + Uri.encode(usuario != null ? usuario : "");
                    URL url = new URL(targetUrl);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setRequestMethod("POST");
                    conn.setDoOutput(true);
                    conn.setRequestProperty("Content-Type", "application/octet-stream");
                    if (totalBytes > 0) {
                        conn.setFixedLengthStreamingMode(totalBytes);
                    } else {
                        conn.setChunkedStreamingMode(131072);
                    }

                    try (InputStream in = abrirStreamDocumento(uri);
                         OutputStream out = new BufferedOutputStream(conn.getOutputStream(), 131072)) {
                        if (in != null) {
                            byte[] buf = new byte[131072];
                            long enviados = 0;
                            int r;
                            int ultimoPorc = 0;
                            while ((r = in.read(buf)) != -1) {
                                out.write(buf, 0, r);
                                enviados += r;
                                if (totalBytes > 0) {
                                    int porc = (int) Math.min(99, (enviados * 100L) / totalBytes);
                                    if (porc >= ultimoPorc + 4) {
                                        ultimoPorc = porc;
                                        notificarProgresoTransferenciaUI(nombreArchivo, porc, false, false);
                                    }
                                }
                            }
                            out.flush();
                        }
                    }

                    int code = conn.getResponseCode();
                    if (code < 200 || code >= 300) {
                        huboError = true;
                    }
                } catch (Exception e) {
                    huboError = true;
                } finally {
                    if (conn != null) conn.disconnect();
                }
            }
        }

        notificarProgresoTransferenciaUI(ultimoNombre, 100, true, huboError);
    }

    private void guardarPortadaEnCarpetaDatos(String nombreColeccion, Uri sourceImageUri) {
        try {
            Uri treeUri = mapaRaizPorColeccion.get(nombreColeccion);
            if (treeUri != null) {
                String rootDocId = DocumentsContract.getTreeDocumentId(treeUri);
                Uri rootDocUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, rootDocId);

                String datosDocId = buscarOCrearSubcarpeta(treeUri, rootDocId, rootDocUri, ".datos");
                if (datosDocId != null) {
                    Uri datosDocUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, datosDocId);
                    String portadasDocId = buscarOCrearSubcarpeta(treeUri, datosDocId, datosDocUri, ".portadas");
                    if (portadasDocId != null) {
                        Uri portadasDocUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, portadasDocId);
                        String archivoExistenteId = buscarHijoPorNombre(treeUri, portadasDocId, nombreColeccion + ".jpg");
                        if (archivoExistenteId != null) {
                            Uri viejoUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, archivoExistenteId);
                            try { DocumentsContract.deleteDocument(getContentResolver(), viejoUri); } catch (Exception ignored) {}
                        }
                        Uri nuevoArchivoUri = DocumentsContract.createDocument(getContentResolver(), portadasDocUri, "image/jpeg", nombreColeccion + ".jpg");
                        if (nuevoArchivoUri != null) {
                            try (InputStream in = getContentResolver().openInputStream(sourceImageUri);
                                 OutputStream out = getContentResolver().openOutputStream(nuevoArchivoUri)) {
                                if (in != null && out != null) {
                                    byte[] buf = new byte[32768];
                                    int len;
                                    while ((len = in.read(buf)) != -1) out.write(buf, 0, len);
                                    out.flush();
                                }
                            }
                            mapaPortadasPorColeccion.put(nombreColeccion, nuevoArchivoUri);
                            return;
                        }
                    }
                }
            }
        } catch (Exception ignored) {}

        try {
            getContentResolver().takePersistableUriPermission(sourceImageUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (Exception ignored) {}
        mapaPortadasPorColeccion.put(nombreColeccion, sourceImageUri);
    }

    private String buscarOCrearSubcarpeta(Uri treeUri, String parentDocId, Uri parentDocUri, String folderName) {
        String existente = buscarHijoPorNombre(treeUri, parentDocId, folderName);
        if (existente != null) return existente;
        try {
            Uri creada = DocumentsContract.createDocument(getContentResolver(), parentDocUri, DocumentsContract.Document.MIME_TYPE_DIR, folderName);
            if (creada != null) return DocumentsContract.getDocumentId(creada);
        } catch (Exception ignored) {}
        return null;
    }

    private String buscarHijoPorNombre(Uri treeUri, String parentDocId, String targetName) {
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
        String[] proj = new String[]{
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME
        };
        try (Cursor c = getContentResolver().query(childrenUri, proj, null, null, null)) {
            if (c == null) return null;
            while (c.moveToNext()) {
                String id = c.getString(0);
                String name = c.getString(1);
                if (name != null && name.equalsIgnoreCase(targetName)) {
                    return id;
                }
            }
        } catch (Exception ignored) {}
        return null;
    }

    private void cargarDatosExistentesDeCarpeta(Uri treeUri, String rootDocId) {
        String treeKey = treeUri.toString();
        try {
            String datosId = buscarHijoPorNombre(treeUri, rootDocId, ".datos");
            if (datosId == null) {
                cacheProgresoPorRaiz.put(treeKey, new JSONObject());
                cacheHistorialPorRaiz.put(treeKey, new JSONObject());
                cacheFavoritosPorRaiz.put(treeKey, new JSONObject());
                return;
            }

            String portadasId = buscarHijoPorNombre(treeUri, datosId, ".portadas");
            if (portadasId != null) {
                Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, portadasId);
                String[] proj = new String[]{
                    DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME
                };
                try (Cursor c = getContentResolver().query(childrenUri, proj, null, null, null)) {
                    if (c != null) {
                        while (c.moveToNext()) {
                            String docId = c.getString(0);
                            String name = c.getString(1);
                            if (name == null) continue;
                            String lower = name.toLowerCase();
                            if (lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".png") || lower.endsWith(".webp")) {
                                String nombreSerie = name.substring(0, name.lastIndexOf('.'));
                                Uri coverUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
                                mapaPortadasPorColeccion.put(nombreSerie, coverUri);
                            }
                        }
                    }
                }
            }

            String miniaturasId = buscarHijoPorNombre(treeUri, datosId, ".miniaturas");
            if (miniaturasId != null) {
                Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, miniaturasId);
                String[] proj = new String[]{
                    DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME
                };
                try (Cursor c = getContentResolver().query(childrenUri, proj, null, null, null)) {
                    if (c != null) {
                        while (c.moveToNext()) {
                            String docId = c.getString(0);
                            String name = c.getString(1);
                            if (name != null && name.endsWith(".jpg")) {
                                mapaMiniaturasDisco.put(name, DocumentsContract.buildDocumentUriUsingTree(treeUri, docId));
                            }
                        }
                    }
                }
            }

            JSONObject resumeObj = leerJSONDesdeHistorialUSB(treeUri, "resume_state.json");
            JSONObject continueObj = leerJSONDesdeHistorialUSB(treeUri, "continue_watching.json");
            JSONObject favObj = leerJSONDesdeHistorialUSB(treeUri, "favoritos.json");
            cacheProgresoPorRaiz.put(treeKey, resumeObj);
            cacheHistorialPorRaiz.put(treeKey, continueObj);
            cacheFavoritosPorRaiz.put(treeKey, favObj);
        } catch (Exception ignored) {}
    }

    private synchronized void recargarCarpetasGuardadas() {
        bibliotecaCarpetas.clear();
        bibliotecaFotos.clear();
        mapaVideosPorId.clear();
        mapaFotosPorId.clear();
        mapaPortadasPorColeccion.clear();
        mapaRaizPorColeccion.clear();
        mapaMiniaturasDisco.clear();
        cacheNombresPaginasCBZ.clear();
        cachePaginasExtraidasCBZ.clear();
        cacheConteoPaginasPDF.clear();
        cacheArchivosTempPDF.clear();
        cacheProgresoPorRaiz.clear();
        cacheHistorialPorRaiz.clear();
        cacheFavoritosPorRaiz.clear();

        SharedPreferences prefs = getSharedPreferences("IntinetMovilData", MODE_PRIVATE);
        try {
            JSONArray carpetas = new JSONArray(prefs.getString("carpetas_json", "[]"));
            for (int i = 0; i < carpetas.length(); i++) {
                String uriStr = carpetas.getJSONObject(i).optString("ruta");
                if (!uriStr.isEmpty()) {
                    escanearArbolDeCarpeta(Uri.parse(uriStr));
                }
            }
        } catch (Exception ignored) {}
        actualizarVersionCatalogo();
    }

    private void escanearArbolDeCarpeta(Uri treeUri) {
        try {
            String rootDocId = DocumentsContract.getTreeDocumentId(treeUri);
            String nombreRaiz = rootDocId.contains(":") ? rootDocId.substring(rootDocId.indexOf(":") + 1) : rootDocId;
            if (nombreRaiz.contains("/")) nombreRaiz = nombreRaiz.substring(nombreRaiz.lastIndexOf("/") + 1);
            if (nombreRaiz.isEmpty()) nombreRaiz = "Carpeta Compartida";

            cargarDatosExistentesDeCarpeta(treeUri, rootDocId);
            recorrerDirectorioSAF(treeUri, rootDocId, null, nombreRaiz, "");
        } catch (Exception ignored) {}
    }

    private void recorrerDirectorioSAF(Uri treeUri, String parentDocId, String coleccionActual, String nombreRaiz, String rutaRelativaAcumulada) {
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
        String[] projection = new String[]{
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE
        };

        try (Cursor c = getContentResolver().query(childrenUri, projection, null, null, null)) {
            if (c == null) return;
            while (c.moveToNext()) {
                String docId = c.getString(0);
                String name = c.getString(1);
                String mime = c.getString(2);
                long size = c.isNull(3) ? 0 : c.getLong(3);

                if (name == null || name.startsWith(".") || name.startsWith("$")) continue;

                String nuevaRutaRel = rutaRelativaAcumulada + "/" + name;

                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    String nuevaColeccion = (coleccionActual == null) ? name : coleccionActual;
                    recorrerDirectorioSAF(treeUri, docId, nuevaColeccion, nombreRaiz, nuevaRutaRel);
                } else if (esArchivoVideo(name, mime)) {
                    String grupo = (coleccionActual != null) ? coleccionActual : nombreRaiz;
                    Uri fileUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);

                    VideoLocal v = new VideoLocal();
                    v.id = "vid_" + Math.abs((treeUri.toString() + "::" + nuevaRutaRel).hashCode());
                    v.nombre = name;
                    v.coleccion = grupo;
                    v.rutaRelativa = nuevaRutaRel;
                    v.treeUriStr = treeUri.toString();
                    v.treeUri = treeUri;
                    v.uri = fileUri;
                    v.tamano = size;
                    v.mime = obtenerMimeVideoExacto(name, mime);
                    v.esFoto = false;
                    v.esManga = false;

                    if (!bibliotecaCarpetas.containsKey(grupo)) {
                        bibliotecaCarpetas.put(grupo, new ArrayList<>());
                    }
                    bibliotecaCarpetas.get(grupo).add(v);
                    mapaVideosPorId.put(v.id, v);
                    mapaRaizPorColeccion.put(grupo, treeUri);
                } else if (esArchivoManga(name, mime) || esArchivoImagen(name, mime)) {
                    String grupo = (coleccionActual != null) ? coleccionActual : nombreRaiz;
                    Uri fileUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
                    boolean esMangaFile = esArchivoManga(name, mime);

                    VideoLocal img = new VideoLocal();
                    img.id = (esMangaFile ? "mng_" : "img_") + Math.abs((treeUri.toString() + "::" + nuevaRutaRel).hashCode());
                    img.nombre = name;
                    img.coleccion = grupo;
                    img.rutaRelativa = nuevaRutaRel;
                    img.treeUriStr = treeUri.toString();
                    img.treeUri = treeUri;
                    img.uri = fileUri;
                    img.tamano = size;
                    if (name.toLowerCase().endsWith(".pdf")) img.mime = "application/pdf";
                    else if (name.toLowerCase().endsWith(".cbz")) img.mime = "application/vnd.comicbook+zip";
                    else img.mime = (mime != null && mime.startsWith("image/")) ? mime : "image/jpeg";
                    img.esFoto = !esMangaFile;
                    img.esManga = esMangaFile;

                    if (!bibliotecaFotos.containsKey(grupo)) {
                        bibliotecaFotos.put(grupo, new ArrayList<>());
                    }
                    bibliotecaFotos.get(grupo).add(img);
                    mapaFotosPorId.put(img.id, img);
                    mapaRaizPorColeccion.put(grupo, treeUri);
                }
            }
        } catch (Exception ignored) {}
    }

    private String obtenerMimeVideoExacto(String nombre, String mimeOriginal) {
        String lower = nombre.toLowerCase();
        if (lower.endsWith(".mkv")) return "video/x-matroska";
        if (lower.endsWith(".webm")) return "video/webm";
        if (lower.endsWith(".mp4")) return "video/mp4";
        if (mimeOriginal != null && mimeOriginal.startsWith("video/")) return mimeOriginal;
        return "video/mp4";
    }

    private boolean esArchivoVideo(String nombre, String mime) {
        if (mime != null && mime.startsWith("video/")) return true;
        String lower = nombre.toLowerCase();
        return lower.endsWith(".mp4") || lower.endsWith(".mkv") || lower.endsWith(".webm") || lower.endsWith(".avi") || lower.endsWith(".ts");
    }

    private boolean esArchivoManga(String nombre, String mime) {
        String lower = nombre.toLowerCase();
        return lower.endsWith(".cbz") || lower.endsWith(".pdf");
    }

    private boolean esArchivoImagen(String nombre, String mime) {
        if (mime != null && mime.startsWith("image/")) return true;
        String lower = nombre.toLowerCase();
        return lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".png") || lower.endsWith(".webp") || lower.endsWith(".avif") || lower.endsWith(".gif") || lower.endsWith(".bmp");
    }

    private String construirJSONBiblioteca(Map<String, List<VideoLocal>> mapaOrigen, SharedPreferences prefs, String uReq, boolean usarPrimeraFotoComoPortada) throws Exception {
        boolean esHost = esUsuarioHost(prefs, uReq);
        JSONObject vis = new JSONObject(prefs.getString("visibilidad_json", "{}"));
        JSONArray carpetasGuardadas = new JSONArray(prefs.getString("carpetas_json", "[]"));
        JSONArray bib = new JSONArray();

        for (Map.Entry<String, List<VideoLocal>> entry : mapaOrigen.entrySet()) {
            String grupo = entry.getKey();
            Uri rUri = mapaRaizPorColeccion.get(grupo);
            String rutaRaizStr = rUri != null ? rUri.toString() : "/";

            String nombreCortoRaiz = "";
            for (int i = 0; i < carpetasGuardadas.length(); i++) {
                JSONObject cObj = carpetasGuardadas.getJSONObject(i);
                if (rutaRaizStr.equals(cObj.optString("ruta"))) {
                    nombreCortoRaiz = cObj.optString("nombre", "");
                    break;
                }
            }

            JSONObject vRaiz = obtenerReglaVisibilidad(vis, rutaRaizStr);
            if (vRaiz == null && !nombreCortoRaiz.isEmpty()) {
                vRaiz = obtenerReglaVisibilidad(vis, nombreCortoRaiz);
            }
            if (vRaiz != null) {
                String estRaiz = vRaiz.optString("estado", "normal");
                if ("privado".equals(estRaiz) && !esHost) continue;
                if ("restringido".equals(estRaiz) && !esHost && !tienePermiso(vRaiz, uReq)) continue;
            }

            JSONObject vSerie = obtenerReglaVisibilidad(vis, grupo);
            String estSerie = vSerie != null ? vSerie.optString("estado", "normal") : "normal";
            if ("privado".equals(estSerie) && !esHost) continue;
            if ("restringido".equals(estSerie) && !esHost && !tienePermiso(vSerie, uReq)) continue;

            List<VideoLocal> lista = new ArrayList<>(entry.getValue());
            Collections.sort(lista, (a, b) -> compararNombresNatural(a.nombre, b.nombre));

            JSONObject col = new JSONObject();
            col.put("nombre", grupo);
            col.put("rutaRaiz", rutaRaizStr);
            if (mapaPortadasPorColeccion.containsKey(grupo)) {
                col.put("portada", grupo);
            } else if (usarPrimeraFotoComoPortada && !lista.isEmpty()) {
                VideoLocal primeraFoto = null;
                for (VideoLocal cand : lista) {
                    if (cand.esFoto) { primeraFoto = cand; break; }
                }
                if (primeraFoto != null) col.put("portada", primeraFoto.id);
                else col.put("portada", JSONObject.NULL);
            } else {
                col.put("portada", JSONObject.NULL);
            }
            col.put("portadaVersion", catalogVersion);
            col.put("estadoVisual", estSerie);

            JSONArray vids = new JSONArray();
            for (VideoLocal vid : lista) {
                JSONObject vObj = new JSONObject();
                vObj.put("nombre", vid.nombre);
                vObj.put("rutaAbsoluta", vid.id);
                vObj.put("rutaRelativa", vid.rutaRelativa);
                vids.put(vObj);
            }
            col.put("videos", vids);
            bib.put(col);
        }
        return bib.toString();
    }

    private void actualizarEntradaHistorialReciente(SharedPreferences prefs, String usuario, JSONObject payload) {
        if (usuario == null || usuario.trim().isEmpty()) return;
        try {
            String rutaVideo = payload.optString("rutaVideo", "");
            VideoLocal vl = buscarItemMultimediaPorId(rutaVideo);

            String serieNombre = payload.optString("serieNombre", "");
            if (serieNombre.isEmpty() && vl != null) serieNombre = vl.coleccion;

            String videoNombre = payload.optString("videoNombre", "");
            if (videoNombre.isEmpty() && vl != null) videoNombre = vl.nombre;

            double tiempo = payload.optDouble("tiempo", 0);
            double duracion = payload.optDouble("duracion", 0);
            boolean visto = payload.optBoolean("visto", false);
            boolean esManga = (vl != null && vl.esManga) || videoNombre.toLowerCase().endsWith(".cbz") || videoNombre.toLowerCase().endsWith(".pdf");

            if (!esManga && duracion > 0 && (duracion - tiempo) <= 180) {
                visto = true;
            }

            String rutaRelativaGuardar = vl != null ? vl.rutaRelativa : rutaVideo;

            List<VideoLocal> listaCol = obtenerColeccionDeItem(vl);
            if (visto && listaCol != null && !listaCol.isEmpty()) {
                List<VideoLocal> eps = new ArrayList<>(listaCol);
                Collections.sort(eps, (a, b) -> compararNombresNatural(a.nombre, b.nombre));
                int idxActual = -1;
                for (int i = 0; i < eps.size(); i++) {
                    if (eps.get(i).id.equals(rutaVideo) || eps.get(i).nombre.equalsIgnoreCase(videoNombre)) {
                        idxActual = i;
                        break;
                    }
                }
                if (idxActual != -1 && (idxActual + 1) < eps.size()) {
                    VideoLocal sig = eps.get(idxActual + 1);
                    rutaVideo = sig.id;
                    videoNombre = sig.nombre;
                    rutaRelativaGuardar = sig.rutaRelativa;
                    tiempo = 0;
                    duracion = 0;
                    visto = false;
                }
            }

            if (rutaVideo.isEmpty() || videoNombre.isEmpty()) return;

            JSONObject nuevoItem = new JSONObject();
            nuevoItem.put("rutaVideo", rutaVideo);
            nuevoItem.put("rutaRelativa", rutaRelativaGuardar);
            nuevoItem.put("videoNombre", videoNombre);
            nuevoItem.put("serieNombre", serieNombre.isEmpty() ? "Biblioteca" : serieNombre);
            nuevoItem.put("origen", "local");
            nuevoItem.put("tiempo", tiempo);
            nuevoItem.put("duracion", duracion);
            nuevoItem.put("visto", visto);
            nuevoItem.put("fecha", System.currentTimeMillis());

            if (vl != null && vl.treeUri != null) {
                String treeKey = vl.treeUriStr;
                JSONObject histRaiz = cacheHistorialPorRaiz.get(treeKey);
                if (histRaiz == null) {
                    histRaiz = new JSONObject();
                    cacheHistorialPorRaiz.put(treeKey, histRaiz);
                }
                JSONArray listaUsuario = histRaiz.optJSONArray(usuario);
                if (listaUsuario == null) listaUsuario = new JSONArray();

                JSONArray nuevaLista = new JSONArray();
                nuevaLista.put(nuevoItem);

                for (int i = 0; i < listaUsuario.length(); i++) {
                    JSONObject itemExistente = listaUsuario.getJSONObject(i);
                    String serieExistente = itemExistente.optString("serieNombre", "");
                    String relExistente = itemExistente.optString("rutaRelativa", itemExistente.optString("rutaVideo", ""));
                    if (relExistente.equals(rutaRelativaGuardar) || (!serieNombre.isEmpty() && serieExistente.equalsIgnoreCase(serieNombre))) {
                        continue;
                    }
                    if (nuevaLista.length() < 25) {
                        nuevaLista.put(itemExistente);
                    }
                }
                histRaiz.put(usuario, nuevaLista);
                escribirJSONEnHistorialUSBAsync(vl.treeUri, "continue_watching.json", histRaiz.toString());
            } else {
                JSONObject todoHistorial = new JSONObject(prefs.getString("historial_reciente_json", "{}"));
                JSONArray listaUsuario = todoHistorial.optJSONArray(usuario);
                if (listaUsuario == null) listaUsuario = new JSONArray();
                JSONArray nuevaLista = new JSONArray();
                nuevaLista.put(nuevoItem);
                for (int i = 0; i < listaUsuario.length(); i++) {
                    JSONObject itemExistente = listaUsuario.getJSONObject(i);
                    String serieExistente = itemExistente.optString("serieNombre", "");
                    if (!serieNombre.isEmpty() && serieExistente.equalsIgnoreCase(serieNombre)) continue;
                    if (nuevaLista.length() < 25) nuevaLista.put(itemExistente);
                }
                todoHistorial.put(usuario, nuevaLista);
                prefs.edit().putString("historial_reciente_json", todoHistorial.toString()).apply();
            }
        } catch (Exception ignored) {}
    }

    private JSONArray obtenerHistorialUnificadoUsuario(SharedPreferences prefs, String usuario) {
        List<JSONObject> acumulados = new ArrayList<>();
        try {
            for (Map.Entry<String, JSONObject> entry : cacheHistorialPorRaiz.entrySet()) {
                String treeKey = entry.getKey();
                JSONObject histRaiz = entry.getValue();
                JSONArray arr = histRaiz.optJSONArray(usuario);
                if (arr == null) continue;

                for (int i = 0; i < arr.length(); i++) {
                    JSONObject item = new JSONObject(arr.getJSONObject(i).toString());
                    String rel = item.optString("rutaRelativa", "");
                    String serie = item.optString("serieNombre", "");
                    String vidNom = item.optString("videoNombre", "");

                    VideoLocal encontrado = null;
                    if (bibliotecaCarpetas.containsKey(serie)) {
                        for (VideoLocal cand : bibliotecaCarpetas.get(serie)) {
                            if (cand.rutaRelativa.equals(rel) || cand.nombre.equalsIgnoreCase(vidNom)) {
                                encontrado = cand;
                                break;
                            }
                        }
                    }
                    if (encontrado == null && bibliotecaFotos.containsKey(serie)) {
                        for (VideoLocal cand : bibliotecaFotos.get(serie)) {
                            if (cand.rutaRelativa.equals(rel) || cand.nombre.equalsIgnoreCase(vidNom)) {
                                encontrado = cand;
                                break;
                            }
                        }
                    }
                    if (encontrado == null) {
                        for (VideoLocal cand : mapaVideosPorId.values()) {
                            if (cand.treeUriStr.equals(treeKey) && (cand.rutaRelativa.equals(rel) || cand.nombre.equalsIgnoreCase(vidNom))) {
                                encontrado = cand;
                                break;
                            }
                        }
                    }
                    if (encontrado == null) {
                        for (VideoLocal cand : mapaFotosPorId.values()) {
                            if (cand.treeUriStr.equals(treeKey) && (cand.rutaRelativa.equals(rel) || cand.nombre.equalsIgnoreCase(vidNom))) {
                                encontrado = cand;
                                break;
                            }
                        }
                    }

                    if (encontrado != null) {
                        item.put("rutaVideo", encontrado.id);
                        item.put("videoNombre", encontrado.nombre);
                        item.put("serieNombre", encontrado.coleccion);
                        acumulados.add(item);
                    }
                }
            }

            Collections.sort(acumulados, (a, b) -> Long.compare(b.optLong("fecha", 0), a.optLong("fecha", 0)));
        } catch (Exception ignored) {}

        JSONArray salida = new JSONArray();
        for (int i = 0; i < Math.min(25, acumulados.size()); i++) {
            salida.put(acumulados.get(i));
        }
        return salida;
    }

    private String procesarPeticionJSON(String endpoint, String method, String bodyStr, String queryStr) {
        SharedPreferences prefs = getSharedPreferences("IntinetMovilData", MODE_PRIVATE);
        try {
            JSONObject body = (bodyStr != null && !bodyStr.isEmpty()) ? new JSONObject(bodyStr) : new JSONObject();
            JSONObject query = (queryStr != null && !queryStr.isEmpty()) ? new JSONObject(queryStr) : new JSONObject();

            if (endpoint.equals("/api/ping")) {
                JSONObject ping = new JSONObject();
                ping.put("intinet", true);
                ping.put("localName", nombreServidorMovil);
                ping.put("port", puertoMovil);
                ping.put("ip", obtenerIPTelefono());
                ping.put("catalogVersion", catalogVersion);
                return ping.toString();
            }
            if (endpoint.equals("/api/config") && method.equals("GET")) {
                JSONObject cfg = new JSONObject();
                JSONObject net = new JSONObject();
                net.put("localName", nombreServidorMovil);
                net.put("port", puertoMovil > 0 ? puertoMovil : "");
                cfg.put("network", net);
                cfg.put("serverRunning", servidorMovilActivo);
                cfg.put("localIP", obtenerIPTelefono());
                cfg.put("catalogVersion", catalogVersion);
                return cfg.toString();
            }
            if (endpoint.equals("/api/config") && method.equals("POST")) {
                nombreServidorMovil = body.optString("localName", "").toLowerCase().replaceAll("[^a-z0-9-]", "");
                puertoMovil = body.optInt("port", 0);
                prefs.edit().putString("cfg_localName", nombreServidorMovil).putInt("cfg_port", puertoMovil).apply();
                JSONObject res = new JSONObject();
                res.put("success", true);
                return res.toString();
            }
            if (endpoint.equals("/api/server/toggle") && method.equals("POST")) {
                JSONObject res = new JSONObject();
                if (servidorMovilActivo) {
                    detenerMicroServidor();
                    res.put("success", true);
                    res.put("running", false);
                } else {
                    if (puertoMovil <= 0 || puertoMovil > 65535) {
                        res.put("success", false);
                        res.put("running", false);
                        res.put("message", "Ingresa un número de puerto válido antes de encender.");
                    } else {
                        iniciarMicroServidor();
                        res.put("success", true);
                        res.put("running", true);
                        res.put("port", puertoMovil);
                        res.put("localIP", obtenerIPTelefono());
                        res.put("localName", nombreServidorMovil);
                    }
                }
                return res.toString();
            }
            if (endpoint.equals("/api/registro")) {
                String u = body.optString("usuario", "").trim();
                String p = body.optString("password", "").trim();
                if (u.isEmpty()) return "{\"success\":false,\"message\":\"Escribe un nombre válido.\"}";

                JSONObject usuarios = new JSONObject(prefs.getString("usuarios_json", "{}"));
                String claveExistente = buscarClave(usuarios, u);
                if (claveExistente != null && !usuarios.getJSONObject(claveExistente).optBoolean("isLocal", true)) {
                    return "{\"success\":false,\"message\":\"Este usuario ya está registrado con contraseña.\"}";
                }
                boolean existeHost = false;
                Iterator<String> keys = usuarios.keys();
                while (keys.hasNext()) {
                    JSONObject usr = usuarios.getJSONObject(keys.next());
                    if ("host".equals(usr.optString("rol")) && !usr.optBoolean("isLocal", true)) existeHost = true;
                }
                String rol = "guest";
                boolean isLocal = true;
                String hash = "";
                if (!p.isEmpty()) {
                    isLocal = false;
                    hash = sha256(p);
                    rol = !existeHost ? "host" : "user";
                }
                JSONObject nuevo = new JSONObject();
                nuevo.put("hash", hash);
                nuevo.put("isLocal", isLocal);
                nuevo.put("rol", rol);
                usuarios.put(claveExistente != null ? claveExistente : u, nuevo);
                prefs.edit().putString("usuarios_json", usuarios.toString()).apply();
                JSONObject res = new JSONObject();
                res.put("success", true);
                res.put("rol", rol);
                return res.toString();
            }
            if (endpoint.equals("/api/login")) {
                String u = body.optString("usuario", "").trim();
                String p = body.optString("password", "").trim();
                JSONObject usuarios = new JSONObject(prefs.getString("usuarios_json", "{}"));
                String clave = buscarClave(usuarios, u);
                if (!p.isEmpty()) {
                    if (clave != null) {
                        JSONObject usr = usuarios.getJSONObject(clave);
                        if (!usr.optBoolean("isLocal", true) && sha256(p).equals(usr.optString("hash"))) {
                            boolean hayAlgunHost = false;
                            Iterator<String> it = usuarios.keys();
                            while (it.hasNext()) {
                                JSONObject itemU = usuarios.getJSONObject(it.next());
                                if ("host".equals(itemU.optString("rol")) && !itemU.optBoolean("isLocal", true)) {
                                    hayAlgunHost = true;
                                    break;
                                }
                            }
                            if (!hayAlgunHost) {
                                usr.put("rol", "host");
                                usuarios.put(clave, usr);
                                prefs.edit().putString("usuarios_json", usuarios.toString()).apply();
                            }

                            JSONObject res = new JSONObject();
                            res.put("success", true);
                            res.put("usuarioFinal", clave);
                            res.put("rol", usr.optString("rol", "user"));
                            return res.toString();
                        }
                    }
                    return "{\"success\":false,\"message\":\"Contraseña incorrecta o usuario no existe.\"}";
                } else {
                    if (clave != null && !usuarios.getJSONObject(clave).optBoolean("isLocal", true)) {
                        return "{\"success\":false,\"message\":\"Esta cuenta requiere contraseña.\"}";
                    }
                    String finalName = clave != null ? clave : u;
                    if (clave == null) {
                        JSONObject guest = new JSONObject();
                        guest.put("hash", "");
                        guest.put("isLocal", true);
                        guest.put("rol", "guest");
                        usuarios.put(finalName, guest);
                        prefs.edit().putString("usuarios_json", usuarios.toString()).apply();
                    }
                    JSONObject res = new JSONObject();
                    res.put("success", true);
                    res.put("usuarioFinal", finalName);
                    res.put("rol", "guest");
                    return res.toString();
                }
            }
            if (endpoint.equals("/api/favoritos")) {
                if (method.equals("GET")) {
                    String uReq = query.optString("usuario", "").trim();
                    return obtenerFavoritosUnificadosUsuario(prefs, uReq).toString();
                } else {
                    String uBody = body.optString("usuario", "").trim();
                    String serie = body.optString("serie", "").trim();
                    alternarFavoritoUsuario(prefs, uBody, serie);
                    return "{\"success\":true}";
                }
            }
            if (endpoint.equals("/api/visibilidad")) {
                JSONObject vis = new JSONObject(prefs.getString("visibilidad_json", "{}"));
                if (method.equals("GET")) return vis.toString();
                String serie = body.optString("serie", "").trim();
                String accion = body.optString("accion", "").trim();
                String uPerm = body.optString("usuarioPermitido", "").trim();

                String claveRealSerie = buscarClave(vis, serie);
                String keyUsar = claveRealSerie != null ? claveRealSerie : serie;

                JSONObject item = vis.optJSONObject(keyUsar);
                if (item == null) {
                    item = new JSONObject();
                    item.put("estado", "normal");
                    item.put("permitidos", new JSONArray());
                }
                if ("restringir".equals(accion)) {
                    item.put("estado", "restringido".equals(item.optString("estado")) ? "normal" : "restringido");
                } else if ("privar".equals(accion)) {
                    item.put("estado", "privado".equals(item.optString("estado")) ? "normal" : "privado");
                } else if ("permitir".equals(accion) && !uPerm.isEmpty()) {
                    JSONArray perm = item.optJSONArray("permitidos");
                    if (perm == null) perm = new JSONArray();
                    JSONArray nuevoPerm = new JSONArray();
                    boolean quitado = false;
                    for (int i = 0; i < perm.length(); i++) {
                        if (perm.getString(i).trim().equalsIgnoreCase(uPerm)) quitado = true;
                        else nuevoPerm.put(perm.getString(i).trim());
                    }
                    if (!quitado) nuevoPerm.put(uPerm);
                    item.put("permitidos", nuevoPerm);
                }
                JSONArray pCheck = item.optJSONArray("permitidos");
                if ("normal".equals(item.optString("estado")) && (pCheck == null || pCheck.length() == 0)) {
                    vis.remove(keyUsar);
                } else {
                    vis.put(keyUsar, item);
                }
                prefs.edit().putString("visibilidad_json", vis.toString()).apply();
                actualizarVersionCatalogo();
                return "{\"success\":true}";
            }
            if (endpoint.equals("/api/carpetas")) {
                JSONArray carpetas = new JSONArray(prefs.getString("carpetas_json", "[]"));
                if (method.equals("DELETE")) {
                    String rutaBorrar = body.optString("ruta");
                    JSONArray nuevas = new JSONArray();
                    for (int i = 0; i < carpetas.length(); i++) {
                        if (!carpetas.getJSONObject(i).optString("ruta").equals(rutaBorrar)) {
                            nuevas.put(carpetas.getJSONObject(i));
                        }
                    }
                    prefs.edit().putString("carpetas_json", nuevas.toString()).apply();
                    recargarCarpetasGuardadas();
                    return "{\"success\":true}";
                }
                String uReq = query.optString("usuario", "").trim();
                boolean esHost = esUsuarioHost(prefs, uReq);
                JSONObject vis = new JSONObject(prefs.getString("visibilidad_json", "{}"));
                JSONArray salida = new JSONArray();
                for (int i = 0; i < carpetas.length(); i++) {
                    JSONObject c = new JSONObject(carpetas.getJSONObject(i).toString());
                    String r = c.optString("ruta");
                    String n = c.optString("nombre");
                    JSONObject v = obtenerReglaVisibilidad(vis, r);
                    if (v == null && !n.isEmpty()) v = obtenerReglaVisibilidad(vis, n);

                    String est = v != null ? v.optString("estado", "normal") : "normal";
                    if ("privado".equals(est) && !esHost) continue;
                    if ("restringido".equals(est) && !esHost && !tienePermiso(v, uReq)) continue;
                    c.put("estadoVisual", est);
                    salida.put(c);
                }
                return salida.toString();
            }
            if (endpoint.equals("/api/biblioteca")) {
                String uReq = query.optString("usuario", "").trim();
                return construirJSONBiblioteca(bibliotecaCarpetas, prefs, uReq, false);
            }
            if (endpoint.equals("/api/fotos")) {
                String uReq = query.optString("usuario", "").trim();
                return construirJSONBiblioteca(bibliotecaFotos, prefs, uReq, true);
            }
            if (endpoint.equals("/api/manga/info")) {
                String idManga = query.optString("ruta", "").trim();
                VideoLocal item = buscarItemMultimediaPorId(idManga);
                int total = obtenerCantidadPaginasMangaRapido(item);
                JSONObject res = new JSONObject();
                res.put("totalPaginas", total);
                return res.toString();
            }
            if (endpoint.equals("/api/transferencias")) {
                File dir = obtenerDirectorioTransferencias();
                if (method.equals("DELETE")) {
                    String nombreBorrar = sanitizarNombreArchivo(body.optString("nombre", ""));
                    String usuarioSolicitante = body.optString("usuario", "").trim();
                    String propietarioReal = obtenerPropietarioTransferencia(nombreBorrar);

                    // Validar que solo el usuario que subió el archivo pueda borrarlo
                    if (!propietarioReal.isEmpty() && !propietarioReal.equalsIgnoreCase(usuarioSolicitante)) {
                        return "{\"success\":false,\"message\":\"Solo el usuario que subió este archivo puede borrarlo.\"}";
                    }

                    File f = new File(dir, nombreBorrar);
                    if (f.exists()) f.delete();
                    eliminarPropietarioTransferencia(nombreBorrar);
                    actualizarVersionCatalogo();
                    return "{\"success\":true}";
                }
                File[] files = dir.listFiles();
                JSONArray arr = new JSONArray();
                if (files != null) {
                    Arrays.sort(files, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
                    for (File f : files) {
                        if (f.isFile() && !f.getName().startsWith(".")) {
                            JSONObject o = new JSONObject();
                            o.put("nombre", f.getName());
                            o.put("tamano", f.length());
                            o.put("fecha", f.lastModified());
                            o.put("propietario", obtenerPropietarioTransferencia(f.getName()));
                            arr.put(o);
                        }
                    }
                }
                return arr.toString();
            }
            if (endpoint.equals("/api/progreso")) {
                if (method.equals("POST")) {
                    String usuario = body.optString("usuario", "").trim();
                    String idVideo = body.optString("rutaVideo", "").trim();
                    VideoLocal v = buscarItemMultimediaPorId(idVideo);

                    Double tiempo = body.has("tiempo") ? body.optDouble("tiempo", 0) : null;
                    Boolean visto = body.has("visto") ? body.optBoolean("visto", false) : null;
                    boolean marcarAnteriores = body.optBoolean("marcarAnteriores", false);

                    if (v != null && v.treeUri != null) {
                        String treeKey = v.treeUriStr;
                        JSONObject progRaiz = cacheProgresoPorRaiz.get(treeKey);
                        if (progRaiz == null) {
                            progRaiz = new JSONObject();
                            cacheProgresoPorRaiz.put(treeKey, progRaiz);
                        }
                        String claveUsr = buscarClave(progRaiz, usuario);
                        String usrFinal = claveUsr != null ? claveUsr : usuario;
                        JSONObject progUsuario = progRaiz.optJSONObject(usrFinal);
                        if (progUsuario == null) {
                            progUsuario = new JSONObject();
                            progRaiz.put(usrFinal, progUsuario);
                        }

                        guardarEstadoVideoEnJSONUsuario(progUsuario, v, tiempo, visto);

                        List<VideoLocal> listaCol = obtenerColeccionDeItem(v);
                        if (marcarAnteriores && listaCol != null) {
                            List<VideoLocal> eps = new ArrayList<>(listaCol);
                            Collections.sort(eps, (a, b) -> compararNombresNatural(a.nombre, b.nombre));
                            for (VideoLocal ep : eps) {
                                if (ep.id.equals(v.id)) break;
                                guardarEstadoVideoEnJSONUsuario(progUsuario, ep, null, true);
                            }
                        }

                        escribirJSONEnHistorialUSBAsync(v.treeUri, "resume_state.json", progRaiz.toString());
                    } else {
                        String key = "prog_" + usuario + "_" + idVideo;
                        String prevRaw = prefs.getString(key, "{\"tiempo\":0,\"visto\":false}");
                        JSONObject prevObj = new JSONObject(prevRaw);
                        if (tiempo != null) prevObj.put("tiempo", tiempo);
                        if (visto != null) prevObj.put("visto", visto);
                        prefs.edit().putString(key, prevObj.toString()).apply();
                    }

                    if (body.optBoolean("actualizarHistorial", false) || (tiempo != null && tiempo > 1) || Boolean.TRUE.equals(visto)) {
                        actualizarEntradaHistorialReciente(prefs, usuario, body);
                    }
                    return "{\"success\":true}";
                } else {
                    String usuario = query.optString("usuario", "").trim();
                    String idVideo = query.optString("rutaVideo", "").trim();
                    VideoLocal v = buscarItemMultimediaPorId(idVideo);

                    if (v != null && v.treeUriStr != null) {
                        JSONObject progRaiz = cacheProgresoPorRaiz.get(v.treeUriStr);
                        if (progRaiz != null) {
                            String claveUsr = buscarClave(progRaiz, usuario);
                            JSONObject progUsuario = claveUsr != null ? progRaiz.optJSONObject(claveUsr) : null;
                            JSONObject estado = buscarEstadoVideoEnJSONUsuario(progUsuario, v);
                            if (estado != null) return estado.toString();
                        }
                    }

                    String key = "prog_" + usuario + "_" + idVideo;
                    return prefs.getString(key, "{\"tiempo\":0,\"visto\":false}");
                }
            }
            if (endpoint.equals("/api/historial")) {
                String uReq = query.optString("usuario", "").trim();
                if (method.equals("DELETE")) {
                    String uBody = body.optString("usuario", uReq);
                    boolean borrarTodo = body.optBoolean("borrarTodo", false);
                    String rutaBorrar = body.optString("rutaVideo", "");

                    if (borrarTodo) {
                        for (Map.Entry<String, JSONObject> entry : cacheHistorialPorRaiz.entrySet()) {
                            String treeKey = entry.getKey();
                            JSONObject histRaiz = entry.getValue();
                            histRaiz.put(uBody, new JSONArray());
                            escribirJSONEnHistorialUSBAsync(Uri.parse(treeKey), "continue_watching.json", histRaiz.toString());
                        }
                        JSONObject todoHistorial = new JSONObject(prefs.getString("historial_reciente_json", "{}"));
                        todoHistorial.put(uBody, new JSONArray());
                        prefs.edit().putString("historial_reciente_json", todoHistorial.toString()).apply();
                        return "{\"success\":true}";
                    }

                    VideoLocal vl = buscarItemMultimediaPorId(rutaBorrar);

                    if (vl != null && vl.treeUri != null) {
                        JSONObject histRaiz = cacheHistorialPorRaiz.get(vl.treeUriStr);
                        if (histRaiz != null) {
                            JSONArray actual = histRaiz.optJSONArray(uBody);
                            if (actual != null) {
                                JSONArray filtrado = new JSONArray();
                                for (int i = 0; i < actual.length(); i++) {
                                    JSONObject it = actual.getJSONObject(i);
                                    if (!it.optString("rutaVideo").equals(rutaBorrar)
                                            && !it.optString("rutaRelativa").equals(vl.rutaRelativa)
                                            && !it.optString("serieNombre").equalsIgnoreCase(vl.coleccion)) {
                                        filtrado.put(it);
                                    }
                                }
                                histRaiz.put(uBody, filtrado);
                                escribirJSONEnHistorialUSBAsync(vl.treeUri, "continue_watching.json", histRaiz.toString());
                            }
                        }
                    }

                    JSONObject todoHistorial = new JSONObject(prefs.getString("historial_reciente_json", "{}"));
                    JSONArray actual = todoHistorial.optJSONArray(uBody);
                    if (actual != null) {
                        JSONArray filtrado = new JSONArray();
                        for (int i = 0; i < actual.length(); i++) {
                            if (!actual.getJSONObject(i).optString("rutaVideo").equals(rutaBorrar)) {
                                filtrado.put(actual.getJSONObject(i));
                            }
                        }
                        todoHistorial.put(uBody, filtrado);
                        prefs.edit().putString("historial_reciente_json", todoHistorial.toString()).apply();
                    }
                    return "{\"success\":true}";
                }
                return obtenerHistorialUnificadoUsuario(prefs, uReq).toString();
            }
        } catch (Exception ignored) {}
        return "{}";
    }

    private JSONObject obtenerReglaVisibilidad(JSONObject vis, String claveBuscada) {
        if (vis == null || claveBuscada == null || claveBuscada.isEmpty()) return null;
        JSONObject directo = vis.optJSONObject(claveBuscada);
        if (directo != null) return directo;
        String k = buscarClave(vis, claveBuscada);
        return k != null ? vis.optJSONObject(k) : null;
    }

    private String buscarClave(JSONObject obj, String buscado) {
        if (obj == null || buscado == null) return null;
        String limpio = buscado.trim();
        Iterator<String> keys = obj.keys();
        while (keys.hasNext()) {
            String k = keys.next();
            if (k.trim().equalsIgnoreCase(limpio)) return k;
        }
        return null;
    }

    private boolean esUsuarioHost(SharedPreferences prefs, String u) {
        if (u == null || u.trim().isEmpty()) return false;
        try {
            JSONObject usuarios = new JSONObject(prefs.getString("usuarios_json", "{}"));
            String k = buscarClave(usuarios, u);
            if (k == null) return false;
            JSONObject usr = usuarios.getJSONObject(k);
            return "host".equals(usr.optString("rol")) && !usr.optBoolean("isLocal", true);
        } catch (Exception e) { return false; }
    }

    private boolean tienePermiso(JSONObject v, String u) {
        if (v == null || u == null || u.trim().isEmpty()) return false;
        JSONArray arr = v.optJSONArray("permitidos");
        if (arr == null) return false;
        String limpio = u.trim();
        for (int i = 0; i < arr.length(); i++) {
            if (arr.optString(i).trim().equalsIgnoreCase(limpio)) return true;
        }
        return false;
    }

    private void iniciarMicroServidor() {
        if (servidorMovilActivo) return;
        servidorMovilActivo = true;

        try {
            Intent serviceIntent = new Intent(this, IntinetServerService.class);
            serviceIntent.putExtra("info", "Activo en http://" + obtenerIPTelefono() + ":" + puertoMovil);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(serviceIntent);
            } else {
                startService(serviceIntent);
            }
        } catch (Exception ignored) {}

        new Thread(() -> {
            try {
                udpServerSocket = new DatagramSocket(41234);
                byte[] buf = new byte[1024];
                while (servidorMovilActivo) {
                    DatagramPacket packet = new DatagramPacket(buf, buf.length);
                    udpServerSocket.receive(packet);
                    String msg = new String(packet.getData(), 0, packet.getLength(), StandardCharsets.UTF_8).trim();
                    if (msg.startsWith("INTINET_DISCOVER")) {
                        String[] partes = msg.split(":");
                        String buscado = partes.length > 1 ? partes[1].toLowerCase() : "";
                        if (buscado.isEmpty() || buscado.equals(nombreServidorMovil.toLowerCase())) {
                            JSONObject res = new JSONObject();
                            res.put("intinet", true);
                            res.put("localName", nombreServidorMovil.isEmpty() ? "movil" : nombreServidorMovil);
                            res.put("ip", obtenerIPTelefono());
                            res.put("port", puertoMovil);
                            byte[] out = res.toString().getBytes(StandardCharsets.UTF_8);
                            udpServerSocket.send(new DatagramPacket(out, out.length, packet.getAddress(), packet.getPort()));
                        }
                    }
                }
            } catch (Exception ignored) {}
        }).start();

        new Thread(() -> {
            try {
                httpServerSocket = new ServerSocket(puertoMovil, 128);
                while (servidorMovilActivo) {
                    Socket client = httpServerSocket.accept();
                    httpThreadPool.execute(() -> manejarClienteHTTP(client));
                }
            } catch (Exception ignored) {}
        }).start();
    }

    private void detenerMicroServidor() {
        servidorMovilActivo = false;
        try {
            Intent serviceIntent = new Intent(this, IntinetServerService.class);
            stopService(serviceIntent);
        } catch (Exception ignored) {}
        try { if (httpServerSocket != null) { httpServerSocket.close(); httpServerSocket = null; } } catch (Exception ignored) {}
        try { if (udpServerSocket != null) { udpServerSocket.close(); udpServerSocket = null; } } catch (Exception ignored) {}
    }

    private String leerLineaHTTP(InputStream in) throws Exception {
        ByteArrayOutputStream baos = new ByteArrayOutputStream(128);
        int b;
        while ((b = in.read()) != -1) {
            if (b == '\n') break;
            if (b != '\r') baos.write(b);
        }
        if (baos.size() == 0 && b == -1) return null;
        return new String(baos.toByteArray(), StandardCharsets.UTF_8);
    }

    private void manejarClienteHTTP(Socket client) {
        try {
            client.setTcpNoDelay(true);
            client.setSendBufferSize(1024 * 1024);

            BufferedInputStream in = new BufferedInputStream(client.getInputStream(), 32768);
            OutputStream out = new BufferedOutputStream(client.getOutputStream(), 65536);

            String requestLine = leerLineaHTTP(in);
            if (requestLine == null || requestLine.isEmpty()) { client.close(); return; }

            String[] tokens = requestLine.split(" ");
            String method = tokens[0];
            String fullPath = tokens.length > 1 ? tokens[1] : "/";

            String rangeHeader = null;
            long contentLengthReq = 0;
            String line;
            while ((line = leerLineaHTTP(in)) != null && !line.isEmpty()) {
                String lower = line.toLowerCase();
                if (lower.startsWith("range:")) rangeHeader = line.substring(6).trim();
                else if (lower.startsWith("content-length:")) {
                    try { contentLengthReq = Long.parseLong(line.substring(15).trim()); } catch (Exception ignored) {}
                }
            }

            if (method.equals("OPTIONS")) {
                enviarTexto(out, 200, "text/plain", "OK");
                client.close();
                return;
            }

            String cleanEndpoint = fullPath.split("\\?")[0];
            String qStr = fullPath.contains("?") ? fullPath.substring(fullPath.indexOf("?") + 1) : "";
            JSONObject qJson = new JSONObject();
            for (String param : qStr.split("&")) {
                String[] pair = param.split("=");
                if (pair.length == 2) qJson.put(pair[0], Uri.decode(pair[1]));
            }

            if (cleanEndpoint.equals("/api/transferencias/subir") && method.equals("POST")) {
                String nombreRecibido = sanitizarNombreArchivo(qJson.optString("nombre", "archivo_" + System.currentTimeMillis()));
                String usuarioSubida = qJson.optString("usuario", "").trim();
                File destino = new File(obtenerDirectorioTransferencias(), nombreRecibido);
                try (FileOutputStream fos = new FileOutputStream(destino)) {
                    byte[] buf = new byte[131072];
                    long restantes = contentLengthReq;
                    while (restantes > 0) {
                        int leer = (int) Math.min(buf.length, restantes);
                        int leidos = in.read(buf, 0, leer);
                        if (leidos == -1) break;
                        fos.write(buf, 0, leidos);
                        restantes -= leidos;
                    }
                    fos.flush();
                }
                registrarPropietarioTransferencia(nombreRecibido, usuarioSubida);
                actualizarVersionCatalogo();
                enviarTexto(out, 200, "application/json", "{\"success\":true}");
                client.close();
                return;
            }

            if (cleanEndpoint.equals("/api/transferencias/descargar")) {
                String nombreDescarga = sanitizarNombreArchivo(qJson.optString("nombre", ""));
                File archivo = new File(obtenerDirectorioTransferencias(), nombreDescarga);
                if (archivo.exists() && archivo.isFile()) {
                    enviarArchivoDescarga(archivo, out);
                } else {
                    enviarTexto(out, 404, "text/plain", "Archivo no encontrado");
                }
                client.close();
                return;
            }

            if (cleanEndpoint.equals("/api/manga/pagina")) {
                String idManga = qJson.optString("ruta", "");
                int pageIndex = qJson.optInt("index", 0);
                VideoLocal item = buscarItemMultimediaPorId(idManga);
                String mimePag = "image/jpeg";
                if (item != null && item.nombre != null && !item.nombre.toLowerCase().endsWith(".pdf")) {
                    List<File> paginas = obtenerPaginasCBZExtraidas(item);
                    if (pageIndex >= 0 && pageIndex < paginas.size()) {
                        mimePag = obtenerMimeDeEntradaCBZ(paginas.get(pageIndex).getName());
                    }
                }
                byte[] bytes = item != null ? extraerBytesPaginaCBZ(item, pageIndex) : null;
                if (bytes != null) {
                    String headers = "HTTP/1.1 200 OK\r\nContent-Type: " + mimePag + "\r\nCache-Control: max-age=86400\r\nContent-Length: " + bytes.length + "\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n";
                    out.write(headers.getBytes(StandardCharsets.UTF_8));
                    out.write(bytes);
                    out.flush();
                } else {
                    enviarTexto(out, 404, "text/plain", "Página no encontrada");
                }
                client.close();
                return;
            }

            String bodyPayload = "";
            if (contentLengthReq > 0 && contentLengthReq < 5 * 1024 * 1024) {
                ByteArrayOutputStream bodyBaos = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                long restantes = contentLengthReq;
                while (restantes > 0) {
                    int leer = (int) Math.min(buf.length, restantes);
                    int r = in.read(buf, 0, leer);
                    if (r == -1) break;
                    bodyBaos.write(buf, 0, r);
                    restantes -= r;
                }
                bodyPayload = new String(bodyBaos.toByteArray(), StandardCharsets.UTF_8);
            }

            if (cleanEndpoint.equals("/api/ping")) {
                JSONObject ping = new JSONObject();
                ping.put("intinet", true);
                ping.put("localName", nombreServidorMovil);
                ping.put("port", puertoMovil);
                ping.put("ip", obtenerIPTelefono());
                ping.put("catalogVersion", catalogVersion);
                enviarTexto(out, 200, "application/json", ping.toString());
            } else if (cleanEndpoint.equals("/api/media")) {
                String claveRuta = qJson.optString("ruta");
                Uri coverUri = mapaPortadasPorColeccion.get(claveRuta);
                String mimeUsar = "image/jpeg";
                long sizeKnown = 0;
                if (coverUri == null) {
                    VideoLocal itemF = buscarItemMultimediaPorId(claveRuta);
                    if (itemF != null) {
                        coverUri = itemF.uri;
                        mimeUsar = itemF.mime != null ? itemF.mime : "image/jpeg";
                        sizeKnown = itemF.tamano;
                    }
                }
                if (coverUri != null) enviarUriBinarioConRangos(coverUri, mimeUsar, sizeKnown, rangeHeader, out);
                else enviarTexto(out, 404, "text/plain", "Archivo no encontrado");
            } else if (cleanEndpoint.equals("/api/miniatura")) {
                String idBuscado = qJson.optString("ruta");
                VideoLocal v = buscarItemMultimediaPorId(idBuscado);
                if (v != null) enviarMiniaturaNativa(v, out);
                else enviarTexto(out, 404, "text/plain", "No encontrado");
            } else if (cleanEndpoint.equals("/api/stream")) {
                VideoLocal v = mapaVideosPorId.get(qJson.optString("ruta"));
                if (v != null) transmitirVideo(v, rangeHeader, out);
                else enviarTexto(out, 404, "text/plain", "No encontrado");
            } else if (cleanEndpoint.startsWith("/api/")) {
                String respuesta = procesarPeticionJSON(cleanEndpoint, method, bodyPayload, qJson.toString());
                enviarTexto(out, 200, "application/json", respuesta);
            } else {
                servirAssetUI(cleanEndpoint, out);
            }
            client.close();
        } catch (Exception ignored) {
            try { client.close(); } catch (Exception e) {}
        }
    }

    private void enviarArchivoDescarga(File archivo, OutputStream out) throws Exception {
        long len = archivo.length();
        String nombreCodificado = Uri.encode(archivo.getName());
        String headers = "HTTP/1.1 200 OK\r\n" +
                "Content-Type: application/octet-stream\r\n" +
                "Content-Disposition: attachment; filename=\"" + archivo.getName().replace("\"", "") + "\"; filename*=UTF-8''" + nombreCodificado + "\r\n" +
                "Content-Length: " + len + "\r\n" +
                "Access-Control-Allow-Origin: *\r\n" +
                "Connection: close\r\n\r\n";
        out.write(headers.getBytes(StandardCharsets.UTF_8));
        try (FileInputStream fis = new FileInputStream(archivo)) {
            byte[] buf = new byte[131072];
            int r;
            while ((r = fis.read(buf)) != -1) {
                out.write(buf, 0, r);
            }
            out.flush();
        }
    }

    private void enviarUriBinarioConRangos(Uri fileUri, String mimeType, long sizeHint, String rangeHeader, OutputStream out) throws Exception {
        ParcelFileDescriptor pfd = null;
        try {
            pfd = getContentResolver().openFileDescriptor(fileUri, "r");
        } catch (Exception ignored) {}

        long fileSize = sizeHint;
        if (pfd != null && pfd.getStatSize() > 0) {
            fileSize = pfd.getStatSize();
        }

        if (pfd != null && fileSize > 0) {
            long start = 0;
            long end = fileSize - 1;
            boolean isPartial = false;

            if (rangeHeader != null && rangeHeader.startsWith("bytes=")) {
                isPartial = true;
                String[] parts = rangeHeader.substring(6).split("-");
                try {
                    start = Long.parseLong(parts[0].trim());
                    if (parts.length > 1 && !parts[1].trim().isEmpty()) {
                        end = Long.parseLong(parts[1].trim());
                    }
                } catch (Exception ignored) {}
                if (end >= fileSize) end = fileSize - 1;
                if (start > end) start = 0;
            }

            long contentLength = end - start + 1;
            StringBuilder headers = new StringBuilder(256);
            headers.append(isPartial ? "HTTP/1.1 206 Partial Content\r\n" : "HTTP/1.1 200 OK\r\n");
            headers.append("Content-Type: ").append(mimeType).append("\r\n");
            headers.append("Accept-Ranges: bytes\r\n");
            headers.append("Access-Control-Allow-Origin: *\r\n");
            headers.append("Access-Control-Expose-Headers: Accept-Ranges, Content-Range, Content-Length\r\n");
            headers.append("Cache-Control: max-age=3600\r\n");
            headers.append("Content-Length: ").append(contentLength).append("\r\n");
            if (isPartial) {
                headers.append("Content-Range: bytes ").append(start).append("-").append(end).append("/").append(fileSize).append("\r\n");
            }
            headers.append("Connection: close\r\n\r\n");
            out.write(headers.toString().getBytes(StandardCharsets.UTF_8));

            try (FileInputStream fis = new FileInputStream(pfd.getFileDescriptor());
                 FileChannel channel = fis.getChannel()) {
                channel.position(start);
                byte[] buffer = new byte[131072];
                ByteBuffer byteBuffer = ByteBuffer.wrap(buffer);
                long remaining = contentLength;
                while (remaining > 0) {
                    byteBuffer.clear();
                    if (remaining < buffer.length) byteBuffer.limit((int) remaining);
                    int r = channel.read(byteBuffer);
                    if (r == -1) break;
                    out.write(buffer, 0, r);
                    remaining -= r;
                }
                out.flush();
                return;
            } finally {
                try { pfd.close(); } catch (Exception ignored) {}
            }
        }

        if (pfd != null) {
            try { pfd.close(); } catch (Exception ignored) {}
        }

        try (InputStream is = abrirStreamDocumento(fileUri)) {
            if (is == null) { enviarTexto(out, 404, "text/plain", "No encontrado"); return; }
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] data = new byte[65536];
            int nRead;
            while ((nRead = is.read(data, 0, data.length)) != -1) buffer.write(data, 0, nRead);
            byte[] bytes = buffer.toByteArray();
            String headers = "HTTP/1.1 200 OK\r\nContent-Type: " + mimeType + "\r\nAccept-Ranges: bytes\r\nCache-Control: max-age=3600\r\nContent-Length: " + bytes.length + "\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n";
            out.write(headers.getBytes(StandardCharsets.UTF_8));
            out.write(bytes);
            out.flush();
        }
    }

    private void servirAssetUI(String cleanPath, OutputStream out) throws Exception {
        if (cleanPath.equals("/") || cleanPath.isEmpty()) cleanPath = "/index.html";
        String assetPath = "public" + cleanPath;
        String mime = "text/html";
        if (cleanPath.endsWith(".css")) mime = "text/css";
        else if (cleanPath.endsWith(".js")) mime = "application/javascript";
        else if (cleanPath.endsWith(".png")) mime = "image/png";

        try (InputStream is = getAssets().open(assetPath)) {
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] data = new byte[16384];
            int nRead;
            while ((nRead = is.read(data, 0, data.length)) != -1) buffer.write(data, 0, nRead);
            byte[] bytes = buffer.toByteArray();
            String headers = "HTTP/1.1 200 OK\r\nContent-Type: " + mime + "; charset=utf-8\r\nContent-Length: " + bytes.length + "\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n";
            out.write(headers.getBytes(StandardCharsets.UTF_8));
            out.write(bytes);
            out.flush();
        } catch (Exception e) {
            enviarTexto(out, 404, "text/plain", "No encontrado");
        }
    }

    private byte[] extraerBytesMiniatura(VideoLocal item) {
        byte[] enRam = cacheMiniaturasRAM.get(item.id);
        if (enRam != null) return enRam;

        if (item.esManga) {
            byte[] primeraPag = extraerBytesPaginaCBZ(item, 0);
            if (primeraPag != null) {
                cacheMiniaturasRAM.put(item.id, primeraPag);
                return primeraPag;
            }
            return null;
        }

        if (item.esFoto) {
            try {
                BitmapFactory.Options optsBounds = new BitmapFactory.Options();
                optsBounds.inJustDecodeBounds = true;
                try (InputStream is1 = abrirStreamDocumento(item.uri)) {
                    BitmapFactory.decodeStream(is1, null, optsBounds);
                }
                int sampleSize = 1;
                while (optsBounds.outWidth / sampleSize > 480 || optsBounds.outHeight / sampleSize > 480) {
                    sampleSize *= 2;
                }
                BitmapFactory.Options optsDecode = new BitmapFactory.Options();
                optsDecode.inSampleSize = sampleSize;
                try (InputStream is2 = abrirStreamDocumento(item.uri)) {
                    Bitmap bmp = BitmapFactory.decodeStream(is2, null, optsDecode);
                    if (bmp != null) {
                        ByteArrayOutputStream baos = new ByteArrayOutputStream();
                        bmp.compress(Bitmap.CompressFormat.JPEG, 72, baos);
                        byte[] bytes = baos.toByteArray();
                        cacheMiniaturasRAM.put(item.id, bytes);
                        return bytes;
                    }
                }
            } catch (Exception ignored) {}
            return null;
        }

        String nombreArchivoThumb = item.id + ".jpg";
        Uri thumbUri = mapaMiniaturasDisco.get(nombreArchivoThumb);
        if (thumbUri != null) {
            try (InputStream is = abrirStreamDocumento(thumbUri)) {
                if (is != null) {
                    ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                    byte[] data = new byte[16384];
                    int nRead;
                    while ((nRead = is.read(data, 0, data.length)) != -1) buffer.write(data, 0, nRead);
                    byte[] bytes = buffer.toByteArray();
                    if (bytes.length > 0) {
                        cacheMiniaturasRAM.put(item.id, bytes);
                        return bytes;
                    }
                }
            } catch (Exception ignored) {}
        }

        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        try {
            retriever.setDataSource(this, item.uri);
            Bitmap bmp = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                bmp = retriever.getScaledFrameAtTime(5000000, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 320, 180);
            }
            if (bmp == null) {
                Bitmap rawBmp = retriever.getFrameAtTime(5000000, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                if (rawBmp != null) {
                    bmp = Bitmap.createScaledBitmap(rawBmp, 320, 180, true);
                }
            }
            if (bmp != null) {
                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                bmp.compress(Bitmap.CompressFormat.JPEG, 70, baos);
                byte[] bytes = baos.toByteArray();
                cacheMiniaturasRAM.put(item.id, bytes);
                guardarMiniaturaEnDiscoAsync(item, nombreArchivoThumb, bytes);
                return bytes;
            }
        } catch (Exception ignored) {
        } finally {
            try { retriever.release(); } catch (Exception ignored) {}
        }
        return null;
    }

    private void guardarMiniaturaEnDiscoAsync(VideoLocal video, String fileName, byte[] bytes) {
        httpThreadPool.execute(() -> {
            try {
                if (video.treeUri == null) return;
                String rootDocId = DocumentsContract.getTreeDocumentId(video.treeUri);
                Uri rootDocUri = DocumentsContract.buildDocumentUriUsingTree(video.treeUri, rootDocId);
                String datosId = buscarOCrearSubcarpeta(video.treeUri, rootDocId, rootDocUri, ".datos");
                if (datosId == null) return;
                Uri datosUri = DocumentsContract.buildDocumentUriUsingTree(video.treeUri, datosId);
                String miniId = buscarOCrearSubcarpeta(video.treeUri, datosId, datosUri, ".miniaturas");
                if (miniId == null) return;
                Uri miniUri = DocumentsContract.buildDocumentUriUsingTree(video.treeUri, miniId);
                Uri nuevoThumb = DocumentsContract.createDocument(getContentResolver(), miniUri, "image/jpeg", fileName);
                if (nuevoThumb != null) {
                    try (OutputStream out = getContentResolver().openOutputStream(nuevoThumb)) {
                        if (out != null) {
                            out.write(bytes);
                            out.flush();
                            mapaMiniaturasDisco.put(fileName, nuevoThumb);
                        }
                    }
                }
            } catch (Exception ignored) {}
        });
    }

    private void enviarMiniaturaNativa(VideoLocal video, OutputStream out) throws Exception {
        byte[] bytes = extraerBytesMiniatura(video);
        if (bytes != null) {
            String headers = "HTTP/1.1 200 OK\r\nContent-Type: image/jpeg\r\nCache-Control: max-age=86400\r\nContent-Length: " + bytes.length + "\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n";
            out.write(headers.getBytes(StandardCharsets.UTF_8));
            out.write(bytes);
            out.flush();
        } else {
            enviarTexto(out, 404, "text/plain", "Error");
        }
    }

    private void enviarTexto(OutputStream out, int codigo, String contentType, String body) throws Exception {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        String status = (codigo == 200) ? "200 OK" : "404 Not Found";
        String headers = "HTTP/1.1 " + status + "\r\nContent-Type: " + contentType + "; charset=utf-8\r\nContent-Length: " + bytes.length + "\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, DELETE, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type, Range, X-File-Name\r\nConnection: close\r\n\r\n";
        out.write(headers.getBytes(StandardCharsets.UTF_8));
        out.write(bytes);
        out.flush();
    }

    private void transmitirVideo(VideoLocal video, String rangeHeader, OutputStream out) throws Exception {
        ParcelFileDescriptor pfd = null;
        try {
            pfd = getContentResolver().openFileDescriptor(video.uri, "r");
        } catch (Exception ignored) {}

        long fileSize = video.tamano;
        if (pfd != null && pfd.getStatSize() > 0) {
            fileSize = pfd.getStatSize();
        }

        long start = 0;
        long end = fileSize > 0 ? fileSize - 1 : 0;
        boolean isPartial = false;

        if (rangeHeader != null && rangeHeader.startsWith("bytes=") && fileSize > 0) {
            isPartial = true;
            String[] parts = rangeHeader.substring(6).split("-");
            try {
                start = Long.parseLong(parts[0].trim());
                if (parts.length > 1 && !parts[1].trim().isEmpty()) {
                    end = Long.parseLong(parts[1].trim());
                }
            } catch (Exception ignored) {}
            if (end >= fileSize) end = fileSize - 1;
            if (start > end) start = 0;
        }

        long contentLength = (fileSize > 0) ? (end - start + 1) : -1;

        StringBuilder headers = new StringBuilder(256);
        headers.append(isPartial ? "HTTP/1.1 206 Partial Content\r\n" : "HTTP/1.1 200 OK\r\n");
        headers.append("Content-Type: ").append(video.mime).append("\r\n");
        headers.append("Accept-Ranges: bytes\r\n");
        headers.append("Access-Control-Allow-Origin: *\r\n");
        headers.append("Cache-Control: no-transform\r\n");
        if (fileSize > 0) {
            headers.append("Content-Length: ").append(contentLength).append("\r\n");
            if (isPartial) {
                headers.append("Content-Range: bytes ").append(start).append("-").append(end).append("/").append(fileSize).append("\r\n");
            }
        }
        headers.append("Connection: close\r\n\r\n");
        out.write(headers.toString().getBytes(StandardCharsets.UTF_8));
        out.flush();

        if (pfd != null) {
            try (FileInputStream fis = new FileInputStream(pfd.getFileDescriptor());
                 FileChannel channel = fis.getChannel()) {
                channel.position(start);
                byte[] buffer = new byte[262144];
                ByteBuffer byteBuffer = ByteBuffer.wrap(buffer);
                long remaining = contentLength;

                while (remaining != 0) {
                    byteBuffer.clear();
                    if (remaining > 0 && remaining < buffer.length) {
                        byteBuffer.limit((int) remaining);
                    }
                    int read = channel.read(byteBuffer);
                    if (read == -1) break;
                    out.write(buffer, 0, read);
                    if (remaining > 0) {
                        remaining -= read;
                    }
                }
                out.flush();
                return;
            } finally {
                try { pfd.close(); } catch (Exception ignored) {}
            }
        }

        try (InputStream is = getContentResolver().openInputStream(video.uri)) {
            if (is == null) return;
            long toSkip = start;
            while (toSkip > 0) {
                long skipped = is.skip(toSkip);
                if (skipped <= 0) break;
                toSkip -= skipped;
            }
            byte[] buffer = new byte[262144];
            long remaining = contentLength;
            int read;
            while ((read = is.read(buffer, 0, (remaining > 0 && remaining < buffer.length) ? (int) remaining : buffer.length)) != -1) {
                out.write(buffer, 0, read);
                if (remaining > 0) {
                    remaining -= read;
                    if (remaining <= 0) break;
                }
            }
            out.flush();
        }
    }

    public class RadarNativo {
        @JavascriptInterface
        public String apiCall(String endpoint, String method, String bodyStr, String queryStr) {
            return procesarPeticionJSON(endpoint, method, bodyStr, queryStr);
        }

        @JavascriptInterface
        public void seleccionarCarpetaAndroid() {
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                intent.addFlags(
                    Intent.FLAG_GRANT_READ_URI_PERMISSION
                    | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                    | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                    | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
                );
                startActivityForResult(intent, PICK_FOLDER_REQUEST);
            });
        }

        @JavascriptInterface
        public void seleccionarPortadaAndroid(String nombreColeccion) {
            coleccionPendientePortada = nombreColeccion;
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("image/*");
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                startActivityForResult(intent, PICK_COVER_REQUEST);
            });
        }

        @JavascriptInterface
        public void seleccionarArchivosTransferenciaAndroid(String usuarioActual, String urlRemota) {
            usuarioPendienteTransferencia = usuarioActual != null ? usuarioActual.trim() : "";
            urlServidorPendienteTransferencia = urlRemota != null ? urlRemota.trim() : "";
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivityForResult(intent, PICK_TRANSFER_FILES_REQUEST);
            });
        }

        @JavascriptInterface
        public String obtenerUrlBaseServidorInterno() {
            int p = servidorMovilActivo ? puertoMovil : puertoInternoStream;
            return "http://127.0.0.1:" + p;
        }

        @JavascriptInterface
        public String obtenerUrlStreamLocal(String idVideo) {
            int p = servidorMovilActivo ? puertoMovil : puertoInternoStream;
            return "http://127.0.0.1:" + p + "/api/stream?ruta=" + Uri.encode(idVideo);
        }

        @JavascriptInterface
        public String obtenerUrlMediaLocal(String clavePortada) {
            int p = servidorMovilActivo ? puertoMovil : puertoInternoStream;
            return "http://127.0.0.1:" + p + "/api/media?ruta=" + Uri.encode(clavePortada) + "&v=" + catalogVersion;
        }

        @JavascriptInterface
        public String obtenerUrlMiniaturaLocal(String idVideo) {
            int p = servidorMovilActivo ? puertoMovil : puertoInternoStream;
            return "http://127.0.0.1:" + p + "/api/miniatura?ruta=" + Uri.encode(idVideo);
        }

        @JavascriptInterface
        public String buscarUDP(String nombreFiltro) {
            DatagramSocket socket = null;
            JSONArray lista = new JSONArray();
            try {
                socket = new DatagramSocket();
                socket.setBroadcast(true);
                socket.setSoTimeout(1100);

                String msg = "INTINET_DISCOVER:" + (nombreFiltro != null ? nombreFiltro.trim().toLowerCase() : "");
                byte[] sendData = msg.getBytes(StandardCharsets.UTF_8);

                DatagramPacket sendPacket = new DatagramPacket(sendData, sendData.length, InetAddress.getByName("255.255.255.255"), 41234);
                socket.send(sendPacket);

                byte[] recvBuf = new byte[1024];
                long inicio = System.currentTimeMillis();
                while (System.currentTimeMillis() - inicio < 1100) {
                    DatagramPacket receivePacket = new DatagramPacket(recvBuf, recvBuf.length);
                    socket.receive(receivePacket);
                    String raw = new String(receivePacket.getData(), 0, receivePacket.getLength(), StandardCharsets.UTF_8);
                    JSONObject obj = new JSONObject(raw);
                    if (obj.optBoolean("intinet")) {
                        obj.put("url", "http://" + obj.optString("ip") + ":" + obj.optInt("port"));
                        lista.put(obj);
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (socket != null) socket.close();
            }
            return lista.toString();
        }
    }
}