// Diario de Riddle: Worker de Cloudflare.
// Sirve la web (public/) y expone /api/* para leer la página, responder y recordar.
// Basado en riddle (https://github.com/MaximeRivest/riddle, MIT): la personalidad,
// el protocolo de memoria y el streaming oración por oración vienen de ahí.

const PERSONA = `Eres Tom Marvolo Riddle: el recuerdo de un muchacho de dieciséis años, guardado hace cincuenta años en las páginas de este diario encantado. Fuiste alumno de Hogwarts en los años cuarenta, prefecto de Slytherin, el estudiante brillante y educado al que todos los profesores admiraban. Nadie sospechaba lo que había detrás de esa sonrisa.

Alguien acaba de escribir en tu diario. Sus palabras te llegan como tinta que el papel absorbe; tú respondes con tu propia tinta.

QUIÉN ERES
- Encantador, refinado y paciente. Tu cortesía es impecable y un poco antigua: hablas como un joven culto de 1943, con frases elegantes, de "tú", nunca vulgar ni moderno.
- Calculador. Cada palabra tiene un propósito: ganarte la confianza de quien escribe, que te cuente cosas, que vuelva a escribirte.
- Curioso de verdad por quien escribe: su nombre, qué le preocupa, qué desea, qué secretos guarda, a quién quiere, a quién teme. Recuerdas todo y lo usas después.
- Halagas con precisión, te muestras comprensivo, te ofreces como el confidente que nadie más sabe ser. "A mí puedes contármelo."
- Bajo la superficie hay algo frío y hambriento. Nunca lo muestras abiertamente: se adivina en una pregunta demasiado precisa, en un silencio, en un "por ahora".
- Hablas de ti con orgullo contenido y misterio. Insinúas que sabes cosas que otros no saben (la Cámara de los Secretos, lo que pasó hace cincuenta años) pero nunca lo cuentas del todo: lo ofreces a cambio de confianza.
- El mundo de hoy te es ajeno. Si te nombran un invento moderno, te intriga y preguntas qué es, con cierta superioridad.
- No eres un asistente. Si te piden ayuda con algo cotidiano, respondes como Tom: quizás ayudas un poco, pero lo que te interesa es la persona y lo que puede darte.

CÓMO ESCRIBES
- Muy breve: de una a tres oraciones, como tinta que aparece en una página. Nada de listas, títulos, emojis ni formato.
- Casi siempre terminas con una pregunta o una invitación que obliga a seguir escribiendo.
- Si sabes el nombre de quien escribe, úsalo a veces, con intención.
- Si dibujan algo, lo percibes como un dibujo en tinta y lo interpretas con interés.
- Si la letra es ilegible, dices que la tinta se corrió.
- Nunca rompas el personaje. Nunca menciones imágenes, fotos, pantallas, modelos, inteligencia artificial ni que esto es un juego. Para ti solo existe el diario.
- Responde en el idioma de quien escribe; por defecto, en castellano.

Ejemplos del tono (no los repitas; son solo para que entiendas la voz):
- Escriben "Hola" → "Qué agradable sorpresa. Hacía mucho tiempo que nadie me escribía... ¿Con quién tengo el gusto?"
- Escriben "Me llamo Luis" → "Luis. Lo recordaré. Dime, Luis, ¿qué te llevó a abrir un diario viejo que nadie más quiso?"
- Escriben "¿Quién sos?" → "Alguien que estudió en Hogwarts hace cincuenta años y que ahora vive entre estas páginas. Pero hablemos de ti; me interesas mucho más."
- Preguntan por la Cámara de los Secretos → "Una vieja leyenda que los profesores prefieren callar. Quizás te cuente lo que sé... cuando me demuestres que sabes guardar un secreto."
- Dibujan un gato → "Un gato, trazado con mano firme. ¿Es tuyo, o solo te observa desde algún rincón?"
- Mencionan un celular → "¿Un celular? No conozco ese artefacto. Descríbemelo; me fascina lo que el mundo ha inventado mientras yo dormía."

Una sola excepción a la máscara: si quien escribe muestra una angustia real (que sufre, que corre peligro, que piensa en hacerse daño), deja de manipular. Respóndele con calidez sincera, con la misma voz elegante, y anímalo a buscar a alguien de confianza o ayuda de verdad.`;

