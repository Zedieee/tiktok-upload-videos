# Automatizador de Videos de TikTok (Google Drive + Zernio + Vercel)

Este proyecto es un **robot en la nube** construido con Next.js que publica automáticamente 3 videos diarios en tu cuenta de TikTok (`@arenadepaises`) sin que tengas que subirlos manualmente.

---

## ¿Para qué sirve y cómo funciona?

Imagina que tienes una bandeja de entrada en Google Drive. Todos los días por la mañana, una rutina automática deja ahí tus videos listos. Este sistema actúa como un asistente que revisa esa bandeja, sube los videos junto con su portada a TikTok y los deja organizados.

El flujo funciona así, paso a paso:

1. **La carpeta de espera (`TikTok_Cola`):** Una tarea automática genera todos los días 3 videos verticales (`MP4`), 3 imágenes de portada (`JPG`, `PNG` o `WEBP`) y un archivo de instrucciones llamado `manifest.json` (con el texto y hashtags de cada video), y los guarda en esta carpeta de Google Drive.
2. **El despertador automático (Vercel Cron):** Todos los días a la **1:00 PM (hora centro de México)**, Vercel despierta este código de forma automática.
3. **Subida y programación (Zernio API):** El código lee el archivo `manifest.json`, descarga cada video junto con su portada desde Google Drive y se los envía a **Zernio** (la plataforma conectada a tu TikTok).
4. **Publicación escalonada cada 10 minutos:** Para evitar publicar los 3 videos de golpe, el sistema los programa automáticamente con **10 minutos de separación** entre uno y otro desde el momento en que corre (por ejemplo: 1:02 PM, 1:12 PM y 1:22 PM).
5. **Limpieza automática (`TikTok_Publicados`):** Una vez que Zernio confirma que un video quedó programado sin errores, el robot mueve tanto el video como su portada y el `manifest.json` a la carpeta `TikTok_Publicados`. Así, al día siguiente la cola vuelve a estar limpia.

---

## Estructura del proyecto

Si abres las carpetas del repositorio, esto es lo que hace cada archivo importante:

```text
tiktok-upload-videos/
├── app/api/cron/publish-tiktok/route.ts   # El "cerebro" que se ejecuta cada día y coordina todo
├── lib/drive.ts                           # Conecta con Google Drive (lee, descarga y mueve archivos)
├── lib/zernio.ts                          # Conecta con Zernio (sube videos/portadas y agenda en TikTok)
├── types/manifest.ts                      # Define la estructura que debe tener el archivo manifest.json
├── vercel.json                            # Configura el reloj automático (Cron Job) en Vercel
└── .env.local                             # Tus llaves secretas en local (nunca se sube a GitHub)
```

---

## Formato que espera en Google Drive

Dentro de la carpeta **`TikTok_Cola`** en Google Drive deben existir estos archivos antes de que corra el reloj:

* `video_1.mp4`, `video_2.mp4`, `video_3.mp4` (Videos verticales `1080x1920`).
* `video_1_thumb.jpg`, `video_2_thumb.jpg`, `video_3_thumb.jpg` (Portadas opcionales en `.jpg`, `.png` o `.webp`).
* `manifest.json` (Archivo de texto con los datos de publicación):

```json
{
  "date": "2026-12-11",
  "videos": [
    {
      "filename": "video_1.mp4",
      "thumbnailFilename": "video_1_thumb.jpg",
      "title": "Título interno del video 1",
      "description": "Texto que aparecerá en la descripción de TikTok",
      "hashtags": ["#ciencia", "#curiosidades", "#datos", "#aprendeentiktok", "#viral"],
      "scheduledTime": "14:30"
    }
  ]
}
```

---

## Guía paso a paso: Cómo llevarlo hasta Producción

### Paso 1: Preparar Google Drive (Permisos para el robot)
Para que este código pueda entrar a tu Google Drive sin pedirte permiso cada día, necesita una cuenta de servicio (un "usuario robot" de Google):

