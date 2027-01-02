/**
 * Only used by the Android app (built with VITE_ANDROID=1); on the website `APP` is false and
 * nothing here runs. The native side is android/app/src/main/java/com/najib/linguatube/.
 */
import { CapacitorHttp, registerPlugin } from "@capacitor/core";
import { APP, APP_API } from "./app";

export { APP };

interface LinguaNative {
  lastPicked(): Promise<{ files: { uri: string; name: string; size: number }[] }>;
  reopen(o: { uri: string }): Promise<{ ok: boolean }>;
  release(o: { uri: string }): Promise<void>;
  saveText(o: { name: string; mime: string; text: string }): Promise<{ saved: boolean }>;
  speak(o: { text: string; lang: string; rate: number }): Promise<void>;
  stopSpeaking(): Promise<void>;
  keepScreenOn(o: { on: boolean }): Promise<void>;
  appInfo(): Promise<{ nativeLevel: number }>;
  ready(): Promise<void>;
  installUpdate(o: { url: string; sha256: string; version: number }): Promise<void>;
  modelFiles(): Promise<{ root: string; files: { name: string; size: number }[] }>;
  modelFetch(o: { url: string; name: string }): Promise<void>;
  modelCancel(o: { name: string }): Promise<void>;
  modelWrite(o: { name: string; data: string; offset: number; total: number }): Promise<void>;
  modelDelete(o: { model: string }): Promise<void>;
  /** Speech to text on several cores; an empty `audio` only loads the model. */
  asrRun(o: { model: string; audio: string; language?: string; candidates?: string[]; fallback?: string }): Promise<{ lines: { start: number; end: number; text: string }[]; lang?: string; prob?: number }>;
  asrRelease(): Promise<void>;
  addListener(event: "modelProgress", cb: (e: { name: string; done: number; total: number }) => void): Promise<{ remove(): Promise<void> }>;
  addListener(event: "updateProgress", cb: (e: { percent: number }) => void): Promise<{ remove(): Promise<void> }>;
}

export const Native = registerPlugin<LinguaNative>("LinguaNative");

const holds = new Set<string>();
/** Keep the screen on while something is running; off again when nothing needs it. */
export function holdScreenInApp(why: "jobs" | "download" | "model", on: boolean) {
  if (on) holds.add(why);
  else holds.delete(why);
  void Native.keepScreenOn({ on: holds.size > 0 }).catch(() => {});
}

/** `fetch` to our API. Inside the app the request is made natively, so the website needs no CORS rules. */
export async function apiFetch(base: string, path: string, init: RequestInit = {}): Promise<Response> {
  if (!APP) return fetch(`${base}${path}`, init);
  const headers = Object.fromEntries(new Headers(init.headers).entries());
  const got = await CapacitorHttp.request({
    url: `${APP_API}${path}`,
    method: init.method ?? "GET",
    headers,
    data: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
    connectTimeout: 20_000,
    readTimeout: 30_000,
  });
  const text = typeof got.data === "string" ? got.data : JSON.stringify(got.data);
  const empty = got.status === 204 || got.status === 304;
  return new Response(empty ? null : text, { status: got.status, headers: got.headers });
}
