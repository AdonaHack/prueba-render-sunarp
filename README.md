# Partida Finder — versión Render

Adaptación del proyecto original con su diseño y los 71 resultados de las seis búsquedas guardadas en `cache.json`. No contiene `.env`, credenciales ni `node_modules`.

## Primera fase: probar desde Render (sin pagar)

1. Crear o utilizar un repositorio privado propio de GitHub. Subir el contenido descomprimido de este ZIP a la raíz. No subir el ZIP ni una carpeta contenedora.
2. Render → New → Web Service → conectar el repositorio. Runtime: Docker. Instance: Free. Health Check Path: `/health`.
3. Agregar en Environment una variable `APP_PASSWORD` con una contraseña privada de 12 caracteres o más. Nunca ponerla en GitHub.
4. Desplegar. Usar el enlace HTTPS generado por Render. El usuario para entrar es `consulta` y la contraseña es la de `APP_PASSWORD`. Compártela solamente con la persona autorizada.
5. Buscar `JMR PROYECTOS` y verificar que aparecen las partidas guardadas. Buscar una empresa nueva: se intentará abrir el formulario oficial en una sesión gráfica remota. La persona realiza la verificación manual y pulsa Consultar. La sesión se cierra a los 3 minutos.

Este flujo NO evita la verificación de SUNARP. No está probado desde Render: el portal puede bloquear la conexión desde una IP de nube, la vista puede no funcionar con los 512 MB de RAM del plan Free, o el formato de resultados puede haber cambiado. Si falla, la respuesta de caché seguirá disponible. No contrate un plan de pago para superar estos límites. Render limita las horas gratuitas del espacio de trabajo; no mantenga el servicio despierto artificialmente.

## Segunda fase: persistencia compartida con Cloudflare D1

Tras comprobar una consulta nueva con éxito, crear una base D1 en Cloudflare (Workers Free). Configurar las siguientes tres variables secretas en Render:

- `CF_ACCOUNT_ID`: ID de la cuenta de Cloudflare.
- `CF_D1_DATABASE_ID`: UUID de la base de datos creada.
- `CF_D1_API_TOKEN`: token de API restringido a la cuenta necesaria con permiso D1 Edit/Write. No usar la clave global ni enviarlo por chat.

La aplicación crea automáticamente las tablas `consultas` y `registros`. Las seis búsquedas originales permanecen en `cache.json`; las búsquedas posteriores exitosas se guardan en D1. La base permite volver a buscar por término y por coincidencia de empresa. Sin D1, las consultas nuevas quedan en memoria temporal; Render puede reiniciarse y borrarlas. Si el guardado falla, se avisa al usuario y no se afirma que la consulta quedó almacenada permanentemente.

## Límites funcionales

- Una sesión remota activa por instancia, con autenticación privada, sin automatizar el CAPTCHA.
- Los resultados guardados no son una certificación oficial ni representan necesariamente todas las coincidencias posibles.
- Si una empresa no está guardada, ello no significa que no exista.
- Se extraen los registros visibles de la tabla oficial; no se garantiza que se incluyan todas las páginas o coincidencias.
