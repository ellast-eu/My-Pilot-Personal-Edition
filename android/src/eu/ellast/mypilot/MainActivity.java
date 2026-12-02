// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Stella Caltagirone — My Pilot Personal Edition
package eu.ellast.mypilot;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.database.Cursor;
import android.database.CursorWindow;
import android.database.sqlite.SQLiteCursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteStatement;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.KeyEvent;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;

/**
 * My Pilot Personal Edition pour Android : l'application complète, comme sur l'ordinateur.
 *
 * L'interface (pilotage, aide, Cristallisoir) est embarquée dans l'APK et servie sous
 * https://mypilot.app/ — un domaine qui n'existe pas sur le réseau : rien n'en sort.
 * Le serveur local de l'application de bureau est remplacé par web/serveur-local.js, qui
 * exécute dans la page le code du serveur (db.js, sync.js, fusion.js). Cette activité lui
 * fournit ce que la page ne sait pas faire seule :
 *  - MPSql : la base SQLite du téléphone (appels synchrones, requêtes complètes) ;
 *  - MPNet : le réseau pour la synchronisation avec votre serveur (sans restriction CORS) ;
 *  - MyPilotAndroid : l'enregistrement des exports, là où Android le propose.
 * Elle gère aussi les imports (sélecteur de fichiers), le bouton Retour et les liens extérieurs.
 */
public class MainActivity extends Activity {

    static final String HOTE = "mypilot.app";
    static final String ORIGINE = "https://" + HOTE;
    private static final int DEMANDE_FICHIER = 1;
    private static final int DEMANDE_ENREGISTRER = 2;
    private static final int DEMANDE_NOTIFICATIONS = 3;
    private static final String PERMISSION_NOTIF = "android.permission.POST_NOTIFICATIONS";   // Android 13 (API 33)
    private static final String CANAL = "nouveautes";
    private static final String EXTRA_NOTIF = "mp_notif";

    private WebView vue;
    private SQLiteDatabase base;
    private volatile String hotePage = "";
    private ValueCallback<Uri[]> rappelFichier;
    private byte[] aEnregistrer;

