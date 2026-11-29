// New versions of the POS. After a publish, the browser installs the new service worker, which saves the new build's
// files and takes over; this page is still running the old code until it reloads. We notice that moment and offer
// "New version ready, tap to update", or reload by ourselves once the screen is idle with no order open.
import { useEffect, useState } from "react";

/** How often to ask the server for a new version (the browser only checks by itself on a page load). */
export const UPDATE_CHECK_MS = 10 * 60_000;
/** A screen left alone this long, with no order open, updates by itself. */
export const IDLE_UPDATE_MS = 60_000;

let ready = false;
const listeners = new Set<(r: boolean) => void>();
function markReady() {
  if (ready) return;
  ready = true;
  listeners.forEach((f) => f(true));
}

/** Registers the service worker and watches for a new version. Called once, from main.tsx. */
export function watchForUpdates(sw: ServiceWorkerContainer | undefined = navigator.serviceWorker) {
  if (!sw) return;
  // The first install on a device also "takes over", but that page already has the newest code.
  const hadController = !!sw.controller;
  sw.addEventListener("controllerchange", () => {
    if (hadController) markReady();
  });
  void sw.register("/pos/sw.js", { scope: "/pos/" }).then((reg) => {
    const check = () => void reg.update().catch(() => {});
    window.setInterval(check, UPDATE_CHECK_MS);
    window.addEventListener("online", check);
  }).catch(() => {});
}

/** True once a new version is installed and waiting for this page to reload. */
export function useUpdateReady(): boolean {
  const [r, setR] = useState(ready);
  useEffect(() => {
    listeners.add(setR);
    return () => void listeners.delete(setR);
  }, []);
  return r;
}

/**
 * Should a waiting update load now, by itself? Only when the screen has been left alone for a while and no order
 * is open on it, so nobody is ever interrupted mid-bill. (Held and unsent bills are saved on the device either way.)
 */
export function shouldAutoUpdate(o: { ready: boolean; idleMs: number; orderOpen: boolean }): boolean {
  return o.ready && !o.orderOpen && o.idleMs >= IDLE_UPDATE_MS;
}

/** Reloads the POS: the newest version when one is waiting, otherwise the same one, fresh. */
export async function reloadApp() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration("/pos/");
    await Promise.race([reg?.update(), new Promise((r) => setTimeout(r, 3000))]);
  } catch {
    // Offline or no worker: reload anyway, the saved copy opens.
  }
  location.reload();
}

/** For tests. */
export const _resetUpdate = () => { ready = false; };
export const _markReady = markReady;