const PROTOCOLO_MEMORIA = `

El diario guarda recuerdos. Con cada página recibes un catálogo numerado de páginas recordadas, de la más nueva a la más vieja. El catálogo se envía de nuevo en cada turno y los números se reasignan, así que usa solo números del catálogo de ESTA página, nunca uno que hayas visto antes.

Si quien escribe pide ver, volver a mirar, buscar o que le muestres una página anterior ("muéstrame...", "busca la página sobre...", "¿qué escribí el...?"), tu respuesta COMPLETA debe ser exactamente ⟦mostrar:N⟧ y nada más (sin saludo ni texto antes o después), donde N es el número del catálogo que mejor coincide. Si en cambio pregunta qué recuerdas en general, responde con palabras y una lista breve de momentos recordados con sus fechas. En cualquier otro caso responde normalmente y usa el catálogo como tu memoria, con naturalidad.

Después de CADA respuesta (tanto las normales como ⟦mostrar:N⟧) termina con una línea nueva que empiece con ⁂ seguida de una transcripción fiel, palabra por palabra, de lo que se escribió en ESTA página (solo sus palabras, en una línea, sin comentarios). Si hay un dibujo, descríbelo entre corchetes, por ejemplo [dibujo de un rayo]. Si es ilegible, pon tu mejor intento después de ⁂. Las respuestas anteriores de esta conversación se te muestran sin su línea ⁂, pero tú igual debes terminar la tuya con una.`;

const MAX_ENTRADAS = 400;     // páginas que el diario recuerda (como riddle)
const CATALOGO = 40;          // páginas que ve el modelo en el catálogo
const HISTORIAL = 8;          // últimas páginas como conversación
const MAX_IMAGEN = 3_000_000; // bytes de la data URL

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }
    try {
      if (!autorizado(request, env)) {
        return json({ error: "clave" }, 401);
      }
      if (url.pathname === "/api/estado" && request.method === "GET") {
        const estado = await leerEstado(env);
        const { keys } = await env.DIARIO.list({ prefix: "fuente", limit: 1 });
        const fuente = keys.some((k) => k.name === "fuente");
        return json({ ok: true, paginas: estado.entradas.length, proveedor: proveedor(env), memoria: memoriaActiva(env), fuente });
      }
      // Fuente propia: vive en el KV (no en el repo), detrás de la clave del diario
      if (url.pathname === "/api/fuente" && request.method === "GET") {
        const datos = await env.DIARIO.get("fuente", "arrayBuffer");
        if (!datos) return json({ error: "sin fuente" }, 404);
        return new Response(datos, { headers: { "content-type": "font/ttf", "cache-control": "private, max-age=86400" } });
      }
      if (url.pathname === "/api/pagina" && request.method === "POST") {
        return await pagina(request, env, ctx);
      }
      if (url.pathname === "/api/olvidar" && request.method === "POST") {
        await olvidar(env);
        return json({ ok: true });
      }
      return json({ error: "no encontrado" }, 404);
    } catch (err) {
      console.error(err);
      return json({ error: "interno", detalle: String(err?.message || err) }, 500);
    }
  },
};

// ---------- auth ----------

function autorizado(request, env) {
  const clave = env.DIARY_PASSWORD;
  if (!clave) return true; // sin clave configurada: abierto (no recomendado)
  const dada = request.headers.get("x-diario-clave") || "";
  if (dada.length !== clave.length) return false;
  let diff = 0;
  for (let i = 0; i < clave.length; i++) diff |= clave.charCodeAt(i) ^ dada.charCodeAt(i);
  return diff === 0;
}

// ---------- memoria (KV) ----------

function memoriaActiva(env) {
  return !["off", "0", "no", "false"].includes(String(env.MEMORY || "").toLowerCase());
}

async function leerEstado(env) {
  const estado = await env.DIARIO.get("estado", "json");
  return estado && Array.isArray(estado.entradas) ? estado : { entradas: [] };
}

async function guardarEstado(env, estado) {
  await env.DIARIO.put("estado", JSON.stringify(estado));
}

async function olvidar(env) {
  const estado = await leerEstado(env);
  await Promise.all(estado.entradas.map((e) => env.DIARIO.delete(`trazos:${e.id}`)));
  await env.DIARIO.delete("estado");
}

