// La mano de Tom y la página que bebe la tinta.
// Porteado de riddle (https://github.com/MaximeRivest/riddle, MIT):
//  - script.rs: rasterizar el texto, adelgazarlo a 1 px (Zhang-Suen) y
//    recorrerlo como trazos de lapicera ordenados de izquierda a derecha.
//  - ink.rs: dissolve_pass, borrar la tinta píxel por píxel en etapas.

(() => {
  "use strict";

  // ---------- la página bebe la tinta ----------

  function hash(x, y) {
    let h = Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // Ruido suave (value noise): grumos, como el papel absorbiendo
  function ruido(x, y, celda) {
    const gx = x / celda, gy = y / celda;
    const x0 = Math.floor(gx), y0 = Math.floor(gy);
    const fx = gx - x0, fy = gy - y0;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = hash(x0, y0), b = hash(x0 + 1, y0), c = hash(x0, y0 + 1), d = hash(x0 + 1, y0 + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }

  const bebiendo = new WeakMap();

  // Disuelve todo lo que haya en el canvas. Devuelve una promesa.
  function beber(canvas, { etapas = 18, intervalo = 60, celda = 5 } = {}) {
    cancelarBeber(canvas);
    return new Promise((resolve) => {
      const ctx = canvas.getContext("2d");
      const w = canvas.width, h = canvas.height;
      if (!w || !h) return resolve();
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;

      // Solo los píxeles con tinta
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
      if (!n) return resolve();
      const pos = new Uint32Array(n);
      const umbral = new Float32Array(n);
      const alfa = new Uint8Array(n);
      let x0 = w, y0 = h, x1 = 0, y1 = 0;
      const escala = celda * (window.devicePixelRatio || 1);
      for (let p = 0, k = 0; k < n; p++) {
        const a = d[p * 4 + 3];
        if (!a) continue;
        const x = p % w, y = (p / w) | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
        pos[k] = p * 4 + 3;
        // Mezcla de grumos y grano fino, como hace riddle con su hash por píxel
        umbral[k] = 0.6 * ruido(x, y, escala) + 0.4 * hash(x + 7919, y + 104729);
        alfa[k] = a;
        k++;
      }

      const estado = { cancelado: false };
      bebiendo.set(canvas, estado);
      let etapa = 0;
      const paso = () => {
        if (estado.cancelado) return resolve();
        etapa++;
        const t = etapa / etapas;
        for (let k = 0; k < n; k++) {
          // Lo que queda se va aclarando mientras se absorbe
          d[pos[k]] = umbral[k] < t ? 0 : alfa[k] * (1 - 0.45 * t);
        }
        ctx.putImageData(img, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
        if (etapa < etapas) {
          setTimeout(paso, intervalo);
        } else {
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, w, h);
          ctx.restore();
          bebiendo.delete(canvas);
          resolve();
        }
      };
      paso();
    });
  }

  // Lo contrario de beber: la tinta brota del papel y se embebe, como en la
  // película. `dibujar(ctx)` pinta el contenido nuevo en un lienzo aparte.
  // Devuelve { promesa, cancelar }.
  function embeber(canvas, dibujar, { etapas = 14, intervalo = 45, celda = 4 } = {}) {
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;
    const off = document.createElement("canvas");
    off.width = w; off.height = h;
    const octx = off.getContext("2d", { willReadFrequently: true });
    octx.setTransform(ctx.getTransform());
    dibujar(octx);
    const nuevo = octx.getImageData(0, 0, w, h).data;

    // Región y píxeles del contenido nuevo
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let p = 0, i = 3; i < nuevo.length; i += 4, p++) {
      if (!nuevo[i]) continue;
      const x = p % w, y = (p / w) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    let fin;
    const promesa = new Promise((r) => { fin = r; });
    if (x1 < 0) { fin(); return { promesa, cancelar() {} }; }
    const rw = x1 - x0 + 1, rh = y1 - y0 + 1;
    const base = ctx.getImageData(x0, y0, rw, rh);
    const fondo = new Uint8ClampedArray(base.data);
    const salida = base.data;
    const escala = celda * (window.devicePixelRatio || 1);
    const umbral = new Float32Array(rw * rh);
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
      umbral[y * rw + x] = 0.65 * ruido(x + x0, y + y0, escala) + 0.35 * hash(x + x0 + 31, y + y0 + 977);
    }

    let etapa = 0, reloj = null, cancelado = false;
    const paso = () => {
      if (cancelado) return;
      etapa++;
      const t = etapa / etapas;
      for (let y = 0; y < rh; y++) {
        for (let x = 0; x < rw; x++) {
          const k = y * rw + x, j = k * 4;
          const src = ((y + y0) * w + (x + x0)) * 4;
          const a = nuevo[src + 3];
          if (!a) continue;
          // Cada grano aparece cuando le toca y se oscurece de a poco
          const f = Math.max(0, Math.min(1, (t * 1.4 - umbral[k]) * 2.5));
          const sa = (a / 255) * f;
          const da = fondo[j + 3] / 255;
          const oa = sa + da * (1 - sa);
          if (oa <= 0) continue;
          for (let c = 0; c < 3; c++) {
            salida[j + c] = (nuevo[src + c] * sa + fondo[j + c] * da * (1 - sa)) / oa;
          }
          salida[j + 3] = oa * 255;
        }
      }
      ctx.putImageData(base, x0, y0);
      if (etapa < etapas) reloj = setTimeout(paso, intervalo);
      else {
        // Estado final exacto
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(off, 0, 0);
        ctx.restore();
        fin();
      }
    };
    paso();
    return {
      promesa,
      cancelar() { cancelado = true; clearTimeout(reloj); fin(); },
    };
  }

  // Papel viejo: grano, fibras, manchas de humedad, puntos de óxido y bordes
  // gastados. Se genera una vez por tamaño de pantalla.
  function pintarPapel(canvas, w, h, semilla = 7) {
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    const img = ctx.createImageData(w, h);
    const d = img.data;
    const base = [228, 211, 176];
    const rnd = (n) => hash(n * 7919 + semilla, n * 104729 + semilla);
    // Manchas grandes (humedad, dedos, té) y puntos de óxido
    const manchas = [];
    for (let i = 0; i < 9; i++) manchas.push({ x: rnd(i) * w, y: rnd(i + 50) * h, r: (0.08 + rnd(i + 99) * 0.22) * Math.max(w, h), f: 0.04 + rnd(i + 7) * 0.07 });
    const oxido = [];
    for (let i = 0; i < 40; i++) oxido.push({ x: rnd(i + 300) * w, y: rnd(i + 400) * h, r: 1 + rnd(i + 500) * 5, f: 0.08 + rnd(i + 600) * 0.22 });
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let v = 0;
        v += (ruido(x, y, 180) - 0.5) * 0.10;          // nubes grandes de color
        v += (ruido(x + 999, y, 40) - 0.5) * 0.06;     // irregularidad media
        v += (ruido(x * 0.25, y * 6, 3) - 0.5) * 0.025; // fibras horizontales
        v += (hash(x, y) - 0.5) * 0.045;               // grano fino
        for (const m of manchas) {
          const dd = Math.hypot(x - m.x, y - m.y) / m.r;
          if (dd < 1) v -= m.f * (1 - dd * dd) * (0.6 + 0.4 * ruido(x, y, 25));
        }
        for (const o of oxido) {
          const dd = Math.hypot(x - o.x, y - o.y) / o.r;
          if (dd < 1) v -= o.f * (1 - dd);
        }
        // Bordes gastados y más oscuros
        const bx = Math.min(x, w - x) / w, by = Math.min(y, h - y) / h;
        const borde = Math.min(bx, by);
        v -= Math.max(0, 0.09 - borde) * 1.6 * (0.7 + 0.6 * ruido(x, y, 12));
        const i = (y * w + x) * 4;
        // Lo oscuro tira a marrón, no a gris
        d[i] = base[0] * (1 + v);
        d[i + 1] = base[1] * (1 + v * 1.15);
        d[i + 2] = base[2] * (1 + v * 1.5);
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  // Desenfoque de caja sobre un canal (Float32Array), separable, en JS puro:
  // así no dependemos de ctx.filter, que Safari no siempre soporta.
  function desenfocar(src, w, h, radio, pasadas = 3) {
    const r = Math.max(1, Math.round(radio));
    let a = Float32Array.from(src), b = new Float32Array(src.length);
    const lado = 2 * r + 1;
    for (let p = 0; p < pasadas; p++) {
      for (let y = 0; y < h; y++) {           // horizontal
        const f = y * w;
        let suma = 0;
        for (let x = -r; x <= r; x++) suma += a[f + Math.min(w - 1, Math.max(0, x))];
        for (let x = 0; x < w; x++) {
          b[f + x] = suma / lado;
          suma += a[f + Math.min(w - 1, x + r + 1)] - a[f + Math.max(0, x - r)];
        }
      }
      for (let x = 0; x < w; x++) {           // vertical
        let suma = 0;
        for (let y = -r; y <= r; y++) suma += b[Math.min(h - 1, Math.max(0, y)) * w + x];
        for (let y = 0; y < h; y++) {
          a[y * w + x] = suma / lado;
          suma += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
        }
      }
    }
    return a;
  }

  function suave(a, b, x) {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  // Escritura con pluma de verdad. `pintar(ctx)` dibuja el texto o el trazo; su
  // opacidad es la cantidad de tinta. Sobre eso se simula una mano real:
  //  - pulso: el trazo se deforma apenas, con un temblor ondulado
  //  - presión: el grosor cambia a lo largo del trazo (se engrosa y se afina)
  //  - los perfiles finos llevan menos tinta que los gruesos
  //  - pluma seca: donde queda poca tinta, el trazo se raya y asoma el papel
  //  - bordes irregulares donde el papel absorbe de forma despareja
  // Todo en JS (sin ctx.filter, para que ande igual en Safari) y solo en el
  // recuadro con tinta. Devuelve un canvas w x h.
  function entintar(w, h, transform, pintar, { pulso = 1, presion = 1, seco = 1, aspereza = 1 } = {}) {
    const dpr = transform.a || 1;
    const salida = document.createElement("canvas");
    salida.width = w; salida.height = h;
    const ctx = salida.getContext("2d", { willReadFrequently: true });
    ctx.setTransform(transform);
    pintar(ctx);
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    const todo = ctx.getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let p = 0, i = 3; i < todo.length; i += 4, p++) {
      if (!todo[i]) continue;
      const x = p % w, y = (p / w) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (x1 < 0) return salida;
    const m = Math.ceil(5 * dpr);
    x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m);
    x1 = Math.min(w - 1, x1 + m); y1 = Math.min(h - 1, y1 + m);
    const rw = x1 - x0 + 1, rh = y1 - y0 + 1, n = rw * rh;
    const img = ctx.getImageData(x0, y0, rw, rh);
    const d = img.data;

    const tinta = new Float32Array(n);
    let cr = 34, cg = 22, cb = 12, mejor = 0;
    for (let k = 0; k < n; k++) {
      const a = d[k * 4 + 3] / 255;
      tinta[k] = a;
      if (a > mejor) { mejor = a; cr = d[k * 4]; cg = d[k * 4 + 1]; cb = d[k * 4 + 2]; }
    }

    // 1. Pulso: se lee cada píxel desde un punto apenas desplazado (ruido suave)
    const amp = 0.9 * dpr * pulso, escalaPulso = 9 * dpr;
    const forma = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const x = k % rw, y = (k / rw) | 0;
      const gx = x + x0, gy = y + y0;
      const sx = x + (ruido(gx, gy, escalaPulso) - 0.5) * 2 * amp;
      const sy = y + (ruido(gx + 7777, gy + 3333, escalaPulso) - 0.5) * 2 * amp;
      const ix = Math.floor(sx), iy = Math.floor(sy), fx = sx - ix, fy = sy - iy;
      if (ix < 0 || iy < 0 || ix >= rw - 1 || iy >= rh - 1) continue;
      const i0 = iy * rw + ix;
      forma[k] = tinta[i0] * (1 - fx) * (1 - fy) + tinta[i0 + 1] * fx * (1 - fy) +
                 tinta[i0 + rw] * (1 - fx) * fy + tinta[i0 + rw + 1] * fx * fy;
    }

    // Presencia del trazo (sin importar cuánta tinta tiene) y nivel de tinta local
    const presente = new Float32Array(n);
    for (let k = 0; k < n; k++) presente[k] = forma[k] > 0.02 ? Math.min(1, forma[k] / 0.85) : 0;
    const suavizado = desenfocar(presente, rw, rh, 0.6 * dpr, 2);
    const nivel = desenfocar(forma, rw, rh, 3 * dpr, 2);
    const cubre = desenfocar(presente, rw, rh, 3 * dpr, 2);

    // 2. Presión: el umbral del borde cambia de a poco, así el trazo engorda y afina
    const nuevo = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const gx = (k % rw) + x0, gy = ((k / rw) | 0) + y0;
      const umbral = 0.5 + (ruido(gx, gy, 18 * dpr) - 0.5) * 0.36 * presion;
      const borde = (ruido(gx + 911, gy, 1.3 * dpr) - 0.5) * 0.22 * aspereza +
                    (hash(gx, gy) - 0.5) * 0.08 * aspereza;
      nuevo[k] = suave(umbral - 0.12, umbral + 0.12, suavizado[k] + borde);
    }
    // Grosor local: en los perfiles finos queda menos tinta
    const grosor = desenfocar(nuevo, rw, rh, 2.4 * dpr, 2);

    for (let k = 0; k < n; k++) {
      const j = k * 4;
      const f = nuevo[k];
      if (f <= 0.002) { d[j + 3] = 0; continue; }
      const gx = (k % rw) + x0, gy = ((k / rw) | 0) + y0;
      // Cuánta tinta hay acá (el gasto de la pluma a lo largo de la palabra)
      const carga = cubre[k] > 0.01 ? Math.min(1, nivel[k] / cubre[k] / 0.9) : 1;
      // Perfiles finos más claros, trazos gruesos más cargados
      const densidad = 0.55 + 0.45 * suave(0.25, 0.7, grosor[k]);
      // Flujo de tinta: variaciones suaves y anchas
      const flujo = 0.84 + 0.16 * ruido(gx, gy, 5 * dpr);
      // 3. Pluma seca: con poca tinta, el trazo se raya (rayas alargadas)
      const sequedad = suave(0.92, 0.6, carga) * seco;
      const raya = suave(0.4, 0.7, 0.75 * ruido(gx * 0.3, gy * 2.2, 1.4 * dpr) + 0.25 * hash(gx, gy));
      const seca = 1 - sequedad * 0.85 * raya;
      const a = f * Math.min(1, 0.25 + carga * 0.8) * densidad * flujo * seca * 0.95;
      d[j] = cr; d[j + 1] = cg; d[j + 2] = cb;
      d[j + 3] = Math.round(Math.max(0, Math.min(1, a)) * 255);
    }
    ctx.putImageData(img, x0, y0);
    return salida;
  }

  // Busca un punto con tinta dentro de una letra, preferentemente abajo o en
  // un extremo (donde la pluma se apoya o se detiene). Devuelve [x, y] relativo
  // al origen de la letra, o null.
  function puntoDeTinta(letra, fuenteCss, azar) {
    const tam = Math.ceil(parseFloat(fuenteCss.match(/([\d.]+)px/)[1]) * 2.2);
    const c = document.createElement("canvas");
    c.width = c.height = tam;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.font = fuenteCss;
    g.fillText(letra, tam * 0.3, tam * 0.65);
    const d = g.getImageData(0, 0, tam, tam).data;
    const candidatos = [];
    for (let y = 0; y < tam; y += 2) for (let x = 0; x < tam; x += 2) {
      if (d[(y * tam + x) * 4 + 3] > 200) candidatos.push([x, y]);
    }
    if (!candidatos.length) return null;
    // Preferir la mitad de abajo o los extremos izquierdo y derecho
    candidatos.sort((a, b) => (b[1] + Math.abs(b[0] - tam * 0.45) * 0.6) - (a[1] + Math.abs(a[0] - tam * 0.45) * 0.6));
    const [x, y] = candidatos[Math.floor(azar() * Math.min(candidatos.length, 25))];
    return [x - tam * 0.3, y - tam * 0.65];
  }

  // Escribe un renglón como a mano. Cada palabra se dibuja entera (así se
  // conservan las uniones de la cursiva) con su propio leve desvío de línea de
  // base e inclinación; la tinta se gasta a lo largo de la palabra (la pluma se
  // moja al empezar y se va secando) y cada tanto una letra sale cargada, con
  // la tinta juntándose en la parte de abajo del trazo.
  function escribirRenglon(ctx, texto, x, y, fs, fuente, color, giro = 0, semilla = 1) {
    let r = semilla * 9973;
    const azar = () => { r = (r * 1664525 + 1013904223) >>> 0; return r / 4294967296; };
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(giro);
    const css = fuente(fs);
    ctx.font = css;
    ctx.fillStyle = color;
    let deriva = 0;
    let desdeUltimaCarga = 3;
    const palabras = texto.split(/( +)/);
    let cursor = 0;
    for (const pal of palabras) {
      if (!pal.trim()) { cursor += ctx.measureText(pal).width; continue; }
      const ancho = ctx.measureText(pal).width;
      deriva = deriva * 0.6 + (azar() - 0.5) * fs * 0.05;
      const inclinacion = (azar() - 0.5) * 0.018;
      ctx.save();
      ctx.translate(cursor, deriva);
      ctx.rotate(inclinacion);
      // La palabra con la pluma bien cargada
      ctx.globalAlpha = 0.9 + azar() * 0.08;
      ctx.fillText(pal, 0, 0);
      // La tinta se gasta hacia el final de la palabra: se le quita opacidad con un degradé
      // A veces la pluma llega casi seca al final de la palabra
      const gasto = azar() < 0.3 ? 0.35 + azar() * 0.25 : 0.1 + azar() * 0.15;
      ctx.globalCompositeOperation = "destination-out";
      const g = ctx.createLinearGradient(0, 0, ancho, 0);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(0.35, `rgba(0,0,0,${gasto * 0.25})`);
      g.addColorStop(1, `rgba(0,0,0,${gasto})`);
      ctx.globalAlpha = 1;
      ctx.fillStyle = g;
      ctx.fillRect(-fs * 0.1, -fs * 1.2, ancho + fs * 0.4, fs * 1.8);
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = color;
      // ¿Alguna letra cargada? Más probable al empezar la palabra
      desdeUltimaCarga++;
      if (desdeUltimaCarga > 3 && azar() < 0.22) {
        desdeUltimaCarga = 0;
        const letras = [...pal];
        const idx = azar() < 0.6 ? 0 : Math.floor(azar() * letras.length);
        const ch = letras[idx];
        if (/\p{L}/u.test(ch)) {
          const px = ctx.measureText(letras.slice(0, idx).join("")).width;
          const p = puntoDeTinta(ch, css, azar);
          if (p) {
            for (const [radio, alfa] of [[0.24, 0.35], [0.15, 0.5], [0.08, 0.65]]) {
              ctx.save();
              ctx.beginPath();
              ctx.ellipse(px + p[0], p[1], fs * radio * 1.3, fs * radio, 0, 0, Math.PI * 2);
              ctx.clip();
              ctx.globalAlpha = alfa;
              ctx.fillText(pal, 0, 0); // la palabra entera, recortada: respeta las uniones
              ctx.restore();
            }
          }
        }
      }
      ctx.restore();
      cursor += ancho;
    }
    ctx.restore();
  }

  // Gotas y salpicaduras de tinta. tamano > 1: mancha grande de pluma que gotea
  function mancharTinta(ctx, puntos, fs, color, tamano = 1) {
    ctx.save();
    ctx.fillStyle = color;
    for (const [x, y] of puntos) {
      const r = fs * (0.03 + Math.random() * 0.04) * tamano;
      ctx.globalAlpha = 0.75 + Math.random() * 0.2;
      // Borde orgánico: suma de ondas suaves con fases al azar
      const ondas = [[3, 0.16], [5, 0.1], [8, 0.06], [13, 0.035]].map(([f, amp]) => [f, amp * (0.6 + Math.random() * 0.8), Math.random() * 7]);
      const estirar = 1 + Math.random() * 0.25, giro = Math.random() * Math.PI;
      const pts = [];
      for (let k = 0; k < 72; k++) {
        const ang = (k / 72) * Math.PI * 2;
        let rr = 1;
        for (const [f, amp, fase] of ondas) rr += amp * Math.sin(f * ang + fase);
        const px = Math.cos(ang) * r * rr * estirar, py = Math.sin(ang) * r * rr;
        pts.push([x + px * Math.cos(giro) - py * Math.sin(giro), y + px * Math.sin(giro) + py * Math.cos(giro)]);
      }
      ctx.beginPath();
      for (let k = 0; k < pts.length; k++) {
        const p0 = pts[k], p1 = pts[(k + 1) % pts.length];
        const m = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
        k ? ctx.quadraticCurveTo(p0[0], p0[1], m[0], m[1]) : ctx.moveTo(m[0], m[1]);
      }
      ctx.closePath();
      ctx.fill();
      // Salpicaduras: gotitas chicas, algunas alargadas hacia afuera
      const n = tamano > 1 ? 6 + Math.floor(Math.random() * 10) : Math.floor(Math.random() * 4);
      for (let k = 0; k < n; k++) {
        const ang = Math.random() * Math.PI * 2;
        const dist = r * (1.25 + Math.random() * 1.4);
        const rg = r * (0.03 + Math.random() * 0.09);
        ctx.globalAlpha = 0.6 + Math.random() * 0.35;
        ctx.beginPath();
        ctx.ellipse(x + Math.cos(ang) * dist, y + Math.sin(ang) * dist, rg * (1 + Math.random() * 1.5), rg, ang, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // Textura de tinta despareja: le saca un poco de opacidad, en grumos
  function texturaTinta(ctx, w, h) {
    const t = document.createElement("canvas");
    t.width = 256; t.height = 256;
    const tc = t.getContext("2d");
    const img = tc.createImageData(256, 256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const a = 0.55 * ruido(x, y, 6) + 0.45 * hash(x + 5, y + 9);
      img.data[(y * 256 + x) * 4 + 3] = Math.max(0, a - 0.35) * 130;
    }
    tc.putImageData(img, 0, 0);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = ctx.createPattern(t, "repeat");
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  function cancelarBeber(canvas) {
    const e = bebiendo.get(canvas);
    if (e) e.cancelado = true;
    bebiendo.delete(canvas);
  }

  // ---------- la mano de Tom ----------

  // Zhang-Suen: deja la máscara en líneas de 1 px
  function adelgazar(m, w, h) {
    const borrar = [];
    let cambio = true;
    while (cambio) {
      cambio = false;
      for (let fase = 0; fase < 2; fase++) {
        borrar.length = 0;
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const i = y * w + x;
            if (!m[i]) continue;
            const p2 = m[i - w], p3 = m[i - w + 1], p4 = m[i + 1], p5 = m[i + w + 1];
            const p6 = m[i + w], p7 = m[i + w - 1], p8 = m[i - 1], p9 = m[i - w - 1];
            const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
            if (b < 2 || b > 6) continue;
            const a = (!p2 && p3) + (!p3 && p4) + (!p4 && p5) + (!p5 && p6) +
                      (!p6 && p7) + (!p7 && p8) + (!p8 && p9) + (!p9 && p2);
            if (a !== 1) continue;
            if (fase === 0) {
              if (p2 && p4 && p6) continue;
              if (p4 && p6 && p8) continue;
            } else {
              if (p2 && p4 && p8) continue;
              if (p2 && p6 && p8) continue;
            }
            borrar.push(i);
          }
        }
        if (borrar.length) {
          cambio = true;
          for (const i of borrar) m[i] = 0;
        }
      }
    }
  }

  // Recorre el esqueleto como trazos: primero desde las puntas, después los lazos
  function recorrer(m, w, h) {
    const visto = new Uint8Array(w * h);
    const vecinos = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
    const en = (x, y) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x];
    const grado = (x, y) => {
      let g = 0;
      for (const [dx, dy] of vecinos) if (en(x + dx, y + dy)) g++;
      return g;
    };
    const inicios = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x] && grado(x, y) === 1) inicios.push([x, y]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x]) inicios.push([x, y]);

    const trazos = [];
    for (const [sx, sy] of inicios) {
      if (visto[sy * w + sx]) continue;
      const camino = [[sx, sy]];
      visto[sy * w + sx] = 1;
      let cx = sx, cy = sy;
      for (;;) {
        let sig = null;
        // Preferir vecinos ortogonales: trazos más limpios
        for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const nx = cx + dx, ny = cy + dy;
          if (en(nx, ny) && !visto[ny * w + nx]) { sig = [nx, ny]; break; }
        }
        if (!sig) break;
        visto[sig[1] * w + sig[0]] = 1;
        camino.push(sig);
        cx = sig[0]; cy = sig[1];
      }
      // Los caminos cortos son puntos (la i, el punto final): se estampan igual
      trazos.push(camino);
    }
    trazos.sort((a, b) => minX(a) - minX(b));
    return trazos;
  }

  function minX(t) {
    let m = Infinity;
    for (const p of t) if (p[0] < m) m = p[0];
    return m;
  }

  // Suaviza la escalera de píxeles y saca puntos de más
  function suavizar(t, radio) {
    const out = [];
    for (let i = 0; i < t.length; i++) {
      let sx = 0, sy = 0, c = 0;
      for (let j = Math.max(0, i - radio); j <= Math.min(t.length - 1, i + radio); j++) {
        sx += t[j][0]; sy += t[j][1]; c++;
      }
      out.push([sx / c, sy / c]);
    }
    const dec = [out[0]];
    for (let i = 1; i < out.length - 1; i++) {
      const u = dec[dec.length - 1];
      if (Math.hypot(out[i][0] - u[0], out[i][1] - u[1]) >= 1.5) dec.push(out[i]);
    }
    dec.push(out[out.length - 1]);
    return dec;
  }

  // Convierte una línea de texto en trazos de lapicera (coordenadas CSS)
  function trazosDeLinea(texto, fuente, fs, x, base, escala) {
    const ctxM = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    // `fuente` puede ser el nombre CSS o una función tamaño -> font completo (para itálicas)
    const css = (px) => (typeof fuente === "function" ? fuente(px) : `${px}px ${fuente}`);
    ctxM.font = css(fs * escala);
    const ancho = Math.ceil(ctxM.measureText(texto).width + fs * escala * 1.2);
    const alto = Math.ceil(fs * escala * 2.4);
    const baseL = fs * escala * 1.5;
    const pad = fs * escala * 0.4;
    const c = ctxM.canvas;
    c.width = ancho; c.height = alto;
    ctxM.font = css(fs * escala);
    ctxM.fillStyle = "#000";
    ctxM.fillText(texto, pad, baseL);
    const d = ctxM.getImageData(0, 0, ancho, alto).data;
    const m = new Uint8Array(ancho * alto);
    let antes = 0;
    for (let i = 0; i < m.length; i++) if (d[i * 4 + 3] >= 128) { m[i] = 1; antes++; }
    adelgazar(m, ancho, alto);
    let despues = 0;
    for (let i = 0; i < m.length; i++) despues += m[i];
    const grosor = despues ? antes / despues / escala : fs * 0.06;
    const trazos = recorrer(m, ancho, alto).map((t) =>
      suavizar(t, 2).map(([px, py]) => [x + (px - pad) / escala, base + (py - baseL) / escala])
    );
    return { trazos, grosor };
  }

  // Anima los trazos a `velocidad` px por ms. Cada trazo es [[x, y], ...] o
  // [[x, y, grosor], ...]. Devuelve { promesa, cancelar }.
  function escribirTrazos(ctx, trazos, grosor, color, velocidad, pausa = 18) {

    // Línea de tiempo por punto
    const plano = [];
    let t = 0;
    for (const tr of trazos) {
      for (let i = 0; i < tr.length; i++) {
        if (i > 0) t += Math.hypot(tr[i][0] - tr[i - 1][0], tr[i][1] - tr[i - 1][1]) / velocidad;
        plano.push({ tr, i, t });
      }
      t += pausa;
    }

    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    let hecho = 0, raf = null, fin;
    const promesa = new Promise((resolve) => { fin = resolve; });
    const inicio = performance.now();
    const cuadro = (ahora) => {
      const e = ahora - inicio;
      while (hecho < plano.length && plano[hecho].t <= e) {
        const { tr, i } = plano[hecho];
        // Leve variación de grosor, como una pluma con más o menos tinta
        const g = (tr[i][2] ?? grosor) * (0.85 + 0.3 * hash(i, tr.length));
        if (i === 0) {
          ctx.beginPath();
          ctx.arc(tr[0][0], tr[0][1], g / 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const a = tr[i - 1], b = tr[i], z = tr[i - 2] || a;
          ctx.lineWidth = g;
          ctx.beginPath();
          ctx.moveTo(i > 1 ? (z[0] + a[0]) / 2 : a[0], i > 1 ? (z[1] + a[1]) / 2 : a[1]);
          ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
          ctx.stroke();
          if (i === tr.length - 1) {
            ctx.beginPath();
            ctx.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
            ctx.lineTo(b[0], b[1]);
            ctx.stroke();
          }
        }
        hecho++;
      }
      if (hecho < plano.length) raf = requestAnimationFrame(cuadro);
      else fin();
    };
    raf = requestAnimationFrame(cuadro);
    return {
      promesa,
      cancelar() { if (raf) cancelAnimationFrame(raf); fin(); },
    };
  }

  function largoDe(trazos) {
    let l = 0;
    for (const t of trazos) for (let i = 1; i < t.length; i++) l += Math.hypot(t[i][0] - t[i - 1][0], t[i][1] - t[i - 1][1]);
    return l;
  }

  window.Mano = { beber, embeber, entintar, escribirRenglon, mancharTinta, pintarPapel, texturaTinta, cancelarBeber, trazosDeLinea, escribirTrazos, largoDe };
})();
