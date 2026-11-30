// La memoria del diario vive en este dispositivo (IndexedDB), no en el servidor:
// cada tablet o celular tiene su propio diario.
//  - paginas:  { id, transcripcion, respuesta }
//  - trazos:   tus trazos de cada página (para "muéstrame lo que escribí...")
//  - cosas:    la historia (acto, revelación)
//  - registro: cada página con la respuesta cruda del modelo, para revisar

(() => {
  "use strict";
  const MAX_PAGINAS = 400; // como riddle
  let bd = null;

  function abrir() {
    if (!bd) {
      bd = new Promise((resolve, reject) => {
        const r = indexedDB.open("diario", 1);
        r.onupgradeneeded = () => {
          const d = r.result;
          d.createObjectStore("paginas", { keyPath: "id" });
          d.createObjectStore("trazos");
          d.createObjectStore("cosas");
          d.createObjectStore("registro", { autoIncrement: true });
        };
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      // Pedir que el navegador no lo borre por falta de espacio o de uso
      navigator.storage?.persist?.().catch(() => {});
    }
    return bd;
  }

  async function operar(almacenes, modo, fn) {
    const d = await abrir();
    return new Promise((resolve, reject) => {
      const t = d.transaction(almacenes, modo);
      let resultado;
      const pedido = fn(t);
      t.oncomplete = () => resolve(pedido && "result" in pedido ? pedido.result : resultado);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }

  const Memoria = {
    async paginas() {
      const todas = (await operar("paginas", "readonly", (t) => t.objectStore("paginas").getAll())) || [];
      return todas.sort((a, b) => a.id - b.id);
    },

    async guardarPagina(entrada, trazos) {
      const todas = await Memoria.paginas();
      const sobran = todas.length + 1 - MAX_PAGINAS;
      await operar(["paginas", "trazos"], "readwrite", (t) => {
        t.objectStore("paginas").put(entrada);
        if (trazos) t.objectStore("trazos").put(trazos, entrada.id);
        for (let i = 0; i < sobran; i++) {
          t.objectStore("paginas").delete(todas[i].id);
          t.objectStore("trazos").delete(todas[i].id);
        }
      });
    },

    trazos(id) {
      return operar("trazos", "readonly", (t) => t.objectStore("trazos").get(id));
    },

    async historia() {
      return (await operar("cosas", "readonly", (t) => t.objectStore("cosas").get("historia"))) || null;
    },

    guardarHistoria(historia) {
      return operar("cosas", "readwrite", (t) => { t.objectStore("cosas").put(historia, "historia"); });
    },

    async registrar(entrada) {
      await operar("registro", "readwrite", (t) => { t.objectStore("registro").add(entrada); });
      // Las últimas 500 páginas alcanzan
      const claves = await operar("registro", "readonly", (t) => t.objectStore("registro").getAllKeys());
      if (claves && claves.length > 500) {
        await operar("registro", "readwrite", (t) => {
          for (const k of claves.slice(0, claves.length - 500)) t.objectStore("registro").delete(k);
        });
      }
    },

    registro() {
      return operar("registro", "readonly", (t) => t.objectStore("registro").getAll());
    },

    // Olvidar: se van las páginas, los trazos y la historia; el registro queda
    olvidar() {
      return operar(["paginas", "trazos", "cosas"], "readwrite", (t) => {
        t.objectStore("paginas").clear();
        t.objectStore("trazos").clear();
        t.objectStore("cosas").clear();
      });
    },
  };

  window.Memoria = Memoria;
})();