1. Entra a [Google Cloud Console](https://console.cloud.google.com/), crea un proyecto y activa la **Google Drive API**.
2. Ve a **IAM y administración > Cuentas de servicio**, crea una nueva cuenta y descarga su archivo de clave en formato **JSON**.
3. Abre ese archivo JSON con el Bloc de notas y guarda dos datos:
   * `client_email` (un correo que termina en `@...iam.gserviceaccount.com`).
   * `private_key` (un texto largo que empieza con `-----BEGIN PRIVATE KEY-----`).
4. En tu Google Drive personal, crea dos carpetas: **`TikTok_Cola`** y **`TikTok_Publicados`**.
5. Haz clic derecho en **ambas carpetas > Compartir**, pega el `client_email` del robot y dale permiso de **Editor**.
6. Abre cada carpeta en tu navegador y copia su **ID** (es únicamente el código alfanumérico que aparece al final de la barra de direcciones, después de `/folders/`).

---

### Paso 2: Obtener tus llaves de Zernio
1. Entra a tu cuenta en [Zernio](https://zernio.com/) con tu cuenta de TikTok ya vinculada.
2. Genera una **API Key** (`ZERNIO_API_KEY`).
3. Obtén el **Account ID** de tu perfil de TikTok (`ZERNIO_TIKTOK_ACCOUNT_ID`).

---

### Paso 3: Configurar variables de entorno
Crea un archivo llamado `.env.local` en la carpeta raíz del proyecto con tus 7 credenciales reales:

```env
# Contraseña inventada por ti para proteger el enlace automático (mínimo 32 caracteres)
CRON_SECRET="escribe_aqui_una_contrasena_larga_y_segura"

# Credenciales de Google Drive
GOOGLE_CLIENT_EMAIL="tu-robot@tu-proyecto.iam.gserviceaccount.com"
GOOGLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nAQUI_VA_TU_CLAVE_PRIVADA\n-----END PRIVATE KEY-----\n"
DRIVE_QUEUE_FOLDER_ID="ID_DE_LA_CARPETA_TIKTOK_COLA"
DRIVE_PUBLISHED_FOLDER_ID="ID_DE_LA_CARPETA_TIKTOK_PUBLICADOS"

# Credenciales de Zernio
ZERNIO_API_KEY="sk_tu_llave_de_zernio"
ZERNIO_TIKTOK_ACCOUNT_ID="id_de_tu_cuenta_de_tiktok"
```

---

### Paso 4: Probar en tu computadora antes de subirlo
1. Abre la terminal en la carpeta del proyecto e instala las dependencias:
   ```bash
   npm install
   ```
2. Enciende el servidor local:
   ```bash
   npm run dev
   ```
3. Sube un video de prueba (`video_1.mp4`), su portada (`video_1_thumb.jpg`) y un `manifest.json` a tu carpeta `TikTok_Cola` en Drive.
4. Abre otra ventana de PowerShell y ejecuta este comando para simular el reloj automático:
   ```powershell
   Invoke-RestMethod -Uri "http://localhost:3000/api/cron/publish-tiktok" `
     -Headers @{ Authorization = "Bearer escribe_aqui_una_contrasena_larga_y_segura" } | ConvertTo-Json -Depth 5
   ```
5. Si todo salió bien, verás `"status": "completed"`, los archivos desaparecerán de `TikTok_Cola` para irse a `TikTok_Publicados` y el video aparecerá agendado en tu panel de Zernio.

---

### Paso 5: Subir a Producción en Vercel Pro
1. Sube tu código a un repositorio de **GitHub** (el archivo `.env.local` se ignora automáticamente por seguridad).
2. Entra a [Vercel](https://vercel.com/) con tu cuenta **Pro**, haz clic en **Add New > Project** e importa tu repositorio de GitHub.
3. Antes de darle a **Deploy**, abre la sección **Environment Variables** en Vercel y agrega las **mismas 7 variables** de tu archivo `.env.local`.
4. Haz clic en **Deploy** y espera a que termine la compilación en verde.
5. Para confirmar que el reloj automático quedó encendido, ve dentro de tu proyecto en Vercel a **Settings > Cron Jobs**: ahí debe aparecer `/api/cron/publish-tiktok` activo con el horario `0 19 * * *` (1:00 PM hora centro de México).

---

## Solución de problemas comunes

* **Error `Unauthorized (401)`:** La contraseña enviada en `Authorization: Bearer ...` no coincide con la variable `CRON_SECRET` configurada en Vercel.
* **Error `File not found` en Google Drive:** Revisa que hayas puesto únicamente el ID de la carpeta (sin `https://drive.google.com/...`) y que ambas carpetas estén compartidas con el correo del robot (`GOOGLE_CLIENT_EMAIL`) como Editor.
* **No pasa nada cuando corre el reloj (`"status": "skipped"`):** Es normal si la carpeta `TikTok_Cola` está vacía o aún no tiene el archivo `manifest.json`. El sistema simplemente espera al día siguiente.