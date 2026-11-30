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
    ctxM.font = `${fs * escala}px ${fuente}`;
    const ancho = Math.ceil(ctxM.measureText(texto).width + fs * escala * 1.2);
    const alto = Math.ceil(fs * escala * 2.4);
    const baseL = fs * escala * 1.5;
    const pad = fs * escala * 0.4;
    const c = ctxM.canvas;
    c.width = ancho; c.height = alto;
    ctxM.font = `${fs * escala}px ${fuente}`;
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

  window.Mano = { beber, cancelarBeber, trazosDeLinea, escribirTrazos, largoDe };
})();
