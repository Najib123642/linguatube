package com.najib.linguatube;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.webkit.ValueCallback;
import android.webkit.WebView;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import java.util.ArrayList;
import java.util.List;

/**
 * Video/audio file inputs are answered here: the picker used keeps a lasting permission to the chosen
 * file, and a file chosen earlier is handed back without showing a picker at all.
 */
public class VideoChromeClient extends BridgeWebChromeClient {

    private final Bridge bridge;
    private final ActivityResultLauncher<Intent> picker;
    private ValueCallback<Uri[]> waiting;

    public VideoChromeClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
        picker = bridge.registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), this::picked);
    }

    @Override
    public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> callback, FileChooserParams params) {
        if (!wantsVideo(params)) return super.onShowFileChooser(webView, callback, params);

        Uri again = LinguaNativePlugin.takePending();
        if (again != null) {
            callback.onReceiveValue(new Uri[] { again });
            return true;
        }

        if (waiting != null) waiting.onReceiveValue(null);
        waiting = callback;
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "video/*", "audio/*" });
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try {
            picker.launch(intent);
        } catch (Exception e) {
            waiting = null;
            callback.onReceiveValue(null);
        }
        return true;
    }

    private static boolean wantsVideo(FileChooserParams params) {
        for (String type : params.getAcceptTypes()) {
            if (type != null && (type.startsWith("video/") || type.startsWith("audio/"))) return true;
        }
        return false;
    }

    private void picked(ActivityResult result) {
        if (waiting == null) return;
        ValueCallback<Uri[]> callback = waiting;
        waiting = null;

        List<Uri> uris = new ArrayList<>();
        Intent data = result.getData();
        if (result.getResultCode() == Activity.RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                for (int i = 0; i < data.getClipData().getItemCount(); i++) uris.add(data.getClipData().getItemAt(i).getUri());
            } else if (data.getData() != null) {
                uris.add(data.getData());
            }
        }

        ContentResolver resolver = bridge.getContext().getContentResolver();
        JSArray files = new JSArray();
        for (Uri uri : uris) {
            try {
                resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (SecurityException e) {
                continue; // this provider gives no lasting permission: the file still opens this time
            }
            JSObject file = new JSObject();
            file.put("uri", uri.toString());
            try (Cursor c = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    file.put("name", c.getString(0));
                    file.put("size", c.getLong(1));
                }
            } catch (Exception ignored) {
                // name and size only help to match the file; the address is what matters
            }
            files.put(file);
        }
        LinguaNativePlugin.setLastPicked(files);
        callback.onReceiveValue(uris.isEmpty() ? null : uris.toArray(new Uri[0]));
    }
}
