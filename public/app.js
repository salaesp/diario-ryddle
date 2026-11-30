// Diario de Ryddle: cliente web para tablet.
// Escribís con el lápiz, después de una pausa el diario "se toma" la tinta
// y responde en cursiva, letra por letra.

(() => {
  "use strict";

  // ---------- configuración ----------
  const TINTA_USUARIO = "#1b2440";
  const TINTA_DIARIO = "#1d1a2b";
  const FUENTE = '"Dancing Script"';

  const guardado = leerLocal("diario.opciones", {});
  const opciones = {
    velocidad: guardado.velocidad ?? 45,   // ms por letra
    espera: guardado.espera ?? 2.8,        // segundos sin escribir antes de leer
    palma: guardado.palma ?? true,         // ignorar el dedo si hay lápiz
  };
  let clave = leerLocal("diario.clave", "");

  // ---------- elementos ----------
  const $ = (id) => document.getElementById(id);
  const tapa = $("tapa");
  const pagina = $("pagina");
  const cTinta = $("lienzo-tinta");
  const cResp = $("lienzo-respuesta");
  const cRec = $("lienzo-recuerdo");
  const gota = $("gota");

  let W = 0, H = 0, DPR = 1;
  const ctxTinta = cTinta.getContext("2d");
  const ctxResp = cResp.getContext("2d");
  const ctxRec = cRec.getContext("2d");

  // ---------- estado ----------
  // abierto: "escribiendo" | "pensando" | "respondiendo" | "mostrando"
  let estado = "cerrado";
  let trazos = [];          // [{ pts: [[x, y, presion], ...] }]
  let trazoActual = null;
  let punteroActivo = null;
  let vioLapiz = false;
  let temporizador = null;
  let temporizadorDesvanecer = null;
  let animacion = null;
  let resolverAnimacion = null;

  // ---------- tamaño ----------
  function ajustar() {
    DPR = Math.min(window.devicePixelRatio || 1, 3);
    W = window.innerWidth;
    H = window.innerHeight;
    for (const c of [cTinta, cResp, cRec]) {
      c.width = Math.round(W * DPR);
      c.height = Math.round(H * DPR);
      c.getContext("2d").setTransform(DPR, 0, 0, DPR, 0, 0);
    }
    redibujarTinta();
  }
  window.addEventListener("resize", ajustar);

  // ---------- tapa ----------
  tapa.addEventListener("click", abrir);

  async function abrir() {
    if (estado !== "cerrado") return;
    tapa.classList.add("abriendo");
    pagina.classList.remove("oculta");
    ajustar();
    setTimeout(() => tapa.classList.add("oculta"), 1100);
    estado = "escribiendo";
    pantallaCompleta();
    document.fonts.load(`40px ${FUENTE}`).catch(() => {});
    // Verificar la clave al abrir, así no se pierde la primera página
    try { await api("/api/estado"); } catch (e) { console.warn(e); }
  }

  function cerrar() {
    cancelarTodo();
    estado = "cerrado";
    tapa.classList.remove("oculta");
    requestAnimationFrame(() => tapa.classList.remove("abriendo"));
    setTimeout(() => pagina.classList.add("oculta"), 1100);
  }

  function pantallaCompleta() {
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) {
      el.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
    }
  }

  // ---------- lápiz ----------
  cTinta.addEventListener("pointerdown", alApoyar);
  cTinta.addEventListener("pointermove", alMover);
  cTinta.addEventListener("pointerup", alLevantar);
  cTinta.addEventListener("pointercancel", alLevantar);
  cTinta.addEventListener("contextmenu", (e) => e.preventDefault());

  function aceptar(e) {
    if (e.pointerType === "pen") vioLapiz = true;
    if (opciones.palma && vioLapiz && e.pointerType === "touch") return false;
    return true;
  }

  function alApoyar(e) {
    if (!aceptar(e)) return;
    if (estado === "pensando") return;
    if (estado === "respondiendo" || estado === "mostrando") {
      // Empezar a escribir borra la respuesta, como en el diario
      cancelarAnimacion();
      desvanecer(cResp);
      desvanecer(cRec);
      estado = "escribiendo";
    }
    if (punteroActivo !== null) return;
    e.preventDefault();
    punteroActivo = e.pointerId;
    cTinta.setPointerCapture(e.pointerId);
    clearTimeout(temporizador);
    cTinta.classList.remove("desvanecer");
    trazoActual = { pts: [punto(e)] };
    trazos.push(trazoActual);
    dibujarPunto(ctxTinta, trazoActual.pts[0], TINTA_USUARIO, 1);
  }

  function alMover(e) {
    if (e.pointerId !== punteroActivo || !trazoActual) return;
    e.preventDefault();
    const eventos = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of eventos) {
      const p = punto(ev);
      const pts = trazoActual.pts;
      const ant = pts[pts.length - 1];
      if (Math.hypot(p[0] - ant[0], p[1] - ant[1]) < 0.8) continue;
      pts.push(p);
      dibujarSegmento(ctxTinta, pts, pts.length - 1, TINTA_USUARIO, 1);
    }
  }

  function alLevantar(e) {
    if (e.pointerId !== punteroActivo) return;
    punteroActivo = null;
    trazoActual = null;
    clearTimeout(temporizador);
    temporizador = setTimeout(leerPagina, opciones.espera * 1000);
  }

  function punto(e) {
    let p = e.pressure;
    if (e.pointerType !== "pen" || !p) p = 0.5;
    return [e.clientX, e.clientY, p];
  }

  function grosor(p, escala) {
    return (1.2 + p * 3.2) * escala;
  }

  function dibujarPunto(ctx, p, color, escala) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(p[0], p[1], grosor(p[2], escala) / 2, 0, Math.PI * 2);
    ctx.fill();
  }

  function dibujarSegmento(ctx, pts, i, color, escala) {
    const a = pts[i - 1], b = pts[i];
    const z = pts[i - 2] || a;
    ctx.strokeStyle = color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = grosor((a[2] + b[2]) / 2, escala);
    ctx.beginPath();
    // Suavizado con puntos medios
    const m1 = [(z[0] + a[0]) / 2, (z[1] + a[1]) / 2];
    const m2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    ctx.moveTo(i > 1 ? m1[0] : a[0], i > 1 ? m1[1] : a[1]);
    ctx.quadraticCurveTo(a[0], a[1], m2[0], m2[1]);
    ctx.stroke();
  }

  function redibujarTinta() {
    ctxTinta.clearRect(0, 0, W, H);
    for (const t of trazos) dibujarTrazo(ctxTinta, t.pts, TINTA_USUARIO, 1);
  }

  function dibujarTrazo(ctx, pts, color, escala) {
    if (!pts.length) return;
    dibujarPunto(ctx, pts[0], color, escala);
    for (let i = 1; i < pts.length; i++) dibujarSegmento(ctx, pts, i, color, escala);
  }

  // ---------- leer la página ----------
  function cajaDe(lista) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const t of lista) for (const [x, y] of t.pts) {
      if (x < x0) x0 = x; if (y < y0) y0 = y;
      if (x > x1) x1 = x; if (y > y1) y1 = y;
    }
    return { x0, y0, x1, y1 };
  }

  function imagenDe(lista, caja) {
    const pad = 24;
    const w = caja.x1 - caja.x0 + pad * 2;
    const h = caja.y1 - caja.y0 + pad * 2;
    const escala = Math.min(2, 1024 / Math.max(w, h));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * escala));
    c.height = Math.max(1, Math.round(h * escala));
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.setTransform(escala, 0, 0, escala, (pad - caja.x0) * escala, (pad - caja.y0) * escala);
    for (const t of lista) dibujarTrazo(ctx, t.pts, "#000", 1.1);
    return c.toDataURL("image/png");
  }

  function trazosNormalizados(lista) {
    // Relativos al ancho de la pantalla, para poder mostrarlos en otro tamaño
    const r = (v) => Math.round(v * 10000) / 10000;
    return lista.map((t) => {
      const out = [];
      let ant = null;
      for (const p of t.pts) {
        if (ant && Math.hypot(p[0] - ant[0], p[1] - ant[1]) < 2.5) continue;
        out.push([r(p[0] / W), r(p[1] / W), Math.round(p[2] * 100) / 100]);
        ant = p;
      }
      return out;
    });
  }

  async function leerPagina() {
    if (estado !== "escribiendo" || !trazos.length || punteroActivo !== null) return;
    estado = "pensando";
    const lista = trazos;
    trazos = [];
    const caja = cajaDe(lista);
    const imagen = imagenDe(lista, caja);
    const normal = trazosNormalizados(lista);

    // La página se toma la tinta
    cTinta.classList.add("desvanecer");
    setTimeout(() => {
      if (!trazos.length) ctxTinta.clearRect(0, 0, W, H);
      cTinta.classList.remove("desvanecer");
      redibujarTinta();
    }, 1700);

    const yInicio = Math.max(caja.y0, 0);
    mostrarGota(margen(), yInicio + tamFuente() * 0.6);

    try {
      const r = await api("/api/pagina", { imagen, trazos: normal });
      ocultarGota();
      if (r.pagina && r.pagina.trazos) {
        await mostrarRecuerdo(r.pagina);
      } else {
        await escribir(r.respuesta || "...", yInicio);
      }
    } catch (err) {
      console.error(err);
      ocultarGota();
      await escribir("La tinta se corrió... ¿podrías escribirlo otra vez?", yInicio);
    }
  }

  // ---------- API ----------
  async function api(ruta, cuerpo) {
    for (let intento = 0; intento < 3; intento++) {
      const res = await fetch(ruta, {
        method: cuerpo ? "POST" : "GET",
        headers: { "content-type": "application/json", "x-diario-clave": clave },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      });
      if (res.status === 401) {
        clave = await pedirClave();
        continue;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detalle || data.error || `HTTP ${res.status}`);
      return data;
    }
    throw new Error("clave incorrecta");
  }

  function pedirClave() {
    return new Promise((resolve) => {
      const dlg = $("dialogo-clave");
      const input = $("input-clave");
      input.value = "";
      dlg.addEventListener("close", () => {
        const v = input.value;
        escribirLocal("diario.clave", v);
        resolve(v);
      }, { once: true });
      dlg.showModal();
      setTimeout(() => input.focus(), 50);
    });
  }

  // ---------- escritura del diario ----------
  function tamFuente() { return Math.max(26, Math.min(48, W / 20)); }
  function margen() { return Math.max(28, W * 0.08); }

  function partirLineas(ctx, texto, ancho) {
    const lineas = [];
    for (const parrafo of String(texto).split(/\n+/)) {
      let linea = "";
      for (const palabra of parrafo.split(/\s+/).filter(Boolean)) {
        const prueba = linea ? linea + " " + palabra : palabra;
        if (ctx.measureText(prueba).width > ancho && linea) {
          lineas.push(linea);
          linea = palabra;
        } else {
          linea = prueba;
        }
      }
      if (linea) lineas.push(linea);
    }
    return lineas;
  }

  async function escribir(texto, yDeseado) {
    await document.fonts.load(`40px ${FUENTE}`).catch(() => {});
    cancelarAnimacion();
    clearTimeout(temporizadorDesvanecer);
    cResp.classList.remove("desvanecer");
    ctxResp.clearRect(0, 0, W, H);
    estado = "respondiendo";

    const fs = tamFuente();
    const lh = fs * 1.45;
    const m = margen();
    const fuente = `${fs}px ${FUENTE}`;

    // Texto completo en un lienzo aparte; después se va revelando
    const off = document.createElement("canvas");
    off.width = cResp.width;
    off.height = cResp.height;
    const octx = off.getContext("2d");
    octx.setTransform(DPR, 0, 0, DPR, 0, 0);
    octx.font = fuente;
    octx.fillStyle = TINTA_DIARIO;
    octx.textBaseline = "alphabetic";

    const lineas = partirLineas(octx, texto, W - m * 2);
    let base = Math.max(m + fs, yDeseado + fs);
    const alto = lineas.length * lh;
    if (base - fs + alto > H - m) base = Math.max(m + fs, H - m - alto + fs);

    const filas = lineas.map((linea, i) => {
      const y = base + i * lh;
      // Un poco de vaivén para que no parezca impreso
      const x = m + (Math.random() - 0.5) * fs * 0.3;
      octx.fillText(linea, x, y);
      const bordes = [x];
      for (let k = 1; k <= linea.length; k++) bordes.push(x + octx.measureText(linea.slice(0, k)).width);
      return { linea, y, top: y - lh * 0.75, bordes };
    });

    const pasos = [];
    for (const f of filas) {
      for (let k = 0; k < f.linea.length; k++) {
        const ch = f.linea[k];
        const dur = ch === " " ? opciones.velocidad * 0.4 : /[.,;:!?…]/.test(ch) ? opciones.velocidad * 2.5 : opciones.velocidad;
        pasos.push({ fila: f, x0: f.bordes[k], x1: f.bordes[k + 1], dur });
      }
    }
    const total = pasos.reduce((s, p) => s + p.dur, 0);

    await new Promise((resolve) => {
      const inicio = performance.now();
      const cuadro = (ahora) => {
        let t = ahora - inicio;
        ctxResp.clearRect(0, 0, W, H);
        let filaActual = null, xActual = 0;
        for (const p of pasos) {
          if (t <= 0) break;
          filaActual = p.fila;
          xActual = t >= p.dur ? p.x1 : p.x0 + (p.x1 - p.x0) * (t / p.dur);
          t -= p.dur;
        }
        for (const f of filas) {
          if (f === filaActual) {
            revelar(off, f.top, lh, 0, xActual + 1);
            break;
          }
          revelar(off, f.top, lh, 0, W);
        }
        if (ahora - inicio < total) {
          animacion = requestAnimationFrame(cuadro);
        } else {
          ctxResp.clearRect(0, 0, W, H);
          for (const f of filas) revelar(off, f.top, lh, 0, W);
          animacion = null;
          resolve();
        }
      };
      animacion = requestAnimationFrame(cuadro);
      resolverAnimacion = resolve;
    });

    if (estado !== "respondiendo") return;
    // Queda un rato y se desvanece
    const lectura = Math.max(7000, texto.length * 90);
    temporizadorDesvanecer = setTimeout(() => {
      desvanecer(cResp);
      estado = "escribiendo";
    }, lectura);
  }

  function revelar(off, top, alto, x0, x1) {
    const sx = Math.max(0, x0 * DPR), sy = Math.max(0, top * DPR);
    const sw = Math.max(0, Math.min(off.width, x1 * DPR) - sx);
    const sh = Math.min(off.height - sy, alto * DPR);
    if (sw <= 0 || sh <= 0) return;
    ctxResp.drawImage(off, sx, sy, sw, sh, sx / DPR, sy / DPR, sw / DPR, sh / DPR);
  }

  // ---------- recuerdos ----------
  async function mostrarRecuerdo(p) {
    cancelarAnimacion();
    clearTimeout(temporizadorDesvanecer);
    cRec.classList.remove("desvanecer");
    ctxRec.clearRect(0, 0, W, H);
    estado = "mostrando";

    await document.fonts.load(`20px ${FUENTE}`).catch(() => {});
    ctxRec.font = `${Math.round(tamFuente() * 0.6)}px ${FUENTE}`;
    ctxRec.fillStyle = "rgba(29,26,43,0.55)";
    ctxRec.fillText(p.fecha, margen(), margen() * 0.8);

    const lista = (p.trazos || []).map((t) => t.map(([x, y, pr]) => [x * W, y * W, pr]));
    const total = lista.reduce((s, t) => s + t.length, 0) || 1;
    const duracion = Math.min(5000, Math.max(1200, total * 6));

    await new Promise((resolve) => {
      const inicio = performance.now();
      let hechos = 0;
      const plano = [];
      lista.forEach((t, ti) => t.forEach((_, pi) => plano.push([ti, pi])));
      const cuadro = (ahora) => {
        const meta = Math.min(plano.length, Math.ceil(((ahora - inicio) / duracion) * plano.length));
        for (; hechos < meta; hechos++) {
          const [ti, pi] = plano[hechos];
          if (pi === 0) dibujarPunto(ctxRec, lista[ti][0], TINTA_USUARIO, 1);
          else dibujarSegmento(ctxRec, lista[ti], pi, TINTA_USUARIO, 1);
        }
        if (hechos < plano.length && estado === "mostrando") {
          animacion = requestAnimationFrame(cuadro);
        } else {
          animacion = null;
          resolve();
        }
      };
      animacion = requestAnimationFrame(cuadro);
      resolverAnimacion = resolve;
    });

    if (estado !== "mostrando") return;
    temporizadorDesvanecer = setTimeout(() => {
      desvanecer(cRec);
      estado = "escribiendo";
    }, 9000);
  }

  // ---------- utilidades ----------
  function desvanecer(canvas) {
    canvas.classList.add("desvanecer");
    const ctx = canvas.getContext("2d");
    setTimeout(() => {
      if (canvas.classList.contains("desvanecer")) {
        ctx.clearRect(0, 0, W, H);
        canvas.classList.remove("desvanecer");
      }
    }, 2300);
  }

  function cancelarAnimacion() {
    if (animacion) {
      cancelAnimationFrame(animacion);
      animacion = null;
    }
    if (resolverAnimacion) {
      const r = resolverAnimacion;
      resolverAnimacion = null;
      r();
    }
    clearTimeout(temporizadorDesvanecer);
  }

  function cancelarTodo() {
    cancelarAnimacion();
    clearTimeout(temporizador);
    trazos = [];
    for (const c of [cTinta, cResp, cRec]) c.getContext("2d").clearRect(0, 0, W, H);
    ocultarGota();
  }

  function mostrarGota(x, y) {
    gota.style.left = x + "px";
    gota.style.top = y + "px";
    gota.classList.remove("oculta");
  }
  function ocultarGota() { gota.classList.add("oculta"); }

  function leerLocal(k, def) {
    try { const v = localStorage.getItem(k); return v === null ? def : JSON.parse(v); } catch { return def; }
  }
  function escribirLocal(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch {}
  }

  // ---------- opciones ----------
  const dlgOp = $("opciones");
  const opVel = $("op-velocidad");
  const opEsp = $("op-espera");
  const opEspVal = $("op-espera-valor");
  const opPalma = $("op-palma");

  $("cinta").addEventListener("click", (e) => {
    e.stopPropagation();
    // El slider va de lento (izquierda) a rápido (derecha)
    opVel.value = 130 - opciones.velocidad;
    opEsp.value = opciones.espera;
    opEspVal.textContent = opciones.espera.toFixed(1) + " s";
    opPalma.checked = opciones.palma;
    dlgOp.showModal();
  });
  opEsp.addEventListener("input", () => { opEspVal.textContent = Number(opEsp.value).toFixed(1) + " s"; });
  dlgOp.addEventListener("close", () => {
    opciones.velocidad = 130 - Number(opVel.value);
    opciones.espera = Number(opEsp.value);
    opciones.palma = opPalma.checked;
    escribirLocal("diario.opciones", opciones);
  });
  $("op-cerrar-diario").addEventListener("click", () => { dlgOp.close(); cerrar(); });
  $("op-clave").addEventListener("click", async () => { dlgOp.close(); clave = await pedirClave(); });
  $("op-olvidar").addEventListener("click", async () => {
    if (!confirm("¿Borrar todo lo que el diario recuerda? No se puede deshacer.")) return;
    try { await api("/api/olvidar", {}); } catch (e) { console.error(e); }
    dlgOp.close();
  });

  // Service worker mínimo para poder instalarla como app
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
})();
