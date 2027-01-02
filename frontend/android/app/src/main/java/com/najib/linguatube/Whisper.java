package com.najib.linguatube;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OnnxValue;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtSession;
import ai.onnxruntime.TensorInfo;
import java.nio.FloatBuffer;
import java.nio.LongBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Whisper speech-to-text run by ONNX Runtime on several processor cores, with the same model files the
 * page downloads. The web view can only use one core, which made a film take a day. No Android classes
 * here, so it can also be tried on a computer.
 */
final class Whisper implements AutoCloseable {

    static final class Line {
        final double start;
        final double end;
        final String text;

        Line(double start, double end, String text) {
            this.start = start;
            this.end = end;
            this.text = text;
        }
    }

    static final class Result {
        final List<Line> lines = new ArrayList<>();
        /** The language it was written in, null for an English-only model. */
        String lang;
        /** How sure the detection was (1 when the language was given). */
        double prob = 1;
        /** The model's own opinion that nobody is speaking, and how sure it was of its words. */
        double noSpeech;
        double sure;
        /** It got stuck saying the same words. */
        boolean looped;
    }

    static final int SAMPLE_RATE = 16000;
    private static final int SAMPLES = 30 * SAMPLE_RATE;
    private static final int HOP = 160;
    private static final int FRAMES = 3000;
    private static final int N_FFT = 400;
    private static final int BINS = N_FFT / 2 + 1;
    private static final int MELS = 80;
    private static final int MAX_NEW = 300;

    private final OrtEnvironment env;
    private final OrtSession encoder;
    private final OrtSession decoder;
    private final String[] tokens;
    private final Map<String, Integer> ids = new HashMap<>();
    private final Map<Character, Integer> bytes = new HashMap<>();
    private final int[] suppress;
    private final int[] beginSuppress;
    private final boolean multilingual;
    private final int sot;
    private final int eot;
    private final int transcribe;
    private final int noTimestamps;
    private final int firstTimestamp;
    private final int nobody;
    private final int maxInitial;
    private final int layers;
    private final long heads;
    private final long dim;
    private final boolean wantsCacheFlag;

    private final float[] window = new float[N_FFT];
    private final double[][] filters = new double[MELS][BINS];
    private final double[] cos = new double[N_FFT];
    private final double[] sin = new double[N_FFT];

