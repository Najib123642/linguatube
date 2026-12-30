package com.najib.linguatube;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.AssetManager;
import com.getcapacitor.Bridge;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Small updates: a newer web part (pages and scripts) is downloaded next to the app, without a new APK.
 * The big files (speech model, wasm) are copied out of the APK. A new web part is "on trial" until the page
 * says it started; if it never does, the app goes back to the one inside the APK.
 */
final class Updates {

    static final int NATIVE_LEVEL = 2; // the same number as NATIVE_LEVEL in src/app.ts

    private static final String PREFS = "LinguaUpdate";
    private static final String TRIAL = "trial";
    private static final String TRIES = "tries";
    private static final String PREVIOUS = "previous"; // the last web part that did start

    /** Thrown when the update needs files this APK does not have. */
    static final class NeedsApk extends IOException {}

    interface Progress {
        void at(int percent);
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static SharedPreferences web(Context c) {
        return c.getSharedPreferences(com.getcapacitor.plugin.WebView.WEBVIEW_PREFS_NAME, Context.MODE_PRIVATE);
    }

    /** Before the page loads: a web part that was started once and never reported back is dropped. */
    static void checkAtStart(Context c) {
        SharedPreferences p = prefs(c);
        if (p.getString(TRIAL, "").isEmpty()) return;
        int tries = p.getInt(TRIES, 0);
        if (tries >= 1) forget(c);
        else p.edit().putInt(TRIES, tries + 1).commit();
    }

    static boolean onTrial(Context c) {
        return !prefs(c).getString(TRIAL, "").isEmpty();
    }

    /** Drop the web part on trial. Returns the folder to use instead, or "" for the one inside the APK. */
    static String forget(Context c) {
        String previous = prefs(c).getString(PREVIOUS, "");
        if (!previous.isEmpty() && !new File(previous, "index.html").exists()) previous = "";
        web(c).edit().putString(com.getcapacitor.plugin.WebView.CAP_SERVER_PATH, previous).commit();
        prefs(c).edit().clear().commit();
        return previous;
    }

    /** The same while the app is open. */
    static void rollBack(Bridge bridge) {
        String previous = forget(bridge.getContext());
        if (previous.isEmpty()) bridge.setServerAssetPath("public");
        else bridge.setServerBasePath(previous);
    }

    /** The page started: keep this web part and throw away older ones. */
    static void confirm(Context c, String current) {
        prefs(c).edit().clear().commit();
        File[] old = new File(c.getFilesDir(), "web").listFiles();
        if (old == null) return;
        for (File dir : old) if (!dir.getAbsolutePath().equals(current)) delete(dir);
    }

    /** Download, check and unpack one update. Returns the folder to start from. */
    static File install(Context c, String url, String sha256, int version, Progress progress) throws Exception {
        File zip = new File(c.getCacheDir(), "update.zip");
        File root = new File(c.getFilesDir(), "web");
        File dir = new File(root, String.valueOf(version));
        File tmp = new File(root, version + ".tmp");
        try {
            download(url, zip, progress);
            if (!sha256.equalsIgnoreCase(hash(zip))) throw new IOException("damaged download");
            delete(tmp);
            unzip(zip, tmp);
            File keep = new File(tmp, "update-keep.txt");
            try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(keep), StandardCharsets.UTF_8))) {
                AssetManager assets = c.getAssets();
                for (String line = r.readLine(); line != null; line = r.readLine()) {
                    if (line.isEmpty()) continue;
                    File to = inside(tmp, line);
                    InputStream in;
                    try {
                        in = assets.open("public/" + line);
                    } catch (IOException e) {
                        throw new NeedsApk();
                    }
                    try (InputStream from = in) {
                        copy(from, to);
                    }
                }
            }
            if (!new File(tmp, "index.html").exists()) throw new IOException("not an app");
            delete(dir);
            if (!tmp.renameTo(dir)) throw new IOException("could not save");
            return dir;
        } finally {
            zip.delete();
            delete(tmp);
        }
    }

    /** Remember the new folder for the next starts, on trial. */
    static void use(Context c, File dir) {
        String previous = web(c).getString(com.getcapacitor.plugin.WebView.CAP_SERVER_PATH, "");
        if (previous.equals(dir.getAbsolutePath()) || onTrial(c)) previous = prefs(c).getString(PREVIOUS, "");
        prefs(c).edit().putString(TRIAL, dir.getAbsolutePath()).putString(PREVIOUS, previous).putInt(TRIES, 0).commit();
        web(c).edit().putString(com.getcapacitor.plugin.WebView.CAP_SERVER_PATH, dir.getAbsolutePath()).commit();
    }

    private static void download(String url, File to, Progress progress) throws IOException {
        HttpURLConnection http = (HttpURLConnection) new URL(url).openConnection();
        http.setConnectTimeout(20_000);
        http.setReadTimeout(30_000);
        try {
            if (http.getResponseCode() != 200) throw new IOException("server " + http.getResponseCode());
            long total = http.getContentLengthLong(), done = 0;
            int shown = -1;
            try (InputStream in = http.getInputStream(); OutputStream out = new FileOutputStream(to)) {
                byte[] buf = new byte[65536];
                for (int n = in.read(buf); n > 0; n = in.read(buf)) {
                    out.write(buf, 0, n);
                    done += n;
                    int percent = total > 0 ? (int) (done * 100 / total) : 0;
                    if (percent != shown) progress.at(shown = percent);
                }
            }
        } finally {
            http.disconnect();
        }
    }

    private static String hash(File file) throws Exception {
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[65536];
            for (int n = in.read(buf); n > 0; n = in.read(buf)) sha.update(buf, 0, n);
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : sha.digest()) hex.append(String.format("%02x", b & 0xff));
        return hex.toString();
    }

    private static void unzip(File zip, File to) throws IOException {
        try (ZipInputStream in = new ZipInputStream(new FileInputStream(zip))) {
            for (ZipEntry e = in.getNextEntry(); e != null; e = in.getNextEntry()) {
                if (!e.isDirectory()) copy(in, inside(to, e.getName()));
            }
        }
    }

    /** A file under `root`; a name that would climb out of it is refused. */
    private static File inside(File root, String name) throws IOException {
        File f = new File(root, name);
        if (!f.getCanonicalPath().startsWith(root.getCanonicalPath() + File.separator)) throw new IOException("bad name");
        return f;
    }

    private static void copy(InputStream in, File to) throws IOException {
        File parent = to.getParentFile();
        if (parent != null && !parent.isDirectory() && !parent.mkdirs()) throw new IOException("could not save");
        try (OutputStream out = new FileOutputStream(to)) {
            byte[] buf = new byte[65536];
            for (int n = in.read(buf); n > 0; n = in.read(buf)) out.write(buf, 0, n);
        }
    }

    private static void delete(File f) {
        File[] children = f.listFiles();
        if (children != null) for (File c : children) delete(c);
        f.delete();
    }
}
