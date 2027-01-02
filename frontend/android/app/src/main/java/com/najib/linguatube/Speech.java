package com.najib.linguatube;

import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtSession;
import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.ShortBuffer;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;

/** Opens a speech model for Whisper.java: from the app's models folder, or the copy inside the app. */
final class Speech {

    private static final String ENCODER = "onnx/encoder_model_quantized.onnx";
    private static final String DECODER = "onnx/decoder_model_merged_quantized.onnx";

    static Whisper load(Context c, String model) throws IOException, OrtException, JSONException {
        OrtEnvironment env = OrtEnvironment.getEnvironment();
        int cores = Runtime.getRuntime().availableProcessors();
        // the fast cores of a phone are usually four of eight; the slow ones only hold the others back
        int threads = Math.max(1, Math.min(4, cores >= 8 ? 4 : cores - 1));
        OrtSession encoder = null;
        OrtSession decoder = null;
        boolean ok = false;
        try (OrtSession.SessionOptions options = Whisper.options(threads)) {
            File encoderFile = Models.file(c, model + "/" + ENCODER);
            File decoderFile = Models.file(c, model + "/" + DECODER);
            if (encoderFile.exists() && decoderFile.exists()) {
                encoder = env.createSession(encoderFile.getPath(), options);
                decoder = env.createSession(decoderFile.getPath(), options);
            } else {
                encoder = env.createSession(read(c, model, ENCODER), options);
                decoder = env.createSession(read(c, model, DECODER), options);
            }
            Whisper whisper = new Whisper(env, encoder, decoder, text(c, model, "tokenizer.json"), text(c, model, "generation_config.json"), text(c, model, "config.json"));
            ok = true;
            return whisper;
        } finally {
            if (!ok) {
                if (encoder != null) encoder.close();
                if (decoder != null) decoder.close();
            }
        }
    }

    /** 16-bit little-endian sound as the page sends it. */
    static float[] samples(byte[] raw) {
        ShortBuffer in = ByteBuffer.wrap(raw).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer();
        float[] out = new float[in.remaining()];
        for (int i = 0; i < out.length; i++) out[i] = in.get() / 32768f;
        return out;
    }

    private static String text(Context c, String model, String name) throws IOException {
        return new String(read(c, model, name), StandardCharsets.UTF_8);
    }

    private static byte[] read(Context c, String model, String name) throws IOException {
        File file = Models.file(c, model + "/" + name);
        try (InputStream in = file.exists() ? new FileInputStream(file) : c.getAssets().open("public/models/" + model + "/" + name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream(Math.max(32768, in.available()));
            byte[] piece = new byte[1 << 16];
            for (int n; (n = in.read(piece)) > 0; ) out.write(piece, 0, n);
            return out.toByteArray();
        }
    }
}
