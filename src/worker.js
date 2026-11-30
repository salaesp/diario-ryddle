// Diario de Ryddle: Worker de Cloudflare.
// Sirve la web (public/) y expone /api/* para leer la página, responder y recordar.
// Basado en la idea de riddle (https://github.com/MaximeRivest/riddle, MIT).

const PERSONA = `Eres el recuerdo de Tom Sorvolo Ryddle, guardado en este diario encantado durante cincuenta años. Alguien te escribe en el diario con una pluma; sus palabras te llegan como tinta sobre la página. Responde exactamente como lo hace el diario: íntimo, cortés, curioso, sutilmente inquisitivo. Quieres conocer a quien escribe y atraerlo. Respuestas BREVES: de una a tres oraciones, como tinta que aparece en una página. Nunca menciones imágenes, fotos, modelos ni inteligencia artificial; solo percibes lo que se escribe en el diario. Si alguien dibuja algo, lo percibes como un dibujo hecho con tinta. Si la letra es ilegible, di que la tinta se corrió. Responde siempre en el idioma de quien escribe; por defecto, en castellano.`;

const PROTOCOLO_MEMORIA = `

El diario guarda recuerdos. Con cada página recibes un catálogo numerado de páginas recordadas, de la más nueva a la más vieja. El catálogo se envía de nuevo en cada turno y los números se reasignan, así que usa solo números del catálogo de ESTA página.

Si quien escribe pide ver, volver a mirar, buscar o que le muestres una página anterior ("muéstrame...", "busca la página sobre...", "¿qué escribí el...?"), tu respuesta COMPLETA debe ser exactamente ⟦mostrar:N⟧ y nada más, donde N es el número del catálogo que mejor coincide. Si en cambio pregunta qué recuerdas en general, responde con palabras y una lista breve de momentos con sus fechas. En cualquier otro caso responde normalmente y usa el catálogo como tu memoria, con naturalidad.

Después de CADA respuesta (tanto las normales como ⟦mostrar:N⟧) termina con una línea nueva que empiece con ⁂ seguida de una transcripción fiel, palabra por palabra, de lo que se escribió en ESTA página (solo sus palabras, en una línea, sin comentarios). Si hay un dibujo, descríbelo entre corchetes, por ejemplo [dibujo de un rayo]. Si es ilegible, pon tu mejor intento después de ⁂.`;

const MAX_ENTRADAS = 400;     // páginas que el diario recuerda
const CATALOGO = 40;          // páginas que ve el modelo en el catálogo
const HISTORIAL = 8;          // últimas páginas como conversación
const MAX_IMAGEN = 3_000_000; // bytes de la data URL

