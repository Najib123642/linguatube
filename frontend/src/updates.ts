/**
 * The app's own updates (Android only). The GitHub build publishes update.json next to the APK; a newer
 * web part is installed by the native side (Updates.java), which only needs the whole APK again when the
 * Java code or a big file changed.
 */
import { useSyncExternalStore } from "react";
import { CapacitorHttp } from "@capacitor/core";
import { APK_URL, APP, BUILD, NATIVE_LEVEL, UPDATE_URL } from "./app";
import { Native } from "./native";

interface Latest { version: number; native: number; size: number; sha256: string; url: string }

export interface UpdateState {
  status: "idle" | "checking" | "latest" | "available" | "installing" | "failed" | "offline";
  version?: number;
  size?: number;
  /** a small update is not enough: the whole APK has to be downloaded */
  full?: boolean;
  percent?: number;
}

let state: UpdateState = { status: "idle" };
let latest: Latest | null = null;
const listeners = new Set<() => void>();
const set = (next: UpdateState) => {
  state = next;
  listeners.forEach((l) => l());
};

export const useUpdate = () =>
  useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);

export async function checkForUpdate() {
  if (!APP || state.status === "checking" || state.status === "installing") return;
  set({ status: "checking" });
  try {
    const got = await CapacitorHttp.get({ url: UPDATE_URL, connectTimeout: 20_000, readTimeout: 30_000 });
    if (got.status !== 200) throw new Error(`update ${got.status}`);
    latest = (typeof got.data === "string" ? JSON.parse(got.data) : got.data) as Latest;
    if (!(latest.version > BUILD)) return set({ status: "latest" });
    set({ status: "available", version: latest.version, size: latest.size, full: latest.native > NATIVE_LEVEL });
  } catch {
    set({ status: "offline" });
  }
}

export async function installUpdate() {
  if (!latest || state.status === "installing") return;
  if (state.full) {
    window.location.href = APK_URL; // opens the phone's browser, which downloads it
    return;
  }
  const info = { version: latest.version, size: latest.size };
  set({ status: "installing", ...info, percent: 0 });
  const watch = await Native.addListener("updateProgress", ({ percent }) => set({ status: "installing", ...info, percent }));
  try {
    await Native.installUpdate({ url: latest.url, sha256: latest.sha256, version: latest.version });
    // the page is reloaded by the native side now
  } catch (e) {
    const needsApk = (e as { code?: string }).code === "needs-apk";
    set(needsApk ? { status: "available", ...info, full: true } : { status: "failed", ...info });
  } finally {
    void watch.remove();
  }
}

/** Once, when the app starts: tell the native side this page works, then look for something newer. */
export function startUpdates() {
  if (!APP) return;
  void Native.ready().catch(() => {});
  void checkForUpdate();
}
