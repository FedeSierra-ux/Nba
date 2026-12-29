# Disparo externo del workflow (datos más frescos)

**Estado: preparado, NO activado.** Necesita una cuenta en un servicio externo y un token de GitHub que solo el dueño del
repositorio puede crear. Nada de esto se hace desde el código ni desde una sesión de Claude.

## Por qué

El cron de GitHub Actions es «mejor esfuerzo»: en la práctica la liviana corre unas **4,9 veces por día** en vez de 48. Medido sobre
lo publicado: la mediana de antigüedad del dato es de ≈ 3 h y el 64 % del tiempo tiene más de 2 h (la página ya avisa cuando pasan
2 h). Un disparador externo que llame a la API de GitHub cada 15 minutos no se saltea corridas.

El workflow `.github/workflows/actualizar.yml` ya acepta `workflow_dispatch` con la entrada `modo` (`liviano`, `completo` o
`lesiones`) y, como la concurrencia está separada por modo, un disparo liviano nunca reemplaza a una completa que está esperando.

**Medido otra vez el 29/12/2026** (últimas 100 corridas, del 16 al 28/12): el `schedule` de GitHub corrió **≈ 7 veces por día**,
con una mediana de 2 h 35 min entre corridas y un hueco máximo de 9 h 40 min. Desde la 0.17.0 existe el modo **`lesiones`**, que solo
lee el reporte oficial de lesiones de la NBA y los quintetos (2 archivos de nba.com) y vuelve a publicar el sitio: **no hace ninguna
consulta a LudoProps**. Es el disparo que más conviene activar: sin él, «lesiones cada 15 minutos» depende de la suerte del
`schedule` de GitHub.

## 1. El token (lo crea el dueño del repositorio)

GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token:

- **Resource owner**: la cuenta dueña del repo (`FedeSierra-ux`).
- **Repository access**: *Only select repositories* → `Nba` (nada más).
- **Permissions → Repository permissions → Actions: Read and write** (es el permiso que autoriza `workflow_dispatch`;
  *Metadata: Read* se agrega solo). Ningún otro permiso.
- **Expiration**: 90 días o 1 año (anotar la fecha: cuando vence, los disparos devuelven 401 y el cron de GitHub sigue como respaldo).
- Guardarlo solo en el servicio que dispara (cron-job.org o el secreto del Worker). **Nunca** en el repositorio, en un
  issue ni en un chat.

## 2. La llamada

```
POST https://api.github.com/repos/FedeSierra-ux/Nba/actions/workflows/actualizar.yml/dispatches
Authorization: Bearer <TOKEN>
Accept: application/vnd.github+json
X-GitHub-Api-Version: 2022-11-28
Content-Type: application/json
User-Agent: nba-semaforo-disparo

{"ref":"main","inputs":{"modo":"liviano"}}
```

Respuesta esperada: **204 No Content** (sin cuerpo). Errores típicos: 401 (token vencido o mal copiado), 403 (el token no tiene
Actions: write o no incluye este repositorio), 404 (nombre del workflow o del repo mal escrito), 422 (`ref` inexistente o
`modo` con un valor que no es `liviano`/`completo`/`lesiones`).

Prueba a mano (reemplazar `$TOKEN`; con el token solo en una variable de entorno de tu terminal):

```bash
curl -i -X POST \
  -H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.github+json" -H "X-GitHub-Api-Version: 2022-11-28" \
  https://api.github.com/repos/FedeSierra-ux/Nba/actions/workflows/actualizar.yml/dispatches \
  -d '{"ref":"main","inputs":{"modo":"liviano"}}'
```

Después, en la pestaña Actions debe aparecer una corrida «Actualizar datos NBA» con evento `workflow_dispatch`.

## 3A. cron-job.org (lo más simple, gratis)

1. Crear cuenta en cron-job.org.
2. *Create cronjob* → URL de arriba → *Advanced*: método **POST**, los 4 encabezados de arriba (Authorization incluido) y el cuerpo
   `{"ref":"main","inputs":{"modo":"liviano"}}`. Frecuencia: **cada 15 minutos** (`*/15`); no hace falta menos.
   **Recomendado desde la 0.17.0:** en vez de (o además de) ese, un cronjob con el cuerpo
   `{"ref":"main","inputs":{"modo":"lesiones"}}` **cada 15 minutos**, en los minutos 1, 16, 31 y 46 (la NBA publica el reporte en los
   minutos 0, 15, 30 y 45). No toca LudoProps, tarda ≈ 1 minuto y deja las lesiones y los quintetos al día.
3. (Opcional) Un segundo cronjob para la completa, a las 00:15, 03:15, … 21:15 UTC, con el cuerpo
   `{"ref":"main","inputs":{"modo":"completo"}}`. Si no se crea, la completa sigue saliendo por el `schedule` de GitHub.
4. Activar «Notify on failure» para enterarse si el token vence.

## 3B. Cloudflare Worker (alternativa)

```js
// wrangler.toml:   [triggers]  crons = ["*/15 * * * *"]
// Secreto:         npx wrangler secret put GH_TOKEN
export default {
  async scheduled(event, env) {
    const completo = event.cron === "15 0,3,6,9,12,15,18,21 * * *";          // solo si se agrega ese cron al wrangler.toml
    const r = await fetch("https://api.github.com/repos/FedeSierra-ux/Nba/actions/workflows/actualizar.yml/dispatches", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.GH_TOKEN}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "nba-semaforo-disparo",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ref: "main", inputs: { modo: completo ? "completo" : "liviano" } }),
    });
    if (r.status !== 204) console.log("GitHub respondió", r.status, await r.text());
  },
};
```

## Cuidado con la carga

Cada corrida liviana hace ≈ 17 consultas a LudoProps (el servidor gratuito de un amigo) y una completa ≈ 430. Cada 15 minutos son
≈ 1.600 consultas por día de livianas, contra ≈ 290 con el cron de GitHub. **Disparar solo livianas** (y, si hace falta, la completa
a las horas de arriba); no bajar de 10 minutos. Si LudoProps se queja, volver a 30 minutos.

El modo `lesiones` no entra en esa cuenta: son 2 consultas a archivos estáticos de nba.com por corrida (≈ 190 por día cada 15
minutos) y ninguna a LudoProps. Si se activa un solo disparo, que sea ese; las líneas y las cuotas siguen llegando con el `schedule`.

## Qué hace falta del usuario (pendiente)

1. Crear el token fine-grained (sección 1).
2. Crear la cuenta en cron-job.org o en Cloudflare y cargar el cronjob / Worker con ese token.
3. Opcional pero recomendado: definir la variable del repositorio `PAGES_MODO = workflow`
   (Settings → Secrets and variables → Actions → Variables), para que el workflow no dependa de consultar la API de Pages.