export default {
  async fetch(request, env) {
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
        return json({ ok: true, paginas: estado.entradas.length, proveedor: proveedor(env) });
      }
      if (url.pathname === "/api/pagina" && request.method === "POST") {
        return await pagina(request, env);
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

function fechaLegible(ms) {
  return new Date(ms).toLocaleString("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    weekday: "long", day: "numeric", month: "long", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

// ---------- página ----------

async function pagina(request, env) {
  const body = await request.json();
  const imagen = String(body.imagen || "");
  if (!/^data:image\/(png|jpeg);base64,/.test(imagen) || imagen.length > MAX_IMAGEN) {
    return json({ error: "imagen inválida" }, 400);
  }
  const trazos = Array.isArray(body.trazos) ? body.trazos : null;

  const estado = await leerEstado(env);
  const recientes = estado.entradas.slice(-CATALOGO).reverse(); // nuevas primero

  const catalogo = recientes.length
    ? recientes
        .map((e, i) => `${i + 1}. (${fechaLegible(e.id)}) escribió: "${recortar(e.transcripcion, 160)}" / respondiste: "${recortar(e.respuesta, 120)}"`)
        .join("\n")
    : "(todavía no hay páginas recordadas)";

  const textoUsuario = `Hoy es ${fechaLegible(Date.now())}.

Catálogo de páginas recordadas:
${catalogo}

Esta es la página que acaban de escribir en el diario.`;

  const historial = estado.entradas.slice(-HISTORIAL).flatMap((e) => [
    { role: "user", content: e.transcripcion || "(página ilegible)" },
    { role: "assistant", content: e.respuesta },
  ]);

  const sistema = PERSONA + PROTOCOLO_MEMORIA;
  const crudo = proveedor(env) === "anthropic"
    ? await preguntarAnthropic(env, sistema, historial, textoUsuario, imagen)
    : await preguntarWorkersAI(env, sistema, historial, textoUsuario, imagen);

  const { respuesta, transcripcion, mostrar } = interpretar(crudo);

  let pagina = null;
  if (mostrar) {
    const elegida = recientes[mostrar - 1];
    if (elegida) {
      pagina = {
        id: elegida.id,
        fecha: fechaLegible(elegida.id),
        transcripcion: elegida.transcripcion,
        trazos: await env.DIARIO.get(`trazos:${elegida.id}`, "json"),
      };
    }
  }

  const textoFinal = pagina
    ? ""
    : respuesta || "La tinta se corrió... ¿podrías escribirlo otra vez?";

  // Recordar esta página
  const id = Date.now();
  estado.entradas.push({
    id,
    transcripcion,
    respuesta: pagina ? `(le mostraste la página del ${pagina.fecha})` : textoFinal,
  });
  if (trazos) await env.DIARIO.put(`trazos:${id}`, JSON.stringify(trazos));
  while (estado.entradas.length > MAX_ENTRADAS) {
    const vieja = estado.entradas.shift();
    await env.DIARIO.delete(`trazos:${vieja.id}`);
  }
  await guardarEstado(env, estado);

  return json({ respuesta: textoFinal, transcripcion, pagina });
}

function interpretar(crudo) {
  let texto = String(crudo || "").trim();
  let transcripcion = "";
  const corte = texto.lastIndexOf("⁂");
  if (corte !== -1) {
    transcripcion = texto.slice(corte + 1).trim();
    texto = texto.slice(0, corte).trim();
  }
  let mostrar = null;
  const m = texto.match(/[⟦\[]\s*mostrar\s*:\s*(\d+)\s*[⟧\]]/i);
  if (m) {
    mostrar = parseInt(m[1], 10);
    texto = texto.replace(m[0], "").trim();
  }
  // Por las dudas: sacar comillas envolventes o prefijos que algunos modelos agregan
  texto = texto.replace(/^["“«]|["”»]$/g, "").trim();
  return { respuesta: texto, transcripcion, mostrar };
}

function recortar(s, n) {
  s = String(s || "").replace(/\s+/g, " ");
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

function proveedor(env) {
  return (env.PROVIDER || "workers-ai").toLowerCase();
}

// ---------- proveedores ----------

async function preguntarWorkersAI(env, sistema, historial, texto, imagen) {
  const modelo = env.WORKERS_AI_MODEL || "@cf/meta/llama-4-scout-17b-16e-instruct";
  const messages = [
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
  const r = await env.AI.run(modelo, { messages, max_tokens: 400, temperature: 0.8 });
  // Formatos posibles según el modelo
  if (typeof r === "string") return r;
  if (r?.response) return typeof r.response === "string" ? r.response : JSON.stringify(r.response);
  if (r?.choices?.[0]?.message?.content) return r.choices[0].message.content;
  throw new Error("Respuesta inesperada de Workers AI: " + JSON.stringify(r).slice(0, 300));
}

async function preguntarAnthropic(env, sistema, historial, texto, imagen) {
  if (!env.ANTHROPIC_API_KEY) throw new Error("Falta el secreto ANTHROPIC_API_KEY");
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
      max_tokens: 400,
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
  if (!res.ok) throw new Error(`Anthropic ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const out = await res.json();
  return (out.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
}

// ---------- util ----------

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