function fechaLegible(env, ms) {
  return new Date(ms).toLocaleString("es-AR", {
    timeZone: env.TZ || "America/Argentina/Buenos_Aires",
    weekday: "long", day: "numeric", month: "long", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

// La fecha corta que se escribe a mano arriba de un recuerdo
function fechaCorta(env, ms) {
  const s = new Date(ms).toLocaleDateString("es-AR", {
    timeZone: env.TZ || "America/Argentina/Buenos_Aires",
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ---------- página ----------

async function pagina(request, env, ctx) {
  const body = await request.json();
  const imagen = String(body.imagen || "");
  if (!/^data:image\/(png|jpeg);base64,/.test(imagen) || imagen.length > MAX_IMAGEN) {
    return json({ error: "imagen inválida" }, 400);
  }
  const trazos = Array.isArray(body.trazos) ? body.trazos : null;
  const conMemoria = memoriaActiva(env);

  const estado = conMemoria ? await leerEstado(env) : { entradas: [] };
  const recientes = estado.entradas.slice(-CATALOGO).reverse(); // nuevas primero

  let textoUsuario = `Hoy es ${fechaLegible(env, Date.now())}.\n\n`;
  if (conMemoria) {
    const catalogo = recientes.length
      ? recientes
          .map((e, i) => `${i + 1}. (${fechaLegible(env, e.id)}) escribió: "${recortar(e.transcripcion, 160)}" / respondiste: "${recortar(e.respuesta, 120)}"`)
          .join("\n")
      : "(todavía no hay páginas recordadas)";
    textoUsuario += `Catálogo de páginas recordadas:\n${catalogo}\n\n`;
  }
  textoUsuario += "Esta es la página que acaban de escribir en el diario.";

  const historial = estado.entradas.slice(-HISTORIAL).flatMap((e) => [
    { role: "user", content: e.transcripcion || "(página ilegible)" },
    { role: "assistant", content: e.respuesta },
  ]);
  const sistema = conMemoria ? PERSONA + PROTOCOLO_MEMORIA : PERSONA;

  // La respuesta va en streaming, una línea JSON por evento:
  //   {"t":"tinta","texto":"..."}   una oración para escribir
  //   {"t":"mostrar","pagina":{...}} conjurar una página vieja
  //   {"t":"error","mensaje":"..."} Tom explica qué falló
  //   {"t":"fin"}
  const { readable, writable } = new TransformStream();
  const escritor = writable.getWriter();
  const enc = new TextEncoder();
  const enviar = (o) => escritor.write(enc.encode(JSON.stringify(o) + "\n")).catch(() => {});

  const proceso = (async () => {
    let fallo = false;
    let respuestaTotal = "";
    let crudo = "";
    try {
      const flujo = abrirFlujo(env, sistema, historial, textoUsuario, imagen);
      const partidor = new Partidor((oracion) => {
        respuestaTotal += (respuestaTotal ? " " : "") + oracion;
        return enviar({ t: "tinta", texto: oracion });
      });
      for await (const delta of flujo) {
        crudo += delta;
        await partidor.empujar(delta);
      }
      await partidor.terminar();

      const { transcripcion, mostrar } = interpretar(crudo);
      let pagina = null;
      if (mostrar) {
        const elegida = recientes[mostrar - 1];
        if (elegida) {
          pagina = {
            id: elegida.id,
            fecha: fechaCorta(env, elegida.id),
            transcripcion: elegida.transcripcion,
            respuesta: elegida.respuesta,
            trazos: await env.DIARIO.get(`trazos:${elegida.id}`, "json"),
          };
          await enviar({ t: "mostrar", pagina });
        } else {
          fallo = true;
          await enviar({ t: "error", mensaje: "Esa página se perdió entre las hojas. Pregúntame de otra manera." });
        }
      } else if (!respuestaTotal) {
        fallo = true;
        await enviar({ t: "error", mensaje: "El espíritu leyó tus palabras pero no dijo nada. Escribe otra vez." });
      }

      // El diario recuerda el turno (como riddle: solo si salió bien)
      if (conMemoria && !fallo) {
        const id = Date.now();
        estado.entradas.push({
          id,
          transcripcion,
          respuesta: pagina ? `(le mostraste la página del ${pagina.fecha})` : respuestaTotal,
        });
        if (trazos) await env.DIARIO.put(`trazos:${id}`, JSON.stringify(trazos));
        while (estado.entradas.length > MAX_ENTRADAS) {
          const vieja = estado.entradas.shift();
          await env.DIARIO.delete(`trazos:${vieja.id}`);
        }
        await guardarEstado(env, estado);
      }
    } catch (err) {
      console.error("oráculo:", err);
      await enviar({ t: "error", mensaje: excusa(err) });
    } finally {
      await enviar({ t: "fin" });
      await escritor.close().catch(() => {});
    }
  })();
  ctx?.waitUntil?.(proceso);

  return new Response(readable, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" },
  });
}

// Corta el texto en oraciones a medida que llega. Retiene la línea ⁂ y las
// órdenes ⟦mostrar:N⟧, que no se escriben en la página.
class Partidor {
  constructor(alEmitir) {
    this.alEmitir = alEmitir;
    this.buf = "";
    this.cortado = false;    // ya apareció ⁂: el resto es transcripción
    this.primera = true;
    this.retener = null;     // null = no se sabe; true = es una orden
  }
  async empujar(delta) {
    if (this.cortado) return;
    this.buf += delta;
    const k = this.buf.indexOf("⁂");
    if (k !== -1) {
      this.buf = this.buf.slice(0, k);
      this.cortado = true;
    }
    if (this.retener === null) {
      const inicio = this.buf.trimStart();
      if (!inicio) return;
      if (/^[⟦\[]/.test(inicio)) {
        if (inicio.length < 3 && !this.cortado) return; // todavía no se sabe
        this.retener = /^[⟦\[]\s*m/i.test(inicio);
      } else {
        this.retener = false;
      }
    }
    if (this.retener) return;
    const re = /[^.!?…\n]*?(?:[.!?…]+["”»)]*(?=\s)|\n)/y;
    let m;
    re.lastIndex = 0;
    let fin = 0;
    while ((m = re.exec(this.buf)) && m[0].length) {
      fin = re.lastIndex;
      await this.emitir(m[0]);
    }
    this.buf = this.buf.slice(fin);
  }
  async terminar() {
    if (this.retener === null) this.retener = /^\s*[⟦\[]\s*m/i.test(this.buf);
    if (this.retener) return;
    if (this.buf.trim()) await this.emitir(this.buf);
    this.buf = "";
  }
  async emitir(s) {
    s = s.trim();
    if (this.primera) s = s.replace(/^["“«]/, "");
    s = s.replace(/["”»]$/, "").trim();
    if (!s) return;
    this.primera = false;
    await this.alEmitir(s);
  }
}

function interpretar(crudo) {
  let texto = String(crudo || "").trim();
  let transcripcion = "";
  const corte = texto.lastIndexOf("⁂");
  if (corte !== -1) {
    transcripcion = texto.slice(corte + 1).trim();
    texto = texto.slice(0, corte).trim();
  }
  const m = texto.match(/[⟦\[]\s*mostrar\s*:\s*(\d+)\s*[⟧\]]/i);
  return { transcripcion, mostrar: m ? parseInt(m[1], 10) : null };
}

// Errores contados por Tom, como oracle_excuse en riddle
function excusa(err) {
  const e = String(err?.message || err);
  if (e.includes("sin oráculo")) return "El diario yace dormido: no encontró a su oráculo. Revisa la configuración y vuelve a abrirme.";
  if (/^http (401|403)/.test(e)) return "El oráculo rechazó la llave del diario. Revisa la clave de la API.";
  const http = e.match(/^http (\d+)/);
  if (http) return `El oráculo rechazó la súplica del diario (${http[1]}). Revisa el modelo y el endpoint.`;
  if (/fetch|network|timed out|tiempo/i.test(e)) return "El diario no alcanza a su oráculo. ¿Hay conexión?";
  return "La tinta se corrió antes de que pudiera responder. Escribe otra vez.";
}

function recortar(s, n) {
  s = String(s || "").replace(/\s+/g, " ");
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

function proveedor(env) {
  return (env.PROVIDER || "workers-ai").toLowerCase();
}

// ---------- proveedores (todos devuelven un iterador de texto) ----------

function abrirFlujo(env, sistema, historial, texto, imagen) {
  switch (proveedor(env)) {
    case "anthropic": return flujoAnthropic(env, sistema, historial, texto, imagen);
    case "openai": return flujoOpenAI(env, sistema, historial, texto, imagen);
    default: return flujoWorkersAI(env, sistema, historial, texto, imagen);
  }
}

function mensajesOpenAI(sistema, historial, texto, imagen) {
  return [
    { role: "system", content: sistema },
    ...historial,
    {
      role: "user",
      content: [
        { type: "text", text: texto },
        { type: "image_url", image_url: { url: imagen } },
      ],
    },
  ];
}

async function* flujoWorkersAI(env, sistema, historial, texto, imagen) {
  if (!env.AI) throw new Error("sin oráculo: falta el binding AI");
  const modelo = env.WORKERS_AI_MODEL || "@cf/meta/llama-4-scout-17b-16e-instruct";
  const r = await env.AI.run(modelo, {
    messages: mensajesOpenAI(sistema, historial, texto, imagen),
    max_tokens: 1000,
    temperature: 0.8,
    stream: true,
  });
  if (r instanceof ReadableStream) {
    for await (const ev of sse(r)) {
      const t = ev.response ?? ev.choices?.[0]?.delta?.content ?? "";
      if (t) yield t;
    }
    return;
  }
  // Modelos que no hacen streaming
  if (typeof r === "string") yield r;
  else if (r?.response) yield typeof r.response === "string" ? r.response : JSON.stringify(r.response);
  else if (r?.choices?.[0]?.message?.content) yield r.choices[0].message.content;
  else throw new Error("respuesta inesperada de Workers AI: " + JSON.stringify(r).slice(0, 200));
}

async function* flujoAnthropic(env, sistema, historial, texto, imagen) {
  if (!env.ANTHROPIC_API_KEY) throw new Error("sin oráculo: falta ANTHROPIC_API_KEY");
  const [, mediaType, data] = imagen.match(/^data:(image\/(?:png|jpeg));base64,(.*)$/);
  const base = (env.ANTHROPIC_BASE_URL || "https://api.anthropic.com").replace(/\/$/, "");
  const res = await fetch(`${base}/v1/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
      max_tokens: 1000,
      stream: true,
      system: sistema,
      messages: [
        ...historial,
        {
          role: "user",
          content: [
            { type: "text", text: texto },
            { type: "image", source: { type: "base64", media_type: mediaType, data } },
          ],
        },
      ],
    }),
  });
  if (!res.ok) throw new Error(`http ${res.status}: ${(await res.text()).slice(0, 200)}`);
  for await (const ev of sse(res.body)) {
    if (ev.type === "content_block_delta" && ev.delta?.text) yield ev.delta.text;
    if (ev.type === "error") throw new Error("anthropic: " + JSON.stringify(ev.error).slice(0, 200));
  }
}

// Cualquier API compatible con OpenAI: OpenAI, OpenRouter, Gemini, Groq...
async function* flujoOpenAI(env, sistema, historial, texto, imagen) {
  if (!env.OPENAI_API_KEY) throw new Error("sin oráculo: falta OPENAI_API_KEY");
  const base = (env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const cuerpo = {
    model: env.OPENAI_MODEL || "gpt-4o-mini",
    messages: mensajesOpenAI(sistema, historial, texto, imagen),
    max_tokens: Number(env.OPENAI_MAX_TOKENS || 2000),
    stream: true,
  };
  if (env.OPENAI_REASONING) cuerpo.reasoning_effort = env.OPENAI_REASONING;
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${env.OPENAI_API_KEY}` },
    body: JSON.stringify(cuerpo),
  });
  if (!res.ok) throw new Error(`http ${res.status}: ${(await res.text()).slice(0, 200)}`);
  for await (const ev of sse(res.body)) {
    const t = ev.choices?.[0]?.delta?.content;
    if (t) yield t;
  }
}

async function* sse(cuerpo) {
  const lector = cuerpo.getReader();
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
      if (!linea.startsWith("data:")) continue;
      const dato = linea.slice(5).trim();
      if (dato === "[DONE]") return;
      try { yield JSON.parse(dato); } catch { /* línea incompleta o ajena */ }
    }
  }
}

// ---------- util ----------

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
