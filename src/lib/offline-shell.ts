/** Saves every screen of the app on the phone, including ones that haven't been opened yet. */
let warmed = false;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function warmOfflineShell(router: any): Promise<void> {
  if (warmed || !("serviceWorker" in navigator) || !navigator.onLine) return;
  warmed = true;
  try {
    performance.setResourceTimingBufferSize?.(1000);
    const registration = await navigator.serviceWorker.ready;
    for (const route of Object.values(router.routesById)) await router.loadRouteChunk(route);
    const fromPage = performance.getEntriesByType("resource").map((e) => e.name);
    const tags = Array.from(document.querySelectorAll<HTMLElement>("script[src],link[href]"))
      .map((el) => (el as HTMLScriptElement).src || (el as HTMLLinkElement).href);
    const urls = [...new Set([...fromPage, ...tags])].filter((u) => u.startsWith(location.origin));
    registration.active?.postMessage({ type: "warm", urls });
  } catch {
    warmed = false; // try again on the next reconnect
  }
}
