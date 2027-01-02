package com.najib.linguatube;

import ai.onnxruntime.OrtEnvironment;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;

/** temporary: the app's speech engine on a computer */
public class HearTest {
    static String text(String dir, String f) throws Exception {
        return new String(Files.readAllBytes(Path.of(dir, f)), StandardCharsets.UTF_8);
    }

    static float[] wav(String path) throws Exception {
        byte[] raw = Files.readAllBytes(Path.of(path));
        int at = 12;
        ByteBuffer b = ByteBuffer.wrap(raw).order(ByteOrder.LITTLE_ENDIAN);
        while (!new String(raw, at, 4, StandardCharsets.US_ASCII).equals("data")) at += 8 + b.getInt(at + 4);
        int n = Math.min(b.getInt(at + 4), raw.length - at - 8) / 2;
        float[] out = new float[n];
        for (int i = 0; i < n; i++) out[i] = b.getShort(at + 8 + i * 2) / 32768f;
        return out;
    }

    public static void main(String[] args) throws Exception {
        String dir = args[0];
        String[] codes = "en fa ps ar ur hi tr uz ru zh fr de es it pt ja ko".split(" ");
        OrtEnvironment env = OrtEnvironment.getEnvironment();
        long t = System.currentTimeMillis();
        try (Whisper w = new Whisper(env,
                env.createSession(dir + "/onnx/encoder_model_quantized.onnx", Whisper.options(4)),
                env.createSession(dir + "/onnx/decoder_model_merged_quantized.onnx", Whisper.options(4)),
                text(dir, "tokenizer.json"), text(dir, "generation_config.json"), text(dir, "config.json"))) {
            System.out.println("loaded " + dir + " in " + (System.currentTimeMillis() - t) + " ms");
            for (int a = 1; a < args.length; a++) {
                String[] p = args[a].split(":");
                float[] pcm = wav(p[0]);
                String lang = p[1].equals("detect") ? null : p[1];
                t = System.currentTimeMillis();
                Whisper.Result r = w.hear(pcm, lang, lang == null ? codes : null, "en");
                System.out.println(p[0] + " asked=" + p[1] + " got=" + r.lang + " prob=" + String.format("%.2f", r.prob)
                        + String.format(" noSpeech=%.2f sure=%.2f", r.noSpeech, r.sure) + " sound=" + pcm.length / 16000 + "s took=" + (System.currentTimeMillis() - t) + "ms");
                for (Whisper.Line l : r.lines) System.out.printf("   %.2f-%.2f %s%n", l.start, l.end, l.text);
            }
            // silence and noise must not crash or loop for ever
            float[] quiet = new float[16000 * 5];
            Whisper.Result q = w.hear(quiet, "en", null, null);
            System.out.printf("silence -> %d lines (noSpeech %.2f sure %.2f)%n", q.lines.size(), q.noSpeech, q.sure);
            float[] noise = new float[16000 * 30];
            java.util.Random random = new java.util.Random(1);
            for (int i = 0; i < noise.length; i++) noise[i] = (random.nextFloat() - 0.5f) * 0.3f;
            t = System.currentTimeMillis();
            Whisper.Result n = w.hear(noise, "en", null, null);
            System.out.printf("noise -> %d lines, %d ms (noSpeech %.2f sure %.2f)%n", n.lines.size(), System.currentTimeMillis() - t, n.noSpeech, n.sure);
            for (Whisper.Line l : n.lines) System.out.println("   " + l.text);
            System.out.println("empty -> " + w.hear(new float[0], "en", null, null).lines.size() + " lines");
        }
    }
}
