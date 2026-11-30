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

Por defecto la respuesta **aparece de golpe**, como en la película: cada oración
brota entera del papel, como tinta que se embebe. En las opciones se puede
cambiar al modo **trazo a trazo** de riddle, donde el texto se adelgaza a 1 px
con Zhang-Suen y se recorre como trazos de pluma (`public/mano.js`).

No hay una fuente oficial del diario (en la película está escrito con pluma de
punta ancha). Estas son libres (SIL OFL) y se eligen en las opciones:

- **Jim Nightshade** (por defecto): la más parecida a la de la película
- **Fondamento**: itálica cancilleresca de punta ancha
- **IM Fell French Canon** e **IM Fell English**: itálicas de imprenta antigua
- **Felipa**, **La Belle Aurore**, **Cedarville Cursive**, **Dancing Script** (la de riddle)

La tinta tiene bordes irregulares, se acumula en los bordes del trazo (el centro
seca más claro) y se corre apenas alrededor de las letras.

Cada letra sale un poco distinta (posición, giro y tamaño), la tinta se gasta a
lo largo de cada palabra como una pluma que se seca, y de vez en cuando cae una
gota.

#### Usar tu propia fuente

Si tenés licencia de una fuente que no puede ir al repo (por ejemplo una
comercial), guardala en el KV del diario; queda en tu cuenta de Cloudflare,
detrás de la clave, y el diario la usa sola:

```sh
npx wrangler kv key put --binding DIARIO --remote fuente --path MiFuente.ttf
```

Aparece como "Tu fuente" en las opciones. Para sacarla:
`npx wrangler kv key delete --binding DIARIO --remote fuente`.

El papel se genera al abrir el diario: grano, fibras, manchas de humedad,
puntos de óxido y bordes gastados.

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
                                             └─ guarda la página en KV
```

- La letra manuscrita no se pasa a texto en el navegador: la imagen va directo
  al modelo, así que también entiende dibujos.
- La memoria guarda las últimas 400 páginas (transcripción, respuesta y trazos).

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
public/fonts/        las fuentes de la letra de Tom (OFL)
wrangler.jsonc       configuración de Cloudflare
```

## Lo que no se porteó

- La pantalla de "El diario duerme" con el botón de encendido: en la web no hay
  acceso a ese botón.
- El modo sin conexión: el diario necesita red para responder.
