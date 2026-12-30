package com.najib.linguatube;

import android.content.Context;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Speech models kept in the app's own folder. Unlike the web view's cache, Android never clears it to make
 * room; only removing the app (or "clear data") does. A download that stops carries on from the same byte:
 * what arrived is in "<name>.part", with the full size of the file in "<name>.total".
 */
final class Models {

    static final class Cancelled extends IOException {}

    static final class NoSpace extends IOException {}

    interface Progress {
        void at(long done, long total);
    }

    static File root(Context c) {
        // must stay under getFilesDir(): the page may only read from there (Capacitor's file server)
        return new File(c.getFilesDir(), "models");
    }

    /** A file under the models folder; a name that would climb out of it is refused. */
    static File file(Context c, String name) throws IOException {
        File root = root(c);
        File f = new File(root, name);
        if (!f.getCanonicalPath().startsWith(root.getCanonicalPath() + File.separator)) throw new IOException("bad name");
        return f;
    }

    static void fetch(Context c, String url, String name, AtomicBoolean stop, Progress progress) throws IOException {
        File to = file(c, name);
        if (to.exists()) return;
        folder(to);
        File part = new File(to.getPath() + ".part");
        File size = new File(to.getPath() + ".total");

        for (int attempt = 0; ; attempt++) {
            long have = part.length();
            HttpURLConnection http = open(url, have);
            try {
                int code = http.getResponseCode();
                if (code == 416 && have > 0 && attempt == 0) {
                    part.delete(); // the pieces do not fit the file any more
                    continue;
                }
                if (code != 200 && code != 206) throw new IOException("server " + code);
                if (code == 200) have = 0; // the server sends the whole file again
                long total = -1;
                String range = http.getHeaderField("Content-Range");
                if (code == 206 && range != null) {
                    Matcher m = Pattern.compile("bytes (\\d+)-\\d+/(\\d+)").matcher(range);
                    if (m.find()) {
                        if (Long.parseLong(m.group(1)) != have) throw new IOException("wrong range");
                        total = Long.parseLong(m.group(2));
                    }
                }
                if (total < 0 && http.getContentLengthLong() >= 0) total = have + http.getContentLengthLong();
                long before = read(size);
                if (have > 0 && before > 0 && total > 0 && before != total && attempt == 0) {
                    part.delete(); // the file changed on the server
                    continue;
                }
                if (total > 0) write(size, total);
                if (total > 0 && c.getFilesDir().getUsableSpace() < total - have + 30L * 1024 * 1024) throw new NoSpace();

                long done = have;
                long told = 0;
                try (InputStream in = http.getInputStream(); OutputStream out = new FileOutputStream(part, have > 0)) {
                    byte[] buf = new byte[65536];
                    for (int n = in.read(buf); n >= 0; n = in.read(buf)) {
                        if (stop.get()) throw new Cancelled();
                        out.write(buf, 0, n);
                        done += n;
                        long now = System.currentTimeMillis();
                        if (now - told > 300) {
                            told = now;
                            progress.at(done, total);
                        }
                    }
                }
                if (total > 0 && part.length() != total) throw new IOException("short");
                if (!part.renameTo(to)) throw new IOException("could not save");
                size.delete();
                progress.at(done, total);
                return;
            } finally {
                http.disconnect();
            }
        }
    }

    /** The download address moves to another host; the Range header has to go along, so follow by hand. */
    private static HttpURLConnection open(String url, long from) throws IOException {
        URL at = new URL(url);
        for (int hop = 0; hop < 8; hop++) {
            HttpURLConnection http = (HttpURLConnection) at.openConnection();
            http.setInstanceFollowRedirects(false);
            http.setConnectTimeout(20_000);
            http.setReadTimeout(45_000);
            http.setRequestProperty("Accept-Encoding", "identity");
            if (from > 0) http.setRequestProperty("Range", "bytes=" + from + "-");
            int code = http.getResponseCode();
            if (code != 301 && code != 302 && code != 303 && code != 307 && code != 308) return http;
            String next = http.getHeaderField("Location");
            http.disconnect();
            if (next == null) throw new IOException("bad redirect");
            at = new URL(at, next);
        }
        throw new IOException("too many redirects");
    }

    /**
     * One piece of a model the web view had already downloaded, moved over. `offset` 0 starts the file;
     * the last piece says how big the whole must be.
     */
    static void write(Context c, String name, byte[] data, long offset, long total) throws IOException {
        File to = file(c, name);
        folder(to);
        File tmp = new File(to.getPath() + ".move");
        if (offset > 0 && tmp.length() != offset) throw new IOException("out of order");
        try (OutputStream out = new FileOutputStream(tmp, offset > 0)) {
            out.write(data);
        }
        if (total < 0) return;
        if (tmp.length() != total || !tmp.renameTo(to)) {
            tmp.delete();
            throw new IOException("could not save");
        }
        new File(to.getPath() + ".part").delete();
        new File(to.getPath() + ".total").delete();
    }

    static void delete(Context c, String model) throws IOException {
        remove(file(c, model));
    }

    private static void remove(File f) {
        File[] children = f.listFiles();
        if (children != null) for (File child : children) remove(child);
        f.delete();
    }

    private static void folder(File of) throws IOException {
        File parent = of.getParentFile();
        if (parent != null && !parent.isDirectory() && !parent.mkdirs()) throw new IOException("could not save");
    }

    private static long read(File f) {
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[32];
            int n = in.read(buf);
            return n > 0 ? Long.parseLong(new String(buf, 0, n, StandardCharsets.US_ASCII).trim()) : -1;
        } catch (IOException | NumberFormatException e) {
            return -1;
        }
    }

    private static void write(File f, long value) throws IOException {
        try (OutputStream out = new FileOutputStream(f)) {
            out.write(Long.toString(value).getBytes(StandardCharsets.US_ASCII));
        }
    }
}
