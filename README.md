# Diario de T. S. Ryddle

El diario de Tom Ryddle en versión web, en castellano, para usar en una tablet.
Escribís con el lápiz, y después de una pausa la página se toma tu tinta y
el diario te responde en cursiva, letra por letra. Después la respuesta se
desvanece.

Basado en [riddle](https://github.com/MaximeRivest/riddle) de Maxime Rivest
(MIT), que hace lo mismo de forma nativa en una reMarkable Paper Pro. De ahí
salen la idea, la personalidad del diario y su protocolo de memoria
(traducidos) y la fuente Dancing Script.

## Cómo funciona

```
tablet (navegador)                      Cloudflare Worker
──────────────────                      ─────────────────
lápiz → canvas
2,8 s sin escribir → PNG de la página ──► /api/pagina
la tinta se desvanece                    ├─ arma catálogo + historial (KV)
                                         ├─ modelo con visión (Workers AI o Anthropic)
                                         ├─ interpreta ⟦mostrar:N⟧ y ⁂ transcripción
respuesta en cursiva, letra por letra ◄──┴─ guarda la página en KV
```

- La letra manuscrita no se pasa a texto en el navegador: la imagen va directo
  al modelo, así que también entiende dibujos.
- **Memoria:** cada página queda guardada en KV (la transcripción, la respuesta y
  tus trazos). Si escribís "muéstrame lo que escribí sobre...", el diario vuelve a
  dibujar esa página con tu propia letra.
- **Proveedor configurable:** Workers AI por defecto (sin API key), o Claude a
  través de la API de Anthropic, opcionalmente pasando por AI Gateway.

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

Te queda en `https://diario-ryddle.<tu-subdominio>.workers.dev`. En la tablet
lo abrís, tocás la tapa, ponés la clave una vez y usás "Agregar a pantalla de
inicio" para que se abra a pantalla completa como una app.

> La primera vez que uses un modelo de Meta en Workers AI puede que tengas que
> aceptar su licencia; si falla, mirá los logs con `npx wrangler tail`.

### Usar Claude en vez de Workers AI

Si a Workers AI le cuesta leer tu letra:

```sh
npx wrangler secret put ANTHROPIC_API_KEY
```

y en `wrangler.jsonc` poné `"PROVIDER": "anthropic"`. Para pasar por AI Gateway
(logs, caché, límites), cambiá `ANTHROPIC_BASE_URL` por
`https://gateway.ai.cloudflare.com/v1/<ACCOUNT_ID>/<GATEWAY>/anthropic`.

Otros modelos de Workers AI con visión se configuran en `WORKERS_AI_MODEL`.

## Probar en la tablet antes de desplegar

```sh
cp .dev.vars.example .dev.vars   # poné una clave
npm run dev                      # escucha en 0.0.0.0:8787
```

y en la tablet abrí `http://<ip-de-tu-compu>:8787`. Workers AI funciona en
modo local pero usa tu cuenta (requiere `wrangler login`).

## Uso

- **Tocá la tapa** para abrir el diario.
- **Escribí** y dejá de escribir unos segundos.
- **Empezar a escribir** borra la respuesta que está en la página.
- **"Muéstrame lo que escribí sobre..."** vuelve a dibujar una página vieja.
- **La cinta roja** (arriba a la derecha) abre las opciones: velocidad de la
  escritura, tiempo de espera, rechazo de la palma, cerrar el diario y borrar
  la memoria.

## Estructura

```
src/worker.js        API, prompt, memoria y proveedores
public/index.html    tapa, página y diálogos
public/app.js        lápiz, captura, animación de la escritura, recuerdos
public/styles.css
public/fonts/        Dancing Script (OFL)
wrangler.jsonc       configuración de Cloudflare
```

## Ideas pendientes

- Escritura trazo por trazo de verdad (esqueletizar la fuente como hace riddle)
  en lugar de revelar cada letra de izquierda a derecha.
- Streaming de la respuesta para que empiece a escribir antes.
