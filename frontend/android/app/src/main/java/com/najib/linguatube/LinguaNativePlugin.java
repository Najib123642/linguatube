package com.najib.linguatube;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Base64;
import android.view.WindowManager;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/** The few things the web page cannot do by itself inside the app (see src/native.ts). */
@CapacitorPlugin(name = "LinguaNative")
public class LinguaNativePlugin extends Plugin {

    private static Uri pending;
    private static JSArray lastPicked = new JSArray();

    static synchronized Uri takePending() {
        Uri uri = pending;
        pending = null;
        return uri;
    }

    static synchronized void setLastPicked(JSArray files) {
        lastPicked = files;
    }

    @PluginMethod
    public void lastPicked(PluginCall call) {
        synchronized (LinguaNativePlugin.class) {
            call.resolve(new JSObject().put("files", lastPicked));
        }
    }

    /** Check an earlier file is still there, and hand it to the next file input. */
    @PluginMethod
    public void reopen(PluginCall call) {
        boolean ok = false;
        try {
            Uri uri = Uri.parse(call.getString("uri", ""));
            try (ParcelFileDescriptor fd = getContext().getContentResolver().openFileDescriptor(uri, "r")) {
                ok = fd != null;
            }
            if (ok) {
                synchronized (LinguaNativePlugin.class) {
                    pending = uri;
                }
            }
        } catch (Exception ignored) {
            // deleted, moved, or no longer allowed
        }
        call.resolve(new JSObject().put("ok", ok));
    }

    @PluginMethod
    public void release(PluginCall call) {
        try {
            getContext()
                .getContentResolver()
                .releasePersistableUriPermission(Uri.parse(call.getString("uri", "")), Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (Exception ignored) {
            // nothing held
        }
        call.resolve();
    }

    /* ── saving a text file (subtitles, words, backup) ── */

    @PluginMethod
    public void saveText(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(call.getString("mime", "text/plain"));
        intent.putExtra(Intent.EXTRA_TITLE, call.getString("name", "linguatube.txt"));
        startActivityForResult(call, intent, "saveTo");
    }

    @ActivityCallback
    private void saveTo(PluginCall call, ActivityResult result) {
        if (call == null) return;
        boolean saved = false;
        Intent data = result.getData();
        if (result.getResultCode() == Activity.RESULT_OK && data != null && data.getData() != null) {
            try (OutputStream out = getContext().getContentResolver().openOutputStream(data.getData(), "wt")) {
                out.write(call.getString("text", "").getBytes(StandardCharsets.UTF_8));
                saved = true;
            } catch (Exception e) {
                call.reject("could not save");
                return;
            }
        }
        call.resolve(new JSObject().put("saved", saved));
    }

    /* ── speaking words and sentences ── */

    private TextToSpeech tts;
    private boolean ttsReady;
    private Runnable queued;
    private final ConcurrentHashMap<String, PluginCall> speaking = new ConcurrentHashMap<>();
    private int utterance;

    @PluginMethod
    public void speak(PluginCall call) {
        Runnable say = () -> {
            tts.setLanguage(Locale.forLanguageTag(call.getString("lang", "en-US")));
            tts.setSpeechRate(call.getFloat("rate", 0.9f));
            String id = "u" + (++utterance);
            speaking.put(id, call);
            if (tts.speak(call.getString("text", ""), TextToSpeech.QUEUE_FLUSH, null, id) != TextToSpeech.SUCCESS) finish(id);
        };
        if (ttsReady) {
            say.run();
            return;
        }
        if (queued != null) call.resolve(); // already starting the engine
        else queued = say;
        if (tts == null) {
            tts = new TextToSpeech(getContext(), status -> {
                if (status != TextToSpeech.SUCCESS) {
                    call.resolve();
                    tts = null;
                    queued = null;
                    return;
                }
                ttsReady = true;
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override
                    public void onStart(String id) {}

                    @Override
                    public void onDone(String id) {
                        finish(id);
                    }

                    @Override
                    public void onError(String id) {
                        finish(id);
                    }

                    @Override
                    public void onStop(String id, boolean interrupted) {
                        finish(id);
                    }
                });
                if (queued != null) queued.run();
                queued = null;
            });
        }
    }

    /** The page waits for this to know the sentence ended (dictation, "read then continue"). */
    private void finish(String id) {
        PluginCall call = speaking.remove(id);
        if (call != null) call.resolve();
    }

    @PluginMethod
    public void stopSpeaking(PluginCall call) {
        if (tts != null) tts.stop();
        call.resolve();
    }

    @PluginMethod
    public void keepScreenOn(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
        call.resolve();
    }

    /* ── speech models (see Models.java) ── */

    private final ConcurrentHashMap<String, AtomicBoolean> fetching = new ConcurrentHashMap<>();

    @PluginMethod
    public void modelFiles(PluginCall call) {
        JSArray files = new JSArray();
        File root = Models.root(getContext());
        list(root, root, files);
        call.resolve(new JSObject().put("root", root.getAbsolutePath()).put("files", files));
    }