    @Override
    protected void onCreate(Bundle etat) {
        super.onCreate(etat);
        base = SQLiteDatabase.openOrCreateDatabase(getDatabasePath("mypilot.db").getPath(), null);
        base.enableWriteAheadLogging();

        vue = new WebView(this);
        FrameLayout cadre = new FrameLayout(this);
        cadre.addView(vue, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(cadre);
        configurer();
        if (etat != null) vue.restoreState(etat);
        else vue.loadUrl(ORIGINE + "/pilot/");
        notificationTouchee(getIntent());
    }

    private void configurer() {
        WebSettings r = vue.getSettings();
        r.setJavaScriptEnabled(true);
        r.setDomStorageEnabled(true);
        r.setDatabaseEnabled(true);
        r.setSupportMultipleWindows(false);
        r.setAllowFileAccess(false);
        r.setAllowContentAccess(false);
        r.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        r.setUserAgentString(r.getUserAgentString() + " MyPilotAndroid/" + versionApp());

        vue.addJavascriptInterface(new PontSql(), "MPSql");
        vue.addJavascriptInterface(new PontReseau(), "MPNet");
        vue.addJavascriptInterface(new PontFichiers(), "MyPilotAndroid");
        vue.addJavascriptInterface(new PontNotifications(), "MPNotif");

        vue.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest demande) {
                Uri u = demande.getUrl();
                if (!HOTE.equalsIgnoreCase(u.getHost())) return null;          // le reste du web : réseau normal
                return servir(u.getPath());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, String url) {
                Uri u = Uri.parse(url);
                if (HOTE.equalsIgnoreCase(u.getHost())) return false;
                ouvrirAilleurs(u);
                return true;
            }

            @Override
            public void onPageStarted(WebView v, String url, android.graphics.Bitmap icone) { hotePage = hoteDe(url); }

            @Override
            public void onPageFinished(WebView v, String url) {
                hotePage = hoteDe(url);
                if (HOTE.equalsIgnoreCase(hotePage)) v.evaluateJavascript(SCRIPT_TELECHARGEMENTS, null);
            }
        });

        vue.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> rappel, FileChooserParams params) {
                if (rappelFichier != null) rappelFichier.onReceiveValue(null);
                rappelFichier = rappel;
                Intent choix = new Intent(Intent.ACTION_GET_CONTENT);
                choix.addCategory(Intent.CATEGORY_OPENABLE);
                choix.setType("*/*");
                try {
                    startActivityForResult(Intent.createChooser(choix, "Choisir un fichier"), DEMANDE_FICHIER);
                } catch (ActivityNotFoundException e) {
                    rappelFichier = null;
                    Toast.makeText(MainActivity.this, "Aucune application pour choisir un fichier", Toast.LENGTH_LONG).show();
                    return false;
                }
                return true;
            }
        });
    }

    /* ---------- interface embarquée (assets/web) ---------- */

    private static final Map<String, String> TYPES = new HashMap<String, String>();
    static {
        TYPES.put("html", "text/html"); TYPES.put("js", "text/javascript"); TYPES.put("mjs", "text/javascript");
        TYPES.put("css", "text/css"); TYPES.put("json", "application/json"); TYPES.put("svg", "image/svg+xml");
        TYPES.put("png", "image/png"); TYPES.put("ico", "image/x-icon"); TYPES.put("woff2", "font/woff2"); TYPES.put("woff", "font/woff");
        TYPES.put("webmanifest", "application/manifest+json"); TYPES.put("txt", "text/plain"); TYPES.put("md", "text/markdown");
    }

    /** Fichier de l'interface ; pour une page HTML, avec les scripts du serveur local en tête. */
    private WebResourceResponse servir(String chemin) {
        if (chemin == null || chemin.isEmpty() || chemin.equals("/")) chemin = "/pilot/";
        if (chemin.contains("..")) return introuvable();
        if (chemin.startsWith("/api/")) return json(404, "{\"error\":\"not_found\",\"message\":\"API servie par le serveur local\"}");
        String fichier = "web" + (chemin.endsWith("/") ? chemin + "index.html" : chemin);
        byte[] octets;
        try (InputStream in = getAssets().open(fichier)) { octets = lireTout(in); }
        catch (IOException e) {
            // « /pilot » sans barre finale : c'est un dossier
            try (InputStream in = getAssets().open(fichier + "/index.html")) { octets = lireTout(in); fichier = fichier + "/index.html"; }
            catch (IOException e2) { return introuvable(); }
        }
        String ext = fichier.substring(fichier.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        String type = TYPES.get(ext);
        if (type == null) type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        if (type == null) type = "application/octet-stream";
        if (ext.equals("html")) octets = injecter(new String(octets, StandardCharsets.UTF_8)).getBytes(StandardCharsets.UTF_8);
        WebResourceResponse r = new WebResourceResponse(type, type.startsWith("text/") || type.endsWith("json") || type.endsWith("javascript") ? "utf-8" : null,
            new ByteArrayInputStream(octets));
        Map<String, String> h = new HashMap<String, String>();
        h.put("Cache-Control", "no-cache");
        r.setResponseHeaders(h);
        return r;
    }

    /** Scripts du serveur local, avant tout autre script de la page. */
    private String injecter(String html) {
        String tete = "<script>window.MP_VERSION=" + JSONObject.quote(versionApp()) + ";</script>"
            + "<script src=\"/android/shim.js\"></script>"
            + "<script type=\"module\" src=\"/android/serveur-local.js\"></script>";
        int i = html.toLowerCase(Locale.ROOT).indexOf("<head>");
        if (i < 0) return tete + html;
        return html.substring(0, i + 6) + tete + html.substring(i + 6);
    }

    private static WebResourceResponse introuvable() {
        WebResourceResponse r = new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream("introuvable".getBytes(StandardCharsets.UTF_8)));
        r.setStatusCodeAndReasonPhrase(404, "Not Found");
        return r;
    }

    private static WebResourceResponse json(int status, String corps) {
        WebResourceResponse r = new WebResourceResponse("application/json", "utf-8", new ByteArrayInputStream(corps.getBytes(StandardCharsets.UTF_8)));
        r.setStatusCodeAndReasonPhrase(status, status == 404 ? "Not Found" : "Error");
        return r;
    }

    private static byte[] lireTout(InputStream in) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        byte[] t = new byte[16384];
        int n;
        while ((n = in.read(t)) > 0) o.write(t, 0, n);
        return o.toByteArray();
    }

    /* ---------- MPSql : la base du téléphone ---------- */

    /**
     * Appelé de façon synchrone par web/plateforme.js, toujours depuis le même fil (celui du pont
     * JavaScript) : les transactions BEGIN / COMMIT / ROLLBACK de db.js restent cohérentes.
     * Les requêtes arrivent complètes (valeurs déjà écrites en littéraux SQL).
     */
    private class PontSql {
        @JavascriptInterface
        public String exec(String sql) {
            try { base.execSQL(sql); return "{}"; }
            catch (Exception e) { return erreur(e); }
        }

        @JavascriptInterface
        public String query(String sql) {
            Cursor c = null;
            try {
                c = base.rawQuery(sql, null);
                agrandirFenetre(c);
                JSONArray lignes = new JSONArray();
                String[] noms = c.getColumnNames();
                while (c.moveToNext()) {
                    JSONObject o = new JSONObject();
                    for (int i = 0; i < noms.length; i++) {
                        switch (c.getType(i)) {
                            case Cursor.FIELD_TYPE_NULL: o.put(noms[i], JSONObject.NULL); break;
                            case Cursor.FIELD_TYPE_INTEGER: o.put(noms[i], c.getLong(i)); break;
                            case Cursor.FIELD_TYPE_FLOAT: o.put(noms[i], c.getDouble(i)); break;
                            case Cursor.FIELD_TYPE_BLOB: o.put(noms[i], Base64.encodeToString(c.getBlob(i), Base64.NO_WRAP)); break;
                            default: o.put(noms[i], c.getString(i));
                        }
                    }
                    lignes.put(o);
                }
                return new JSONObject().put("lignes", lignes).toString();
            } catch (Exception e) {
                return erreur(e);
            } finally {
                if (c != null) c.close();
            }
        }

        @JavascriptInterface
        public String run(String sql) {
            SQLiteStatement st = null;
            try {
                st = base.compileStatement(sql);
                String debut = sql.trim().toUpperCase(Locale.ROOT);
                long id = 0;
                int changes = 0;
                if (debut.startsWith("INSERT") || debut.startsWith("REPLACE")) { id = st.executeInsert(); changes = id >= 0 ? 1 : 0; }
                else if (debut.startsWith("UPDATE") || debut.startsWith("DELETE")) changes = st.executeUpdateDelete();
                else st.execute();
                return new JSONObject().put("changes", changes).put("lastInsertRowid", id).toString();
            } catch (Exception e) {
                return erreur(e);
            } finally {
                if (st != null) st.close();
            }
        }

        private String erreur(Exception e) {
            String m = e.getMessage() == null ? e.toString() : e.getMessage();
            try { return new JSONObject().put("erreur", m).toString(); }
            catch (Exception x) { return "{\"erreur\":\"SQLite\"}"; }
        }
    }

    /** Lignes de plus de 2 Mo (document entier gardé comme version de référence) : fenêtre de 64 Mo, Android 9+. */
    private static void agrandirFenetre(Cursor c) {
        if (Build.VERSION.SDK_INT < 28 || !(c instanceof SQLiteCursor)) return;
        try {
            CursorWindow f = CursorWindow.class.getConstructor(String.class, long.class).newInstance("mypilot", 64L * 1024 * 1024);
            ((SQLiteCursor) c).setWindow(f);
        } catch (Exception ignore) { /* fenêtre par défaut */ }
    }

    /* ---------- MPNet : réseau pour la synchronisation ---------- */

    /** Appelé par web/shim.js pour …/api/sync ; la réponse revient par window.__mpNetRetour. */
    private class PontReseau {
        @JavascriptInterface
        public void requete(final int id, final String methode, final String adresse, final String entetes, final String corps) {
            new Thread(new Runnable() {
                public void run() {
                    int status = 0;
                    String type = "", texte = "", finale = adresse, erreur = null;
                    HttpURLConnection c = null;
                    try {
                        URL u = new URL(adresse);
                        if (!"https".equalsIgnoreCase(u.getProtocol())) throw new IOException("adresse en https:// attendue");
                        c = (HttpURLConnection) u.openConnection();
                        c.setConnectTimeout(15000);
                        c.setReadTimeout(adresse.contains("/api/claude") ? 360000 : 60000);   // une réponse de Claude peut être longue
                        c.setRequestMethod(methode);
                        c.setInstanceFollowRedirects(true);
                        JSONObject h = new JSONObject(entetes == null || entetes.isEmpty() ? "{}" : entetes);
                        for (Iterator<String> k = h.keys(); k.hasNext(); ) { String n = k.next(); c.setRequestProperty(n, h.optString(n)); }
                        c.setRequestProperty("User-Agent", "MyPilotAndroid/" + versionApp());
                        if (corps != null && !corps.isEmpty() && !"GET".equals(methode)) {
                            byte[] b = corps.getBytes(StandardCharsets.UTF_8);
                            c.setDoOutput(true);
                            c.setFixedLengthStreamingMode(b.length);
                            try (OutputStream o = c.getOutputStream()) { o.write(b); }
                        }
                        status = c.getResponseCode();
                        type = c.getContentType() == null ? "" : c.getContentType();
                        finale = c.getURL().toString();
                        InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                        if (in != null) try (InputStream i2 = in) { texte = new String(lireTout(i2), StandardCharsets.UTF_8); }
                    } catch (Exception e) {
                        erreur = e.getMessage() == null ? e.toString() : e.getMessage();
                    } finally {
                        if (c != null) c.disconnect();
                    }
                    final String js = "window.__mpNetRetour(" + id + "," + status + "," + JSONObject.quote(type) + "," + JSONObject.quote(texte)
                        + "," + JSONObject.quote(finale) + "," + (erreur == null ? "null" : JSONObject.quote(erreur)) + ")";
                    vue.post(new Runnable() { public void run() { vue.evaluateJavascript(js, null); } });
                }
            }, "mypilot-reseau").start();
        }

        @JavascriptInterface
        public void brute(int id, String methode, String adresse, String entetes, String corps, boolean reseauLocal, int maxOctets, int delai) {
            if (!HOTE.equalsIgnoreCase(hotePage)) return;
            MainActivity.this.brute(id, methode, adresse, entetes, corps, reseauLocal, maxOctets, delai);
        }
    }

    /* ---------- veilles : requêtes vers le web, réseau local refusé ---------- */

    /**
     * Pour plateforme.js (requeteHttp) : une requête, sans suivre les redirections (veilles.js les suit
     * et fait revérifier chaque adresse). Les adresses réellement résolues sont vérifiées ici :
     * réseau local, machine elle-même et adresses réservées refusés, sauf reseauLocal.
     * Réponse par window.__mpBrutRetour(id, status, location, texte, code, message).
     */
    void brute(final int id, final String methode, final String adresse, final String entetes, final String corps,
               final boolean reseauLocal, final int maxOctets, final int delai) {
        new Thread(new Runnable() {
            public void run() {
                int status = 0;
                String location = "", texte = "", code = null, message = null;
                HttpURLConnection c = null;
                try {
                    URL u = new URL(adresse);
                    if (!"https".equalsIgnoreCase(u.getProtocol())) {
                        code = "bad_url"; message = "Sur Android, seules les adresses https:// sont acceptées";
                    } else {
                        if (!reseauLocal) {
                            InetAddress[] ips;
                            try { ips = InetAddress.getAllByName(u.getHost()); }
                            catch (UnknownHostException e) { ips = null; code = "dns"; message = "Nom de domaine introuvable : " + u.getHost(); }
                            if (ips != null) for (InetAddress a : ips) if (privee(a)) { code = "prive"; message = "Adresse du réseau local refusée"; break; }
                        }
                        if (code == null) {
                            c = (HttpURLConnection) u.openConnection();
                            c.setConnectTimeout(Math.min(15000, Math.max(1000, delai)));
                            c.setReadTimeout(Math.max(1000, delai));
                            c.setRequestMethod(methode);
                            c.setInstanceFollowRedirects(false);
                            JSONObject h = new JSONObject(entetes == null || entetes.isEmpty() ? "{}" : entetes);
                            for (Iterator<String> k = h.keys(); k.hasNext(); ) { String n = k.next(); c.setRequestProperty(n, h.optString(n)); }
                            if (corps != null && !corps.isEmpty() && !"GET".equals(methode)) {
                                byte[] b = corps.getBytes(StandardCharsets.UTF_8);
                                c.setDoOutput(true);
                                c.setFixedLengthStreamingMode(b.length);
                                try (OutputStream o = c.getOutputStream()) { o.write(b); }
                            }
                            status = c.getResponseCode();
                            String loc = c.getHeaderField("Location");
                            location = loc == null ? "" : loc;
                            if (status >= 200 && status < 300 && status != 204) {
                                try (InputStream in = c.getInputStream()) {
                                    ByteArrayOutputStream o = new ByteArrayOutputStream();
                                    byte[] t = new byte[16384];
                                    int n; long total = 0;
                                    while ((n = in.read(t)) > 0) {
                                        total += n;
                                        if (total > maxOctets) { code = "trop_gros"; message = "Réponse trop volumineuse (" + Math.round(maxOctets / 1048576.0) + " Mo maximum)"; break; }
                                        o.write(t, 0, n);
                                    }
                                    if (code == null) texte = new String(o.toByteArray(), StandardCharsets.UTF_8);
                                }
                            }
                        }
                    }
                } catch (SocketTimeoutException e) {
                    code = "reseau"; message = "Le site ne répond pas";
                } catch (Exception e) {
                    code = "reseau"; message = "Site injoignable";
                } finally {
                    if (c != null) c.disconnect();
                }
                final String js = "window.__mpBrutRetour&&window.__mpBrutRetour(" + id + "," + status + "," + JSONObject.quote(location) + ","
                    + JSONObject.quote(texte) + "," + (code == null ? "null" : JSONObject.quote(code)) + "," + (message == null ? "null" : JSONObject.quote(message)) + ")";
                vue.post(new Runnable() { public void run() { vue.evaluateJavascript(js, null); } });
            }
        }, "mypilot-veille").start();
    }

    /** Même règle que adressePrivee() de plateforme.js. */
    static boolean privee(InetAddress a) {
        if (a.isAnyLocalAddress() || a.isLoopbackAddress() || a.isLinkLocalAddress() || a.isSiteLocalAddress() || a.isMulticastAddress()) return true;
        byte[] b = a.getAddress();
        if (a instanceof Inet4Address) {
            int x = b[0] & 0xff, y = b[1] & 0xff;
            return x == 0 || x >= 224 || (x == 100 && y >= 64 && y <= 127);
        }
        return (b[0] & 0xfe) == 0xfc;           // fc00::/7
    }

    /* ---------- notifications du système ---------- */

    /**
     * window.Notification n'existe pas dans le navigateur intégré : shim.js la remplace par ce pont.
     * Les notifications partent quand l'application est en arrière-plan (nouveautés des espaces
     * partagés, fiches de veille) ; les toucher rouvre l'application sur l'onglet concerné.
     */
    private class PontNotifications {
        @JavascriptInterface
        public String permission() { return etatNotifications(); }

        @JavascriptInterface
        public void demander() {
            runOnUiThread(new Runnable() {
                public void run() {
                    if (Build.VERSION.SDK_INT >= 33 && !"granted".equals(etatNotifications()) && !"denied".equals(etatNotifications())) {
                        preferences().edit().putBoolean("notif_demandee", true).apply();
                        requestPermissions(new String[] { PERMISSION_NOTIF }, DEMANDE_NOTIFICATIONS);
                    } else retourPermission();
                }
            });
        }

        @JavascriptInterface
        public void afficher(final String titre, final String corps, final String etiquette) {
            if (!HOTE.equalsIgnoreCase(hotePage) || !"granted".equals(etatNotifications())) return;
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            String tag = etiquette == null || etiquette.isEmpty() ? "mppe" : etiquette;
            Notification.Builder b;
            if (Build.VERSION.SDK_INT >= 26) {
                creerCanal(nm);
                try { b = Notification.Builder.class.getConstructor(Context.class, String.class).newInstance(MainActivity.this, CANAL); }
                catch (Exception e) { b = new Notification.Builder(MainActivity.this); }
            } else {
                b = new Notification.Builder(MainActivity.this).setPriority(Notification.PRIORITY_DEFAULT).setDefaults(Notification.DEFAULT_ALL);
            }
            Intent ouvrir = new Intent(MainActivity.this, MainActivity.class).putExtra(EXTRA_NOTIF, tag)
                .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent pi = PendingIntent.getActivity(MainActivity.this, tag.hashCode(), ouvrir,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            String texte = corps == null ? "" : corps;
            b.setSmallIcon(R.drawable.ic_notif).setContentTitle(titre).setContentText(texte.split("\n")[0])
                .setStyle(new Notification.BigTextStyle().bigText(texte))
                .setContentIntent(pi).setAutoCancel(true).setShowWhen(true).setWhen(System.currentTimeMillis())
                .setColor(0xFF1F3A5F);
            nm.notify(tag, 1, b.build());
        }
    }

    private SharedPreferences preferences() { return getSharedPreferences("mypilot", MODE_PRIVATE); }

    /** « granted », « denied » ou « default », comme Notification.permission. */
    private String etatNotifications() {
        if (Build.VERSION.SDK_INT < 33) {
            if (Build.VERSION.SDK_INT >= 24) {
                try {
                    NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    Object actif = NotificationManager.class.getMethod("areNotificationsEnabled").invoke(nm);
                    if (Boolean.FALSE.equals(actif)) return "denied";
                } catch (Exception ignore) { /* considérées comme permises */ }
            }
            return "granted";
        }
        if (checkSelfPermission(PERMISSION_NOTIF) == PackageManager.PERMISSION_GRANTED) return "granted";
        // déjà demandée et refusée sans possibilité de redemander : seul le réglage du système la rendra
        if (preferences().getBoolean("notif_demandee", false) && !shouldShowRequestPermissionRationale(PERMISSION_NOTIF)) return "denied";
        return "default";
    }

    /** Canal « Nouveautés » (Android 8+), créé par réflexion : l'APK est compilé contre l'API 23. */
    private void creerCanal(NotificationManager nm) {
        try {
            Class<?> cc = Class.forName("android.app.NotificationChannel");
            Object canal = cc.getConstructor(String.class, CharSequence.class, int.class)
                .newInstance(CANAL, "Nouveautés", 3 /* IMPORTANCE_DEFAULT */);
            cc.getMethod("setDescription", String.class).invoke(canal, "Espaces partagés et fiches de veille");
            NotificationManager.class.getMethod("createNotificationChannel", cc).invoke(nm, canal);
        } catch (Exception ignore) { /* notification sans canal : ignorée par Android 8+, rien de plus */ }
    }

    private void retourPermission() {
        final String js = "window.__mpNotifPermission&&window.__mpNotifPermission(" + JSONObject.quote(etatNotifications()) + ")";
        vue.post(new Runnable() { public void run() { vue.evaluateJavascript(js, null); } });
    }

    @Override
    public void onRequestPermissionsResult(int demande, String[] permissions, int[] resultats) {
        if (demande == DEMANDE_NOTIFICATIONS) retourPermission();
    }

    /** Notification touchée : l'onglet concerné s'ouvre (shim.js, window.__mpNotifClic). */
    private void notificationTouchee(Intent i) {
        final String tag = i == null ? null : i.getStringExtra(EXTRA_NOTIF);
        if (tag == null || vue == null) return;
        i.removeExtra(EXTRA_NOTIF);
        final String js = "(function t(n){if(window.__mpNotifClic)window.__mpNotifClic(" + JSONObject.quote(tag) + ");else if(n<40)setTimeout(function(){t(n+1)},250)})(0)";
        vue.post(new Runnable() { public void run() { vue.evaluateJavascript(js, null); } });
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        notificationTouchee(i);
    }

    /* ---------- exports fabriqués par la page ---------- */

    private class PontFichiers {
        @JavascriptInterface
        public void enregistrer(final String nom, final String type, final String base64) {
            if (!HOTE.equalsIgnoreCase(hotePage)) return;
            final byte[] octets;
            try { octets = Base64.decode(base64, Base64.DEFAULT); } catch (IllegalArgumentException e) { return; }
            runOnUiThread(new Runnable() { public void run() {
                aEnregistrer = octets;
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(type == null || type.isEmpty() ? "application/octet-stream" : type);
                i.putExtra(Intent.EXTRA_TITLE, nom == null || nom.isEmpty() ? "export" : nom);
                try {
                    startActivityForResult(i, DEMANDE_ENREGISTRER);
                } catch (ActivityNotFoundException e) {
                    aEnregistrer = null;
                    Toast.makeText(MainActivity.this, "Impossible d'enregistrer le fichier sur cet appareil", Toast.LENGTH_LONG).show();
                }
            }});
        }
    }

    /**
     * Injecté dans chaque page (et ses cadres, dont le Cristallisoir) : retient les Blob passés à
     * URL.createObjectURL, puis intercepte les clics sur les liens de téléchargement qui les désignent.
     */
    private static final String SCRIPT_TELECHARGEMENTS =
        "(function(){\n" +
        "  if(!window.MyPilotAndroid) return;\n" +
        "  function envoyer(blob,nom){\n" +
        "    var f=new FileReader();\n" +
        "    f.onload=function(){ var s=String(f.result); window.MyPilotAndroid.enregistrer(nom||'export',blob.type||'',s.slice(s.indexOf(',')+1)); };\n" +
        "    f.readAsDataURL(blob);\n" +
        "  }\n" +
        "  function equiper(w){\n" +
        "    try{ if(!w||w.__mppeAndroid) return; w.__mppeAndroid=true; }catch(e){ return; }\n" +
        "    var blobs={}, creer=w.URL.createObjectURL.bind(w.URL);\n" +
        "    w.URL.createObjectURL=function(o){ var u=creer(o); try{ if(o instanceof w.Blob) blobs[u]=o; }catch(e){} return u; };\n" +
        "    function prendre(a){\n" +
        "      if(!a||!a.hasAttribute||!a.hasAttribute('download')) return false;\n" +
        "      var h=a.href||'';\n" +
        "      if(blobs[h]){ envoyer(blobs[h],a.getAttribute('download')); return true; }\n" +
        "      if(h.indexOf('data:')===0){ w.fetch(h).then(function(r){return r.blob()}).then(function(b){ envoyer(b,a.getAttribute('download')); }); return true; }\n" +
        "      return false;\n" +
        "    }\n" +
        "    var clic=w.HTMLAnchorElement.prototype.click;\n" +
        "    w.HTMLAnchorElement.prototype.click=function(){ if(prendre(this)) return; return clic.apply(this,arguments); };\n" +
        "    w.document.addEventListener('click',function(e){ var a=e.target&&e.target.closest?e.target.closest('a[download]'):null; if(a&&prendre(a)) e.preventDefault(); },true);\n" +
        "  }\n" +
        "  equiper(window);\n" +
        "  setInterval(function(){ var c=document.querySelectorAll('iframe'); for(var i=0;i<c.length;i++){ try{ equiper(c[i].contentWindow); }catch(e){} } },1000);\n" +
        "})();";

    @Override
    protected void onActivityResult(int demande, int resultat, Intent donnees) {
        if (demande == DEMANDE_FICHIER) {
            if (rappelFichier != null) {
                rappelFichier.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultat, donnees));
                rappelFichier = null;
            }
        } else if (demande == DEMANDE_ENREGISTRER) {
            byte[] octets = aEnregistrer;
            aEnregistrer = null;
            if (resultat == RESULT_OK && donnees != null && donnees.getData() != null && octets != null) {
                try (OutputStream o = getContentResolver().openOutputStream(donnees.getData())) {
                    o.write(octets);
                    Toast.makeText(this, "Fichier enregistré", Toast.LENGTH_SHORT).show();
                } catch (Exception e) {
                    Toast.makeText(this, "Échec de l'enregistrement : " + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            }
        } else {
            super.onActivityResult(demande, resultat, donnees);
        }
    }

    /* ---------- liens, Retour ---------- */

    private static String hoteDe(String url) {
        String h = Uri.parse(url).getHost();
        return h == null ? "" : h;
    }

    private void ouvrirAilleurs(Uri u) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); }
        catch (ActivityNotFoundException e) { Toast.makeText(this, "Aucune application pour ouvrir ce lien", Toast.LENGTH_SHORT).show(); }
    }

    /** Retour : ferme la fenêtre ouverte dans la page (comme Échap), sinon page précédente, sinon quitte. */
    @Override
    public boolean onKeyDown(int code, KeyEvent evenement) {
        if (code != KeyEvent.KEYCODE_BACK) return super.onKeyDown(code, evenement);
        vue.evaluateJavascript(
            "(function(){var d=document.querySelectorAll('dialog[open]');if(!d.length)return '';" +
            "var cible=document.activeElement||document.body;" +
            "cible.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',keyCode:27,bubbles:true,cancelable:true}));" +
            "var e=document.querySelectorAll('dialog[open]');if(e.length===d.length){try{e[e.length-1].close()}catch(x){}}return 'ferme';})()",
            new ValueCallback<String>() {
                public void onReceiveValue(String resultat) {
                    if (resultat != null && resultat.contains("ferme")) return;
                    if (vue.canGoBack()) vue.goBack(); else finish();
                }
            });
        return true;
    }

    /* ---------- cycle de vie ---------- */

    @Override
    protected void onResume() {
        super.onResume();
        // retour dans l'application : on synchronise aussitôt (si la synchronisation est réglée)
        if (vue != null) vue.evaluateJavascript("window.__mpArrierePlan=false;window.__mpServeur&&window.__mpServeur.sync.run('reprise')", null);
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancelAll();      // on est dans l'application : les nouveautés s'y voient
    }

    /** En arrière-plan, la page le sait (shim.js) : les nouveautés deviennent des notifications du système. */
    @Override
    protected void onPause() {
        super.onPause();
        if (vue != null) vue.evaluateJavascript("window.__mpArrierePlan=true", null);
    }

    @Override
    protected void onSaveInstanceState(Bundle etat) {
        super.onSaveInstanceState(etat);
        vue.saveState(etat);
    }

    @Override
    protected void onDestroy() {
        vue.destroy();
        if (base != null) base.close();
        super.onDestroy();
    }

    private String versionApp() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; }
        catch (Exception e) { return "?"; }
    }
}
