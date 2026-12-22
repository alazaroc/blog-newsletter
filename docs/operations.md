# Operaciones: PlayingAWS Monthly Digest

El envío es el día 3 de cada mes a las 10:00 (hora de Madrid) y cubre el mes anterior. Incluye artículos y tutoriales. Un único correo al mes, automático, en inglés o español según elija cada suscriptor. Este repo es el backend; el contenido (`content.json`), los experimentos y el formulario viven en el repo del blog (`blog-web-code`).

## Cómo funciona

```text
Build del blog ──► /newsletter/content.json  (posts, tutoriales y experimentos públicos, EN y ES)
                          │
EventBridge Scheduler ──► Lambda blog-newsletter-digest ──► SES (Contact List, un topic por idioma)
 día 3, 10:00 Madrid       │  valida, guarda copia en S3, envía 1 correo por suscriptor
                           └► DynamoDB: bloqueo por mes + un registro por destinatario (sin duplicados)

Formulario del blog ──► API Gateway ──► Lambda blog-newsletter-api ──► SES (correo de confirmación)
```

- Suscripción con doble confirmación: el contacto solo existe en SES tras confirmar. Los enlaces de confirmación y baja abren la página del blog y actúan al pulsar un botón (POST), no al abrir el enlace, para que un escáner de correo no confirme ni dé de baja a nadie.
- Baja: un clic desde cualquier correo; borra el contacto. Los correos llevan `List-Unsubscribe` con baja en un clic (RFC 8058).
- Rebotes y quejas: la lista de supresión de SES (cuenta y configuration set) los bloquea. Hay alarmas de tasa de rebote (4 %) y de queja (0,08 %).
- Sin IA en el envío: el texto sale de la `description` de cada post y de los textos que tú escribes en cada experimento. No inventa nada.
- Si un mes no hay artículos ni experimentos públicos, no se envía nada y te llega un aviso.

## Registrar experimentos durante el mes

Se registran en `_data/newsletter/experiments.yml` del repo del blog. Normalmente se lo pides a Kiro («añade esto a los experimentos de la próxima newsletter») y él edita el fichero; no hace falta tocarlo a mano. Cada entrada lleva texto en inglés y español.

| Campo | Significado |
| --- | --- |
| `month` | Mes que cubre la edición. La del 3 de enero recoge `2026-12`. |
| `kind` | `experiment` (algo que pruebo) o `next` (algo que preparo; sección «What's next»). |
| `status` | `idea` (plan), `testing` (probando), `built` (implementado) o `learned` (conclusión ya contada). |
| `public` | Autorización explícita. Con `false` o ausente no sale en ningún sitio. |
| `related_post` | Slug de un artículo sobre lo mismo. Si ese artículo entra en la edición, el experimento se omite. |
| `link` | URL opcional. |

El fichero vive en el repo del blog: no pongas nada privado (my-brain, repos privados, trabajo, clientes). El build falla si una entrada pública no tiene texto en los dos idiomas.

## Comprobar una edición

```bash
# en el repo del blog: JEKYLL_ENV=production bundle exec jekyll build   (genera content.json)
make preview MONTH=2026-12            # HTML y texto en sample/
make dry-run MONTH=2026-12            # en AWS: valida enlaces, guarda copia en S3, cuenta destinatarios
make send-test TO=tu@correo.com MONTH=2026-12   # EN y ES a una dirección verificada, con el contenido de la build local
```

El dry-run y el envío real leen el contenido publicado en playingaws.com, así que lo nuevo del blog debe estar desplegado. `send-test` usa la build local y no necesita el blog desplegado. Las copias quedan en `s3://<bucket>/editions/<mes>/` (`en.html`, `es.html`, `.txt`, `edition.json`, `result.json`).

## Lanzar un mes a mano

```bash
make send MONTH=2026-12
```

Un mes ya enviado no se reenvía. Si un envío se interrumpe, repetir el mismo comando solo reintenta a quien falló. `make status MONTH=2026-12` muestra el estado (`SENT`, `FAILED`, `SKIPPED`, `SENDING`).

## Supervisar

- Al terminar cada ejecución llega un correo a `OWNER_EMAIL` (opcional) con enviados, rechazados y fallidos; también si se omite o la validación la bloquea.
- Errores de las Lambda, 5xx de la API y throttling de DynamoDB: los cubre `aws-observability` (router y revisión diaria, funciones `blog-*`) y llegan a Telegram.
- Rebote y queja de SES: dos alarmas de este stack publican en el tema central `all-projects-alerts-prod`, que reenvía a Telegram.
- Coste: lo cubre el presupuesto de la cuenta; el stack no crea otro.
- Logs: CloudWatch, grupos `/aws/lambda/blog-newsletter-*`.

## Despliegue

Un push a `main` ejecuta `.github/workflows/pipeline.yml` (lint, tests, synth y `cdk deploy` por OIDC). A mano:

```bash
make deploy   # opcional: OWNER_EMAIL=tu@correo.com
```

Crea el secreto HMAC en SSM (`/blog/newsletter/token-secret`, SecureString) si no existe, despliega el stack `blog-newsletter` (eu-west-1, cuenta `blog`) y configura el MAIL FROM `bounce.playingaws.com`. La salida `ApiUrl` va en `newsletter.api_url` del `_config.yml` del blog.

## Entregabilidad y producción en SES

- DKIM: ya verificado en `playingaws.com`. El stack añade DMARC (`p=quarantine`) y SPF/MX del MAIL FROM `bounce.playingaws.com`.
- La cuenta `blog` está en sandbox: solo envía a direcciones verificadas y 200 correos al día. Hay que pedir acceso de producción (SES, «Account dashboard»; la API es `put-account-details`). Sin él, los suscriptores reales no recibirían nada.

## Coste

Con unos cientos de suscriptores: SES 0,10 USD por cada 1.000 correos, el resto (Lambda, API Gateway, DynamoDB, S3, Scheduler) dentro de la capa gratuita o céntimos. Dos alarmas de CloudWatch, unos 0,20 USD al mes.

## Decisiones

- Idioma = topic de SES (`monthly-digest-en` / `-es`): no hace falta una tabla de suscriptores.
- DynamoDB solo para idempotencia, enfriamiento por correo (24 h) y tope de 40 confirmaciones por hora.
- Protección contra abuso: límite de API (5 req/s), campo trampa, tope horario, enfriamiento por dirección y respuesta idéntica exista o no la suscripción.
- Datos guardados: correo, idioma y fecha de confirmación; sin IP.
- Sin archivo público de ediciones por ahora (página con los números anteriores): obligaría a reconstruir el sitio tras cada envío. Tampoco hay descubrimiento automático en fuentes públicas.