    private static void list(File root, File dir, JSArray out) {
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File f : children) {
            if (f.isDirectory()) list(root, f, out);
            else {
                String name = f.getPath().substring(root.getPath().length() + 1);
                out.put(new JSObject().put("name", name).put("size", f.length()));
            }
        }
    }

    @PluginMethod
    public void modelFetch(PluginCall call) {
        String url = call.getString("url", "");
        String name = call.getString("name", "");
        AtomicBoolean stop = new AtomicBoolean();
        if (!url.startsWith("https://") || name.isEmpty() || fetching.putIfAbsent(name, stop) != null) {
            call.reject("busy", "busy");
            return;
        }
        new Thread(() -> {
            try {
                Models.fetch(getContext(), url, name, stop, (done, total) ->
                    notifyListeners("modelProgress", new JSObject().put("name", name).put("done", done).put("total", total)));
                call.resolve();
            } catch (Models.Cancelled e) {
                call.reject("cancelled", "cancelled");
            } catch (Models.NoSpace e) {
                call.reject("no space", "space");
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()), "net");
            } finally {
                fetching.remove(name, stop);
            }
        }).start();
    }

    @PluginMethod
    public void modelCancel(PluginCall call) {
        AtomicBoolean stop = fetching.get(call.getString("name", ""));
        if (stop != null) stop.set(true);
        call.resolve();
    }

    @PluginMethod
    public void modelWrite(PluginCall call) {
        try {
            byte[] data = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
            Models.write(getContext(), call.getString("name", ""), data, call.getData().optLong("offset", 0), call.getData().optLong("total", -1));
            call.resolve();
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    @PluginMethod
    public void modelDelete(PluginCall call) {
        try {
            String model = call.getString("model", "");
            if (!model.isEmpty()) Models.delete(getContext(), model);
            call.resolve();
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    /* ── small updates (see Updates.java) ── */

    private volatile boolean installing;

    @PluginMethod
    public void appInfo(PluginCall call) {
        call.resolve(new JSObject().put("nativeLevel", Updates.NATIVE_LEVEL));
    }

    /** The page is up: a freshly updated web part is good. */
    @PluginMethod
    public void ready(PluginCall call) {
        Updates.confirm(getContext(), getBridge().getServerBasePath());
        call.resolve();
    }

    @PluginMethod
    public void installUpdate(PluginCall call) {
        String url = call.getString("url", "");
        String sha256 = call.getString("sha256", "");
        int version = call.getInt("version", 0);
        if (installing || version <= 0 || !url.startsWith("http")) {
            call.reject("busy");
            return;
        }
        installing = true;
        new Thread(() -> {
            try {
                File dir = Updates.install(getContext(), url, sha256, version, p -> notifyListeners("updateProgress", new JSObject().put("percent", p)));
                Updates.use(getContext(), dir);
                call.resolve();
                getActivity().runOnUiThread(() -> {
                    getBridge().setServerBasePath(dir.getAbsolutePath());
                    ((MainActivity) getActivity()).watchTrial();
                });
            } catch (Updates.NeedsApk e) {
                call.reject("needs-apk", "needs-apk");
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            } finally {
                installing = false;
            }
        }).start();
    }

    /* ── speech to text on several cores (see Whisper.java) ── */

    private final ExecutorService speech = Executors.newSingleThreadExecutor();
    private Whisper whisper; // only touched on the speech thread
    private String whisperModel = "";

    @PluginMethod
    public void asrRun(PluginCall call) {
        String model = call.getString("model", "");
        String audio = call.getString("audio", "");
        speech.execute(() -> {
            try {
                if (!model.equals(whisperModel)) {
                    releaseSpeech();
                    whisper = Speech.load(getContext(), model);
                    whisperModel = model;
                }
                Whisper.Result heard = null;
                // an empty piece only loads the model
                if (!audio.isEmpty()) {
                    JSArray list = call.getArray("candidates", null);
                    String[] candidates = null;
                    if (list != null) {
                        candidates = new String[list.length()];
                        for (int i = 0; i < candidates.length; i++) candidates[i] = list.getString(i);
                    }
                    heard = whisper.hear(Speech.samples(Base64.decode(audio, Base64.DEFAULT)), call.getString("language"), candidates, call.getString("fallback"));
                }
                JSArray lines = new JSArray();
                JSObject out = new JSObject().put("lines", lines);
                if (heard != null) {
                    for (Whisper.Line l : heard.lines) lines.put(new JSObject().put("start", l.start).put("end", l.end).put("text", l.text));
                    if (heard.lang != null) out.put("lang", heard.lang).put("prob", heard.prob);
                }
                call.resolve(out);
            } catch (OutOfMemoryError e) {
                releaseSpeech();
                call.reject("memory", "memory");
            } catch (Throwable e) {
                releaseSpeech();
                call.reject("speech: " + e.getMessage());
            }
        });
    }

    /** Gives the model's memory back. */
    @PluginMethod
    public void asrRelease(PluginCall call) {
        speech.execute(() -> {
            releaseSpeech();
            call.resolve();
        });
    }

    private void releaseSpeech() {
        if (whisper != null) whisper.close();
        whisper = null;
        whisperModel = "";
    }

    @Override
    protected void handleOnDestroy() {
        speech.execute(this::releaseSpeech);
        speech.shutdown();
        for (AtomicBoolean stop : fetching.values()) stop.set(true);
        if (tts != null) tts.shutdown();
        tts = null;
        ttsReady = false;
    }
}
