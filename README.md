# Diario de T. M. Riddle

El diario de Tom Riddle en versión web, en castellano, para usar en una tablet.
Escribís con el lápiz; después de una pausa **la página se bebe tu tinta** y
Tom te responde escribiendo a mano, trazo a trazo. Después su respuesta
también se hunde en el papel.

Es un port web de [riddle](https://github.com/MaximeRivest/riddle) de Maxime
Rivest (MIT), que hace lo mismo de forma nativa en una reMarkable Paper Pro.
Replica su comportamiento:

| Hacés esto | Y pasa esto |
|---|---|
| Escribís y dejás descansar la pluma | La tinta se disuelve en granos (14 etapas, como `dissolve_pass`), mientras el oráculo ya está leyendo |
| Esperás | Una gota de tinta late en el centro; Tom escribe su respuesta **oración por oración** a medida que llega, centrada y con vaivén |
| No hacés nada | La respuesta queda unos segundos (más si es larga) y se disuelve |
| Escribís *"muéstrame lo que escribí sobre..."* | La página vieja sube a través del papel en tinta desteñida: la fecha a mano, tu letra tal como la escribiste y la respuesta vieja de Tom. Tocá con el lápiz y vuelve la página de hoy |
| Escribís *"¿qué recuerdas?"* | Tom responde con una lista de momentos recordados |
| Dibujás un **?** grande y solo | Aparece la guía (detección geométrica local, sin oráculo) |
| Das vuelta el lápiz o usás su botón | Borra |
| Tocás con cinco dedos | Se cierra el diario |
| Algo falla | Tom explica el problema en personaje, en la página |

### La letra de Tom

La respuesta **aparece de golpe**, como en la película: cada oración brota entera
del papel, como tinta que se embebe. En las opciones se puede cambiar al modo
**trazo a trazo** de riddle, donde el texto se adelgaza a 1 px con Zhang-Suen y
se recorre como trazos de pluma (`public/mano.js`).

La letra de Tom es **una sola fuente que no está en el repo**: vive en el KV del
diario, en tu cuenta de Cloudflare, detrás de la clave. Así se puede usar una
fuente comercial con licencia sin publicarla. Para cargarla o cambiarla:

```sh
npx wrangler kv key put --binding DIARIO --remote fuente --path MiFuente.ttf
```

Si no hay ninguna cargada, el diario usa una cursiva del sistema.

Cada letra sale un poco distinta (posición, giro y tamaño), la tinta se gasta a
lo largo de cada palabra como una pluma que se seca, y cada tanto una letra sale
cargada de tinta, más oscura y con un charquito donde la pluma se detuvo. La
tinta tiene bordes irregulares, se acumula en los bordes del trazo y se corre
apenas alrededor de las letras.

Tu propia letra se escribe con una pluma de punta ancha (el grosor depende de la
dirección del trazo), con la presión del lápiz, y se seca con los mismos efectos.

Los menús usan IM Fell English e IM Fell French Canon (SIL OFL), tipografías de
imprenta antigua. El papel se genera al abrir el diario: grano, fibras, manchas
de humedad, puntos de óxido y bordes gastados.

### La historia

El diario cuenta una historia en cinco actos que avanza con las páginas, como
en el libro:

1. **Primer contacto**: Tom quiere saber quién sos.
2. **Confianza**: se vuelve tu confidente.
3. **El secreto**: la Cámara de los Secretos y un recuerdo que te ofrece mostrar.
4. **La sombra**: la máscara empieza a resbalar.
5. **La revelación**: Tom prepara el terreno y, cuando le pedís saber quién es,
   TOM MARVOLO RIDDLE se escribe en la página y sus letras se reacomodan hasta
   formar I AM LORD VOLDEMORT.

Cada acto dura un mínimo de páginas (3, 5, 6 y 6). Mencionar la Cámara, a Harry
Potter o a Voldemort puede adelantarlo, de a un acto por vez. La revelación
necesita al menos 3 páginas en el acto 5 y nunca llega antes de la página 15.
"Hacer que olvide todo" reinicia la historia; en las opciones se ve en qué
capítulo va.

### La personalidad

El prompt (`src/worker.js`) describe a Tom con detalle: el prefecto encantador
de 1943, calculador, que halaga, pregunta, recuerda y ofrece secretos a cambio
de confianza, con la amenaza siempre debajo de la superficie. Los modelos
chicos actúan peor; si Tom suena genérico, probá con Claude o Gemini.

## Cómo funciona

```
tablet (navegador)                          Cloudflare Worker
──────────────────                          ─────────────────
lápiz → canvas
pausa → PNG de la página ─────────────────► /api/pagina
la tinta se disuelve                         ├─ catálogo + historial (KV)
gota latiendo                                ├─ modelo con visión, en streaming
oración → esqueleto → trazos ◄── NDJSON ─────┤  (Workers AI, Anthropic u OpenAI-compatible)
                                             ├─ corta en oraciones, retiene ⁂ y ⟦mostrar:N⟧
                                             └─ devuelve la página para que el navegador la guarde
```

- La letra manuscrita no se pasa a texto en el navegador: la imagen va directo
  al modelo, así que también entiende dibujos.
- El diario recuerda las últimas 400 páginas; el registro, las últimas 500.

## Desplegar en Cloudflare

```sh
npm install
npx wrangler login

# 1. Crear el KV y poner el id en wrangler.jsonc
npx wrangler kv namespace create DIARIO

# 2. Clave para que nadie más use tu cuota (recomendado)
npx wrangler secret put DIARY_PASSWORD

# 3. Desplegar
npm run deploy
```

Queda en `https://diario-ryddle.<tu-subdominio>.workers.dev`. En la tablet lo
abrís, tocás la tapa, ponés la clave una vez y usás "Agregar a pantalla de
inicio" para que se abra a pantalla completa como una app.

> La primera vez que uses un modelo de Meta en Workers AI puede que tengas que
> aceptar su licencia; si falla, mirá los logs con `npx wrangler tail`.

### Proveedores

En `wrangler.jsonc`, `PROVIDER` elige el oráculo:

| `PROVIDER` | Qué necesita |
|---|---|
| `workers-ai` (por defecto) | Nada más. Modelo en `WORKERS_AI_MODEL` |
| `anthropic` | `npx wrangler secret put ANTHROPIC_API_KEY`. Opcional: `ANTHROPIC_BASE_URL` apuntando a AI Gateway |
| `openai` | `npx wrangler secret put OPENAI_API_KEY`, más `OPENAI_BASE_URL` y `OPENAI_MODEL`. Sirve para OpenAI, OpenRouter, Gemini, Groq... |

Si a Workers AI le cuesta leer tu letra cursiva, probá con Claude o Gemini.

Otras variables: `TZ` (fechas de los recuerdos) y `MEMORY` (`off` apaga la memoria).

El KV solo guarda la letra de Tom (clave `fuente`). Las charlas no salen del
dispositivo, salvo para ir al modelo en cada página.

## Probar en la tablet antes de desplegar

```sh
cp .dev.vars.example .dev.vars   # poné una clave
npm run dev                      # escucha en 0.0.0.0:8787
```

y en la tablet abrí `http://<ip-de-tu-compu>:8787`.

## Opciones (la cinta roja, arriba a la derecha)

Letra del diario, velocidad de la pluma, espera antes de leer, rechazo de la
palma, cerrar el diario, cambiar la clave y borrar la memoria.

## Estructura

```
src/worker.js        API, prompt, memoria, streaming y proveedores
public/index.html    tapa, página y diálogos
public/app.js        lápiz, goma, gestos, respuesta, recuerdos y guía
public/mano.js       tinta que se bebe y que brota, la mano de Tom y el papel viejo
public/styles.css
public/fonts/        IM Fell, la tipografía de los menús (OFL)
wrangler.jsonc       configuración de Cloudflare
```

## Lo que no se porteó

- La pantalla de "El diario duerme" con el botón de encendido: en la web no hay
  acceso a ese botón.
- El modo sin conexión: el diario necesita red para responder.
