// Service worker mínimo: permite instalar la web como app.
// No cachea nada; el diario necesita conexión para responder.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
