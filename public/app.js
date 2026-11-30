// Diario de Ryddle: cliente web para tablet.
// Replica el comportamiento de riddle (https://github.com/MaximeRivest/riddle):
// escribís, la página bebe la tinta, Tom responde trazo a trazo oración por
// oración, la respuesta queda un rato y se disuelve. "Muéstrame..." hace subir
// una página vieja, un "?" grande trae la guía, la goma borra y cinco dedos
// cierran el diario.

(() => {
  "use strict";
  const { beber, cancelarBeber, trazosDeLinea, escribirTrazos, largoDe } = window.Mano;

  // ---------- configuración ----------
  const TINTA_USUARIO = "#1b2440";
  const TINTA_DIARIO = "#1d1a2b";
  const TINTA_DESTENIDA = "rgba(52, 48, 70, 0.42)";
  const FUENTES = {
    aurore: { css: '"La Belle Aurore"', escala: 1.0 },
    cedarville: { css: '"Cedarville Cursive"', escala: 0.95 },
    dancing: { css: '"Dancing Script"', escala: 0.92 },
  };
  const PACIENCIA_MS = 120000; // como ORACLE_PATIENCE en riddle

  const guardado = leerLocal("diario.opciones", {});
  const opciones = {
    velocidad: guardado.velocidad ?? 1,     // multiplicador de la velocidad de la pluma
    espera: guardado.espera ?? 2.8,         // segundos sin escribir antes de leer
    palma: guardado.palma ?? true,          // ignorar el dedo si hay lápiz
    fuente: FUENTES[guardado.fuente] ? guardado.fuente : "aurore",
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
  const ctxTinta = cTinta.getContext("2d");
  const ctxResp = cResp.getContext("2d");
  const ctxRec = cRec.getContext("2d");
  const ctxMedir = document.createElement("canvas").getContext("2d");

  let W = 0, H = 0, DPR = 1;

  // ---------- estado ----------
  // "cerrado" | "escribiendo" | "pensando" | "respondiendo" | "quedando" | "recuerdo" | "guia"
  let estado = "cerrado";
  let turno = 0;            // invalida turnos viejos si se interrumpen
  let trazos = [];          // [{ pts: [[x, y, presion], ...] }]
  let trazoActual = null;
  let punteroActivo = null;
  let borrando = false;
  let tragarHastaLevantar = false;
  let vioLapiz = false;
  let temporizador = null;
  let temporizadorQuedar = null;
  let escrituraActual = null;

  // ---------- tamaño ----------
  function ajustar() {
    DPR = Math.min(window.devicePixelRatio || 1, 3);
    W = window.innerWidth;
    H = window.innerHeight;
    for (const c of [cTinta, cResp, cRec]) {
      cancelarBeber(c);
      c.width = Math.round(W * DPR);
      c.height = Math.round(H * DPR);
      c.getContext("2d").setTransform(DPR, 0, 0, DPR, 0, 0);
    }
    redibujarTinta();
  }
  window.addEventListener("resize", ajustar);

  function fuente() { return FUENTES[opciones.fuente]; }
  function tamFuente() { return Math.max(28, Math.min(56, W / 17)) * fuente().escala; }
  function velocidadPluma() { return (W / 1000) * 0.9 * opciones.velocidad; } // px por ms

  function cargarFuente() {
    return document.fonts.load(`40px ${fuente().css}`).catch(() => {});
  }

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
    cargarFuente();
    // Verificar la clave al abrir, así no se pierde la primera página
    try { await api("/api/estado"); } catch (e) { console.warn(e); }
  }

  function cerrar() {
    turno++;
    cancelarTodo();
    estado = "cerrado";
    tapa.classList.remove("oculta");
    requestAnimationFrame(() => tapa.classList.remove("abriendo"));
    setTimeout(() => pagina.classList.add("oculta"), 1100);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }

  function pantallaCompleta() {
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) {
      el.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
    }
  }

  // Cinco dedos a la vez cierran el diario
  document.addEventListener("touchstart", (e) => {
    if (estado !== "cerrado" && e.touches.length >= 5) cerrar();
  }, { passive: true });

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

  // La goma del lápiz (o su botón lateral) borra
  function esGoma(e) {
    return e.pointerType === "pen" && ((e.buttons & 32) || e.button === 5 || (e.buttons & 2));
  }

  function alApoyar(e) {
    if (!aceptar(e) || punteroActivo !== null) return;
    e.preventDefault();

    if (estado === "recuerdo" || estado === "guia") {
      // Tocar la página la despide; vuelve la página de hoy
      tragarHastaLevantar = true;
      punteroActivo = e.pointerId;
      despedirPanel();
      return;
    }
    if (estado === "pensando") return;
    if (estado === "respondiendo" || estado === "quedando") {
      // Empezar a escribir: la respuesta se hunde en el papel
      turno++;
      detenerRespuesta();
      beber(cResp, { etapas: 10, intervalo: 60 });
      estado = "escribiendo";
    }

    punteroActivo = e.pointerId;
    cTinta.setPointerCapture(e.pointerId);
    clearTimeout(temporizador);
    borrando = esGoma(e);
    if (borrando) {
      borrarEn(e.clientX, e.clientY);
      return;
    }
    trazoActual = { pts: [punto(e)] };
    trazos.push(trazoActual);
    dibujarPunto(ctxTinta, trazoActual.pts[0], TINTA_USUARIO);
  }

  function alMover(e) {
    if (e.pointerId !== punteroActivo || tragarHastaLevantar) return;
    e.preventDefault();
    const eventos = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    if (borrando) {
      for (const ev of eventos) borrarEn(ev.clientX, ev.clientY);
      return;
    }
    if (!trazoActual) return;
    for (const ev of eventos) {
      const p = punto(ev);
      const pts = trazoActual.pts;
      const ant = pts[pts.length - 1];
      if (Math.hypot(p[0] - ant[0], p[1] - ant[1]) < 0.8) continue;
      pts.push(p);
      dibujarSegmento(ctxTinta, pts, pts.length - 1, TINTA_USUARIO);
    }
  }

  function alLevantar(e) {
    if (e.pointerId !== punteroActivo) return;
    punteroActivo = null;
    trazoActual = null;
    borrando = false;
    if (tragarHastaLevantar) {
      tragarHastaLevantar = false;
      return;
    }
    clearTimeout(temporizador);
    temporizador = setTimeout(leerPagina, opciones.espera * 1000);
  }

  function punto(e) {
    let p = e.pressure;
    if (e.pointerType !== "pen" || !p) p = 0.5;
    return [e.clientX, e.clientY, p];
  }

  function grosor(p) { return 1.2 + p * 3.2; }

  function dibujarPunto(ctx, p, color, g = grosor(p[2])) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(p[0], p[1], g / 2, 0, Math.PI * 2);
    ctx.fill();
  }

  function dibujarSegmento(ctx, pts, i, color) {
    const a = pts[i - 1], b = pts[i];
    const z = pts[i - 2] || a;
    ctx.strokeStyle = color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = grosor((a[2] + b[2]) / 2);
    ctx.beginPath();
    ctx.moveTo(i > 1 ? (z[0] + a[0]) / 2 : a[0], i > 1 ? (z[1] + a[1]) / 2 : a[1]);
    ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    ctx.stroke();
  }

  function dibujarTrazo(ctx, pts, color) {
    if (!pts.length) return;
    dibujarPunto(ctx, pts[0], color);
    for (let i = 1; i < pts.length; i++) dibujarSegmento(ctx, pts, i, color);
    if (pts.length > 1) {
      const a = pts[pts.length - 2], b = pts[pts.length - 1];
      ctx.beginPath();
      ctx.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    }
  }

  function redibujarTinta() {
    ctxTinta.clearRect(0, 0, W, H);
    for (const t of trazos) dibujarTrazo(ctxTinta, t.pts, TINTA_USUARIO);
  }

  // Borra los puntos cerca de la goma y parte los trazos (como erase_point)
  function borrarEn(x, y) {
    const r = 14;
    const nuevos = [];
    let cambio = false;
    for (const t of trazos) {
      let actual = [];
      for (const p of t.pts) {
        if (Math.hypot(p[0] - x, p[1] - y) <= r) {
          cambio = true;
          if (actual.length) nuevos.push({ pts: actual });
          actual = [];
        } else {
          actual.push(p);
        }
      }
      if (actual.length) nuevos.push({ pts: actual });
    }
    if (cambio) {
      trazos = nuevos;
      redibujarTinta();
    }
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
    for (const t of lista) dibujarTrazo(ctx, t.pts, "#000");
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
    if (estado !== "escribiendo" || punteroActivo !== null) return;
    const lista = trazos.filter((t) => t.pts.length);
    if (!lista.length) return; // todo borrado: nada que leer
    trazos = [];
    const miTurno = ++turno;

    // Un "?" grande y solo trae la guía, sin preguntarle a nadie
    if (pareceSignoDePregunta(lista)) {
      estado = "pensando";
      await beber(cTinta, { etapas: 14, intervalo: 70 });
      if (miTurno === turno) mostrarGuia();
      return;
    }

    estado = "pensando";
    const caja = cajaDe(lista);
    const imagen = imagenDe(lista, caja);
    const normal = trazosNormalizados(lista);

    // Se pregunta YA: el modelo trabaja mientras el diario bebe la tinta
    const eventos = pedirRespuesta({ imagen, trazos: normal });
    await beber(cTinta, { etapas: 14, intervalo: 70 });
    redibujarTinta();
    if (miTurno !== turno) return;
    gotaLatiendo(true);

    const resp = nuevaRespuesta(miTurno);
    try {
      for await (const ev of eventos) {
        if (miTurno !== turno) return;
        if (ev.t === "tinta") {
          gotaLatiendo(false);
          await resp.agregar(ev.texto);
        } else if (ev.t === "mostrar") {
          gotaLatiendo(false);
          await resp.terminada();
          if (miTurno === turno) conjurar(ev.pagina);
          return;
        } else if (ev.t === "error") {
          gotaLatiendo(false);
          await resp.agregar(ev.mensaje);
        }
      }
    } catch (err) {
      console.error(err);
      gotaLatiendo(false);
      if (miTurno !== turno) return;
      await resp.agregar(err.name === "AbortError"
        ? "El diario no alcanza a su oráculo. ¿Hay conexión?"
        : "La tinta se corrió antes de que pudiera responder. Escribe otra vez.");
    }
    gotaLatiendo(false);
    await resp.terminada();
    if (miTurno !== turno) return;
    if (!resp.vacia()) quedarYDisolver(resp.largo());
    else estado = "escribiendo";
  }

  function gotaLatiendo(si) {
    gota.style.left = W / 2 + "px";
    gota.style.top = H / 2 + "px";
    gota.classList.toggle("oculta", !si);
  }

  // ---------- respuesta de Tom ----------
  // Cada oración que llega se planifica debajo de la anterior y se escribe
  // trazo a trazo; mientras tanto pueden seguir llegando más.
  function nuevaRespuesta(miTurno) {
    const cola = [];
    let siguienteY = null;
    let largoTotal = 0;
    let escribiendo = null;
    let bombeando = false;
    let alTerminar = null;
    let algo = false;

    async function bombear() {
      if (bombeando) return;
      bombeando = true;
      while (cola.length && miTurno === turno) {
        const plan = cola.shift();
        estado = "respondiendo";
        escrituraActual = escribirTrazos(ctxResp, plan.trazos, plan.grosor, TINTA_DIARIO, velocidadPluma());
        escribiendo = escrituraActual.promesa;
        await escribiendo;
      }
      escribiendo = null;
      escrituraActual = null;
      bombeando = false;
      if (alTerminar && !cola.length) { const f = alTerminar; alTerminar = null; f(); }
    }

    return {
      async agregar(texto) {
        await cargarFuente();
        if (miTurno !== turno) return;
        if (siguienteY !== null && siguienteY > H - tamFuente() * 2) {
          console.warn("la respuesta llegó al final de la página; el resto queda sin escribir");
          return;
        }
        const plan = planificar(texto, siguienteY, TINTA_DIARIO);
        siguienteY = plan.siguienteY;
        largoTotal += largoDe(plan.trazos);
        algo = true;
        cola.push(plan);
        bombear();
      },
      terminada() {
        if (!bombeando && !cola.length) return Promise.resolve();
        return new Promise((r) => { alTerminar = r; });
      },
      vacia() { return !algo; },
      largo() { return largoTotal; },
    };
  }

  function partirLineas(texto, css, fs, ancho) {
    ctxMedir.font = `${fs}px ${css}`;
    const lineas = [];
    for (const parrafo of String(texto).split(/\n+/)) {
      let linea = "";
      for (const palabra of parrafo.split(/\s+/).filter(Boolean)) {
        const prueba = linea ? linea + " " + palabra : palabra;
        if (ctxMedir.measureText(prueba).width > ancho && linea) {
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

  // Como plan_reply: renglones centrados, con un leve vaivén; la primera tanda
  // queda a un tercio de la página.
  function planificar(texto, yInicio, _color, fs = tamFuente()) {
    const css = fuente().css;
    const margen = Math.max(28, W * 0.08);
    const lineas = partirLineas(texto, css, fs, W - margen * 2);
    const lh = fs * 1.3;
    const alto = lh * lineas.length;
    let y = yInicio ?? Math.max(fs * 1.5, (H - alto) / 3 + fs);
    const todos = [];
    let grosores = 0;
    ctxMedir.font = `${fs}px ${css}`;
    for (const linea of lineas) {
      const ancho = ctxMedir.measureText(linea).width;
      const vaiven = (Math.random() - 0.5) * fs * 0.12;
      const r = trazosDeLinea(linea, css, fs, (W - ancho) / 2, y + vaiven, 2);
      todos.push(...r.trazos);
      grosores += r.grosor;
      y += lh;
    }
    const grosor = Math.max(1.3, Math.min(fs * 0.07, lineas.length ? grosores / lineas.length : 2));
    return { trazos: todos, grosor, siguienteY: y };
  }

  function quedarYDisolver(largo) {
    estado = "quedando";
    // Como riddle: 4 s más un poco por cada trazo, hasta 20 s
    const ms = Math.min(20000, 4000 + largo * 4);
    clearTimeout(temporizadorQuedar);
    const miTurno = turno;
    temporizadorQuedar = setTimeout(async () => {
      if (miTurno !== turno || estado !== "quedando") return;
      await beber(cResp, { etapas: 10, intervalo: 80 });
      if (miTurno === turno && estado === "quedando") estado = "escribiendo";
    }, ms);
  }

  function detenerRespuesta() {
    if (escrituraActual) escrituraActual.cancelar();
    escrituraActual = null;
    clearTimeout(temporizadorQuedar);
  }

  // ---------- recuerdos ----------
  // La página vieja sube a través del papel: la fecha, tu letra tal como la
  // escribiste y la respuesta vieja de Tom, todo en tinta desteñida.
  async function conjurar(p) {
    await cargarFuente();
    detenerRespuesta();
    cancelarBeber(cRec);
    ctxResp.clearRect(0, 0, W, H);
    ctxRec.clearRect(0, 0, W, H);
    estado = "recuerdo";
    const miTurno = turno;

    const fs = tamFuente();
    const todos = [];

    // La fecha, chica y centrada arriba
    const fsFecha = fs * 0.62;
    ctxMedir.font = `${fsFecha}px ${fuente().css}`;
    const anchoFecha = ctxMedir.measureText(p.fecha).width;
    const fecha = trazosDeLinea(p.fecha, fuente().css, fsFecha, (W - anchoFecha) / 2, fsFecha * 2, 2);
    for (const t of fecha.trazos) todos.push(t.map(([x, y]) => [x, y, fecha.grosor]));

    // Tu propia letra, tal como fue escrita
    let abajo = fsFecha * 2.5;
    for (const t of p.trazos || []) {
      const pts = t.map(([x, y, pr]) => [x * W, y * W, grosor(pr)]);
      for (const q of pts) abajo = Math.max(abajo, q[1]);
      todos.push(pts);
    }

    // La respuesta vieja de Tom, debajo
    if (p.respuesta && !p.respuesta.startsWith("(")) {
      const y = Math.min(abajo + fs * 1.6, H - fs * 4);
      const plan = planificar(p.respuesta, y, null, fs);
      for (const t of plan.trazos) todos.push(t.map(([x, y2]) => [x, y2, plan.grosor]));
    }

    // Se recuerda más rápido de lo que Tom escribe
    escrituraActual = escribirTrazos(ctxRec, todos, 2, TINTA_DESTENIDA, velocidadPluma() * 2.5, 6);
    await escrituraActual.promesa;
    escrituraActual = null;
    if (miTurno !== turno || estado !== "recuerdo") return;
    clearTimeout(temporizadorQuedar);
    temporizadorQuedar = setTimeout(() => {
      if (miTurno === turno && estado === "recuerdo") despedirPanel();
    }, 120000);
  }

  // ---------- la guía ----------
  const GUIA = [
    ["El diario", 1.3],
    ["Escribe y deja descansar la pluma:", 0.75],
    ["el diario bebe tu tinta y Tom responde.", 0.75],
    ["", 0.4],
    ["El diario recuerda. Pídele:", 0.75],
    ["\"muéstrame lo que escribí sobre...\"", 0.75],
    ["y la página volverá a aparecer.", 0.75],
    ["", 0.4],
    ["Da vuelta el lápiz o usa su botón para borrar.", 0.75],
    ["Toca con cinco dedos para cerrar el diario.", 0.75],
    ["", 0.4],
    ["Un ? grande trae esta guía.", 0.75],
    ["Toca la página para cerrarla.", 0.6],
  ];

  async function mostrarGuia() {
    await cargarFuente();
    cancelarBeber(cRec);
    ctxRec.clearRect(0, 0, W, H);
    estado = "guia";
    const miTurno = turno;
    const css = fuente().css;
    const sumaK = GUIA.reduce((s, [, k]) => s + k * 1.35, 0);
    const base = Math.min(tamFuente(), (H * 0.86) / sumaK);
    const altoTotal = base * sumaK;
    let y = Math.max(base, (H - altoTotal) / 2) + base;
    const todos = [];
    for (const [texto, k] of GUIA) {
      const fs = base * k;
      if (texto) {
        ctxMedir.font = `${fs}px ${css}`;
        const ancho = Math.min(ctxMedir.measureText(texto).width, W * 0.9);
        const r = trazosDeLinea(texto, css, fs, (W - ancho) / 2, y, 2);
        const g = Math.max(1.2, Math.min(fs * 0.07, r.grosor));
        for (const t of r.trazos) todos.push(t.map(([x, yy]) => [x, yy, g]));
      }
      y += fs * 1.35;
    }
    escrituraActual = escribirTrazos(ctxRec, todos, 2, TINTA_DIARIO, velocidadPluma() * 3, 4);
    await escrituraActual.promesa;
    escrituraActual = null;
    if (miTurno !== turno || estado !== "guia") return;
    clearTimeout(temporizadorQuedar);
    temporizadorQuedar = setTimeout(() => {
      if (miTurno === turno && estado === "guia") despedirPanel();
    }, 45000);
  }

  async function despedirPanel() {
    turno++;
    detenerRespuesta();
    estado = "escribiendo";
    await beber(cRec, { etapas: 8, intervalo: 45 });
  }

  // Port de looks_like_question_mark (help.rs). Los umbrales de riddle están
  // en píxeles de una pantalla de 229 ppp; acá se pasan a px CSS (96 ppp).
  function pareceSignoDePregunta(lista) {
    const k = 96 / 229;
    const st = lista.map((t) => t.pts);
    if (!st.length || st.length > 3) return false;
    let iMain = 0;
    st.forEach((s, i) => { if (s.length > st[iMain].length) iMain = i; });
    const main = st[iMain];
    if (main.length < 12) return false;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of main) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const w = x1 - x0, h = y1 - y0;
    if (h < 280 * k || w < 70 * k || h < w) return false;
    for (let i = 0; i < st.length; i++) {
      if (i === iMain) continue;
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (const [x, y] of st[i]) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
      if (Math.max(c - a, d - b) > 90 * k) return false;
      if ((b + d) / 2 < y0 + h * 0.6) return false;
      if ((a + c) / 2 < x0 - 80 * k || (a + c) / 2 > x1 + 80 * k) return false;
    }
    let pts = main.map(([x, y]) => [x, y]);
    if (pts[0][1] > pts[pts.length - 1][1]) pts = pts.reverse();
    const ini = pts[0], fin = pts[pts.length - 1];
    if (ini[1] > y0 + h * 0.4 || fin[1] < y0 + h * 0.55) return false;
    let topMin = Infinity, topMax = -Infinity, topMaxY = 0;
    for (const [x, y] of pts) {
      if (y <= y0 + h * 0.45) {
        if (x > topMax) { topMax = x; topMaxY = y; }
        topMin = Math.min(topMin, x);
      }
    }
    if (topMax === -Infinity || topMax - topMin < w * 0.55) return false;
    if (topMaxY < y0 + h * 0.08) return false;
    let botMin = Infinity, botMax = -Infinity;
    for (const [x, y] of pts) {
      if (y >= y0 + h * 0.66) { botMin = Math.min(botMin, x); botMax = Math.max(botMax, x); }
    }
    if (botMax !== -Infinity && botMax - botMin > w * 0.6) return false;
    return true;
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

  // Pide la respuesta y devuelve los eventos a medida que llegan
  async function* pedirRespuesta(cuerpo) {
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), PACIENCIA_MS);
    try {
      let res;
      for (let intento = 0; intento < 3; intento++) {
        res = await fetch("/api/pagina", {
          method: "POST",
          headers: { "content-type": "application/json", "x-diario-clave": clave },
          body: JSON.stringify(cuerpo),
          signal: corte.signal,
        });
        if (res.status !== 401) break;
        clave = await pedirClave();
      }
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.detalle || d.error || `HTTP ${res.status}`);
      }
      const lector = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await lector.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const linea = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!linea) continue;
          const ev = JSON.parse(linea);
          if (ev.t === "fin") return;
          yield ev;
        }
      }
    } finally {
      clearTimeout(reloj);
    }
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

  // ---------- utilidades ----------
  function cancelarTodo() {
    detenerRespuesta();
    clearTimeout(temporizador);
    trazos = [];
    for (const c of [cTinta, cResp, cRec]) {
      cancelarBeber(c);
      c.getContext("2d").clearRect(0, 0, W, H);
    }
    gotaLatiendo(false);
  }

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
  const opFuente = $("op-fuente");

  $("cinta").addEventListener("click", (e) => {
    e.stopPropagation();
    opVel.value = opciones.velocidad;
    opEsp.value = opciones.espera;
    opEspVal.textContent = opciones.espera.toFixed(1) + " s";
    opPalma.checked = opciones.palma;
    opFuente.value = opciones.fuente;
    dlgOp.showModal();
  });
  opEsp.addEventListener("input", () => { opEspVal.textContent = Number(opEsp.value).toFixed(1) + " s"; });
  dlgOp.addEventListener("close", () => {
    opciones.velocidad = Number(opVel.value);
    opciones.espera = Number(opEsp.value);
    opciones.palma = opPalma.checked;
    opciones.fuente = FUENTES[opFuente.value] ? opFuente.value : "aurore";
    escribirLocal("diario.opciones", opciones);
    cargarFuente();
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