    static OrtSession.SessionOptions options(int threads) throws OrtException {
        OrtSession.SessionOptions so = new OrtSession.SessionOptions();
        so.setIntraOpNumThreads(threads);
        so.setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT);
        // threads that spin while waiting only heat the phone
        so.addConfigEntry("session.intra_op.allow_spinning", "0");
        return so;
    }

    Whisper(OrtEnvironment env, OrtSession encoder, OrtSession decoder, String tokenizer, String generation, String config)
        throws JSONException, OrtException {
        this.env = env;
        this.encoder = encoder;
        this.decoder = decoder;

        JSONObject tok = new JSONObject(tokenizer);
        JSONObject vocab = tok.getJSONObject("model").getJSONObject("vocab");
        JSONArray added = tok.getJSONArray("added_tokens");
        int size = 0;
        for (Iterator<String> it = vocab.keys(); it.hasNext(); ) {
            String token = it.next();
            int id = vocab.getInt(token);
            ids.put(token, id);
            size = Math.max(size, id + 1);
        }
        for (int i = 0; i < added.length(); i++) {
            JSONObject a = added.getJSONObject(i);
            ids.put(a.getString("content"), a.getInt("id"));
            size = Math.max(size, a.getInt("id") + 1);
        }
        tokens = new String[size];
        for (Map.Entry<String, Integer> e : ids.entrySet()) tokens[e.getValue()] = e.getKey();

        // the tokenizer writes every byte as a printable character (as GPT-2 does)
        int extra = 0;
        for (int b = 0; b < 256; b++) {
            boolean printable = (b >= 33 && b <= 126) || (b >= 161 && b <= 172) || b >= 174;
            bytes.put((char) (printable ? b : 256 + extra++), b);
        }

        JSONObject gen = new JSONObject(generation);
        JSONObject conf = new JSONObject(config);
        suppress = numbers(gen, conf, "suppress_tokens");
        beginSuppress = numbers(gen, conf, "begin_suppress_tokens");
        maxInitial = gen.optInt("max_initial_timestamp_index", 50);

        sot = id("<|startoftranscript|>");
        eot = id("<|endoftext|>");
        transcribe = ids.containsKey("<|transcribe|>") ? ids.get("<|transcribe|>") : -1;
        noTimestamps = id("<|notimestamps|>");
        firstTimestamp = noTimestamps + 1;
        Integer quiet = ids.get("<|nocaptions|>") != null ? ids.get("<|nocaptions|>") : ids.get("<|nospeech|>");
        nobody = quiet != null ? quiet : -1;
        multilingual = ids.containsKey("<|fa|>") && transcribe >= 0;

        int count = 0;
        long h = 0;
        long d = 0;
        for (String name : decoder.getInputNames()) {
            if (name.startsWith("past_key_values.") && name.endsWith(".decoder.key")) {
                count++;
                long[] shape = ((TensorInfo) decoder.getInputInfo().get(name).getInfo()).getShape();
                h = shape[1];
                d = shape[3];
            }
        }
        layers = count;
        heads = h;
        dim = d;
        wantsCacheFlag = decoder.getInputNames().contains("use_cache_branch");

        for (int i = 0; i < N_FFT; i++) {
            window[i] = (float) (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N_FFT));
            cos[i] = Math.cos(2 * Math.PI * i / N_FFT);
            sin[i] = Math.sin(2 * Math.PI * i / N_FFT);
        }
        melFilters();
    }

    private int id(String token) throws JSONException {
        Integer id = ids.get(token);
        if (id == null) throw new JSONException("the model's token list has no " + token);
        return id;
    }

    private static int[] numbers(JSONObject first, JSONObject second, String key) {
        JSONArray a = first.optJSONArray(key);
        if (a == null) a = second.optJSONArray(key);
        if (a == null) return new int[0];
        int[] out = new int[a.length()];
        for (int i = 0; i < out.length; i++) out[i] = a.optInt(i);
        return out;
    }

    @Override
    public void close() {
        try {
            encoder.close();
            decoder.close();
        } catch (OrtException ignored) {
            // nothing left to free
        }
    }

    /**
     * Writes down at most 30 seconds of sound. `language` null with `candidates` given: the language is
     * detected first, and `fallback` is used when the detection is unsure.
     */
    Result hear(float[] pcm, String language, String[] candidates, String fallback) throws OrtException {
        double seconds = Math.min(pcm.length, SAMPLES) / (double) SAMPLE_RATE;
        Result out = new Result();
        try (
            OnnxTensor input = OnnxTensor.createTensor(env, FloatBuffer.wrap(mel(pcm)), new long[] { 1, MELS, FRAMES });
            OrtSession.Result encoded = encoder.run(Collections.singletonMap("input_features", input))
        ) {
            OnnxTensor hidden = (OnnxTensor) encoded.get(0);
            List<Integer> prompt = new ArrayList<>();
            prompt.add(sot);
            if (multilingual) {
                String use = language;
                if (use == null && candidates != null && candidates.length > 0) {
                    detect(hidden, candidates, out);
                    if (out.prob < 0.45 && fallback != null) out.lang = fallback;
                    use = out.lang;
                }
                if (use == null) use = "en";
                if (!ids.containsKey("<|" + use + "|>")) use = "en";
                out.lang = use;
                prompt.add(ids.get("<|" + use + "|>"));
                prompt.add(transcribe);
            }
            List<Integer> written = decode(hidden, prompt, out);
            // music or noise: the model would make words up (Whisper's own rule for leaving it out)
            boolean invented = (out.noSpeech > 0.6 && out.sure < -1) || (out.noSpeech > 0.85 && out.looped);
            if (!invented) write(written, seconds, out.lines);
        }
        return out;
    }

    private void detect(OnnxTensor hidden, String[] candidates, Result out) throws OrtException {
        try (Step step = new Step(hidden)) {
            float[] logits = step.next(new long[] { sot });
            double max = -Double.MAX_VALUE;
            for (String c : candidates) {
                Integer id = ids.get("<|" + c + "|>");
                if (id != null) max = Math.max(max, logits[id]);
            }
            double sum = 0;
            double best = 0;
            for (String c : candidates) {
                Integer id = ids.get("<|" + c + "|>");
                if (id == null) continue;
                double p = Math.exp(logits[id] - max);
                sum += p;
                if (p > best) {
                    best = p;
                    out.lang = c;
                }
            }
            out.prob = sum > 0 ? best / sum : 0;
        }
    }

    /** One run of the decoder, keeping what it needs to carry on from there. */
    private final class Step implements AutoCloseable {

        private final OnnxTensor hidden;
        private OrtSession.Result first;
        private OrtSession.Result last;
        /** The logits of the first position of the first run. */
        float[] opening;

        Step(OnnxTensor hidden) {
            this.hidden = hidden;
        }

        float[] next(long[] input) throws OrtException {
            boolean cached = last != null;
            Map<String, OnnxTensor> feed = new HashMap<>();
            List<OnnxTensor> made = new ArrayList<>();
            try {
                OnnxTensor in = OnnxTensor.createTensor(env, LongBuffer.wrap(input), new long[] { 1, input.length });
                made.add(in);
                feed.put("input_ids", in);
                feed.put("encoder_hidden_states", hidden);
                if (wantsCacheFlag) {
                    OnnxTensor flag = OnnxTensor.createTensor(env, new boolean[] { cached });
                    made.add(flag);
                    feed.put("use_cache_branch", flag);
                }
                for (int layer = 0; layer < layers; layer++) {
                    for (String part : new String[] { "decoder.key", "decoder.value", "encoder.key", "encoder.value" }) {
                        String name = "past_key_values." + layer + "." + part;
                        if (!cached) {
                            OnnxTensor empty = OnnxTensor.createTensor(env, FloatBuffer.allocate(0), new long[] { 1, heads, 0, dim });
                            made.add(empty);
                            feed.put(name, empty);
                        } else {
                            // what the sound looks like to the decoder is worked out once, on the first run
                            OrtSession.Result from = part.startsWith("encoder") ? first : last;
                            OnnxValue value = from.get("present." + layer + "." + part).get();
                            feed.put(name, (OnnxTensor) value);
                        }
                    }
                }
                OrtSession.Result result = decoder.run(feed);
                if (last != null && last != first) last.close();
                if (first == null) first = result;
                last = result;

                OnnxTensor logits = (OnnxTensor) result.get("logits").get();
                long[] shape = logits.getInfo().getShape();
                int length = (int) shape[1];
                int vocab = (int) shape[2];
                FloatBuffer all = logits.getFloatBuffer();
                float[] out = new float[vocab];
                if (!cached) {
                    opening = new float[vocab];
                    all.get(opening);
                }
                all.position((length - 1) * vocab);
                all.get(out);
                return out;
            } finally {
                for (OnnxTensor t : made) t.close();
            }
        }

        @Override
        public void close() {
            if (last != null && last != first) last.close();
            if (first != null) first.close();
        }
    }

    private List<Integer> decode(OnnxTensor hidden, List<Integer> prompt, Result result) throws OrtException {
        List<Integer> out = new ArrayList<>();
        // the words alone: the time marks between them would hide a repetition
        List<Integer> words = new ArrayList<>();
        long[] input = new long[prompt.size()];
        for (int i = 0; i < input.length; i++) input[i] = prompt.get(i);
        try (Step step = new Step(hidden)) {
            float[] v = step.next(input);
            if (nobody >= 0) result.noSpeech = Math.exp(chance(step.opening, nobody));
            double sum = 0;
            int chosen = 0;
            while (out.size() < MAX_NEW) {
                int t = pick(v, out);
                sum += chance(v, t);
                result.sure = sum / ++chosen;
                if (t == eot) break;
                out.add(t);
                if (t < eot) {
                    words.add(t);
                    if (looping(words)) {
                        result.looped = true;
                        break;
                    }
                }
                v = step.next(new long[] { t });
            }
        }
        return out;
    }

    /** The logarithm of the probability of `token` among these scores. */
    private static double chance(float[] v, int token) {
        double max = -Double.MAX_VALUE;
        for (float x : v) if (x > max) max = x;
        double all = 0;
        for (float x : v) if (x != Float.NEGATIVE_INFINITY) all += Math.exp(x - max);
        return v[token] - max - Math.log(all);
    }

    /** Greedy choice with Whisper's rules for the time marks (they come in pairs and never go back). */
    private int pick(float[] v, List<Integer> out) {
        final float no = Float.NEGATIVE_INFINITY;
        int n = v.length;
        for (int t : suppress) if (t >= 0 && t < n) v[t] = no;
        if (out.isEmpty()) for (int t : beginSuppress) if (t >= 0 && t < n) v[t] = no;
        v[noTimestamps] = no;

        boolean lastWas = !out.isEmpty() && out.get(out.size() - 1) >= firstTimestamp;
        boolean beforeWas = out.size() < 2 || out.get(out.size() - 2) >= firstTimestamp;
        if (lastWas) {
            if (beforeWas) for (int t = firstTimestamp; t < n; t++) v[t] = no;
            else for (int t = 0; t < eot; t++) v[t] = no;
        }
        for (int i = out.size() - 1; i >= 0; i--) {
            if (out.get(i) >= firstTimestamp) {
                int limit = lastWas && !beforeWas ? out.get(i) : out.get(i) + 1;
                for (int t = firstTimestamp; t < Math.min(limit, n); t++) v[t] = no;
                break;
            }
        }
        if (out.isEmpty()) {
            for (int t = 0; t < firstTimestamp; t++) v[t] = no;
            for (int t = firstTimestamp + maxInitial + 1; t < n; t++) v[t] = no;
        }

        int best = eot;
        float max = no;
        for (int t = 0; t < n; t++) {
            if (v[t] > max) {
                max = v[t];
                best = t;
            }
        }
        // a time mark wins when all of them together are likelier than the best word
        if (best < firstTimestamp) {
            double marks = 0;
            int mark = -1;
            float top = no;
            for (int t = firstTimestamp; t < n; t++) {
                if (v[t] == no) continue;
                marks += Math.exp(v[t] - max);
                if (v[t] > top) {
                    top = v[t];
                    mark = t;
                }
            }
            if (mark >= 0 && marks > 1) best = mark;
        }
        return best;
    }

    /** The same few words again and again: the model is stuck, stop there. */
    private static boolean looping(List<Integer> words) {
        int size = words.size();
        for (int k = 1; k <= 12 && 4 * k <= size; k++) {
            boolean same = true;
            for (int i = 0; same && i < 3 * k; i++) same = words.get(size - 1 - i).equals(words.get(size - 1 - i - k));
            if (same) return true;
        }
        return false;
    }

    private void write(List<Integer> out, double seconds, List<Line> lines) {
        List<Integer> words = new ArrayList<>();
        double start = 0;
        double end = 0;
        for (int t : out) {
            if (t >= firstTimestamp) {
                double time = (t - firstTimestamp) * 0.02;
                if (words.isEmpty()) start = time;
                else {
                    add(lines, start, time, words, seconds);
                    end = time;
                    start = time;
                }
            } else if (t < eot) {
                words.add(t);
            }
        }
        if (!words.isEmpty()) add(lines, Math.max(start, end), seconds, words, seconds);
    }

    private void add(List<Line> lines, double start, double end, List<Integer> words, double seconds) {
        String text = text(words).trim();
        words.clear();
        if (text.isEmpty() || start >= seconds) return;
        lines.add(new Line(start, Math.max(start + 0.3, Math.min(end, seconds)), text));
    }

    private String text(List<Integer> words) {
        java.io.ByteArrayOutputStream raw = new java.io.ByteArrayOutputStream();
        for (int t : words) {
            if (t >= tokens.length || tokens[t] == null) continue;
            for (int i = 0; i < tokens[t].length(); i++) {
                Integer b = bytes.get(tokens[t].charAt(i));
                if (b != null) raw.write(b);
            }
        }
        return new String(raw.toByteArray(), StandardCharsets.UTF_8).replace("\uFFFD", "");
    }

    /* ── sound -> the picture of sound the model reads (80 mel bands, 100 frames a second) ── */

    private void melFilters() {
        double[] points = new double[MELS + 2];
        double top = toMel(8000);
        for (int i = 0; i < points.length; i++) points[i] = toHz(top * i / (MELS + 1));
        for (int m = 0; m < MELS; m++) {
            double left = points[m];
            double mid = points[m + 1];
            double right = points[m + 2];
            for (int k = 0; k < BINS; k++) {
                double f = k * (double) SAMPLE_RATE / N_FFT;
                double w = Math.max(0, Math.min((f - left) / (mid - left), (right - f) / (right - mid)));
                filters[m][k] = w * 2 / (right - left);
            }
        }
    }

    private static double toMel(double hz) {
        return hz < 1000 ? hz * 3 / 200 : 15 + Math.log(hz / 1000) * 27 / Math.log(6.4);
    }

    private static double toHz(double mel) {
        return mel < 15 ? mel * 200 / 3 : 1000 * Math.exp((mel - 15) * Math.log(6.4) / 27);
    }

    float[] mel(float[] pcm) {
        int used = Math.min(pcm.length, SAMPLES);
        int pad = N_FFT / 2;
        double[][] bands = new double[MELS][FRAMES];
        double loudest = -10;
        double[] frame = new double[N_FFT];
        double[] re = new double[N_FFT];
        double[] im = new double[N_FFT];
        double[] power = new double[BINS];
        for (int f = 0; f < FRAMES; f++) {
            int from = f * HOP - pad;
            if (from >= used) {
                // silence after the end of the sound
                for (int m = 0; m < MELS; m++) bands[m][f] = -10;
                continue;
            }
            for (int i = 0; i < N_FFT; i++) {
                int at = from + i;
                if (at < 0) at = -at; // mirrored at the start, as the model was trained
                frame[i] = at < used ? pcm[at] * window[i] : 0;
            }
            fft(frame, 0, 1, N_FFT, re, im, 0);
            for (int k = 0; k < BINS; k++) power[k] = re[k] * re[k] + im[k] * im[k];
            for (int m = 0; m < MELS; m++) {
                double sum = 0;
                for (int k = 0; k < BINS; k++) sum += filters[m][k] * power[k];
                double v = Math.log10(Math.max(sum, 1e-10));
                bands[m][f] = v;
                if (v > loudest) loudest = v;
            }
        }
        float[] out = new float[MELS * FRAMES];
        for (int m = 0; m < MELS; m++) {
            for (int f = 0; f < FRAMES; f++) {
                out[m * FRAMES + f] = (float) ((Math.max(bands[m][f], loudest - 8) + 4) / 4);
            }
        }
        return out;
    }

    /** Fourier transform of `n` samples taken every `step` from `start`, written at `at`. */
    private void fft(double[] x, int start, int step, int n, double[] re, double[] im, int at) {
        if (n % 2 != 0) {
            int turn = N_FFT / n;
            for (int k = 0; k < n; k++) {
                double r = 0;
                double i = 0;
                for (int j = 0; j < n; j++) {
                    int a = (int) ((long) j * k % n) * turn;
                    r += x[start + j * step] * cos[a];
                    i -= x[start + j * step] * sin[a];
                }
                re[at + k] = r;
                im[at + k] = i;
            }
            return;
        }
        int half = n / 2;
        fft(x, start, step * 2, half, re, im, at);
        fft(x, start + step, step * 2, half, re, im, at + half);
        int turn = N_FFT / n;
        for (int k = 0; k < half; k++) {
            double wr = cos[k * turn];
            double wi = -sin[k * turn];
            double or = re[at + half + k];
            double oi = im[at + half + k];
            double tr = wr * or - wi * oi;
            double ti = wr * oi + wi * or;
            double er = re[at + k];
            double ei = im[at + k];
            re[at + k] = er + tr;
            im[at + k] = ei + ti;
            re[at + half + k] = er - tr;
            im[at + half + k] = ei - ti;
        }
    }
}
