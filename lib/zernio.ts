const ZERNIO_BASE_URL = "https://zernio.com/api/v1";

interface PresignResponse {
  uploadUrl: string;
  publicUrl: string;
}

export async function uploadMediaToZernio(
  buffer: Buffer,
  filename: string,
  contentType: "video/mp4" | "image/jpeg" | "image/png" = "video/mp4"
): Promise<string> {
  const apiKey = process.env.ZERNIO_API_KEY?.trim();

  if (!apiKey) {
    throw new Error("ZERNIO_API_KEY está vacío o no definido");
  }

  // 1. Solicitar URL firmada (presigned URL)
  const presignRes = await fetch(`${ZERNIO_BASE_URL}/media/presign`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      filename,
      contentType,
    }),
  });

  if (!presignRes.ok) {
    const err = await presignRes.text();
    throw new Error(`Error en Zernio /media/presign (${presignRes.status}): ${err}`);
  }

  const { uploadUrl, publicUrl } = (await presignRes.json()) as PresignResponse;

  // 2. Subir el binario directamente a la URL firmada
  const uploadRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Type": contentType,
      "Content-Length": buffer.byteLength.toString(),
    },
    body: new Uint8Array(buffer),
  });

  if (!uploadRes.ok) {
    const err = await uploadRes.text();
    throw new Error(`Error subiendo binario a Zernio (${uploadRes.status}): ${err}`);
  }

  return publicUrl;
}

export interface ScheduleTikTokInput {
  videoUrl: string;
  coverUrl?: string;
  caption: string;
  scheduledForISO: string; // Formato "YYYY-MM-DDTHH:mm:ss" en America/Mexico_City
}

export async function scheduleTikTokPost(input: ScheduleTikTokInput) {
  const apiKey = process.env.ZERNIO_API_KEY?.trim();
  const tiktokAccountId = process.env.ZERNIO_TIKTOK_ACCOUNT_ID?.trim();

  if (!apiKey || !tiktokAccountId) {
    throw new Error("Falta ZERNIO_API_KEY o ZERNIO_TIKTOK_ACCOUNT_ID");
  }

  const payload = {
    content: input.caption,
    scheduledFor: input.scheduledForISO,
    timezone: "America/Mexico_City",
    mediaItems: [
      {
        type: "video",
        url: input.videoUrl,
      },
    ],
    platforms: [
      {
        platform: "tiktok",
        accountId: tiktokAccountId,
        tiktokSettings: {
          privacy_level: "PUBLIC_TO_EVERYONE",
          allow_comment: true,
          allow_duet: true,
          allow_stitch: true,
          content_preview_confirmed: true,
          express_consent_given: true,
          ...(input.coverUrl
            ? { video_cover_image_url: input.coverUrl }
            : { video_cover_timestamp_ms: 0 }),
        },
      },
    ],
  };

  const res = await fetch(`${ZERNIO_BASE_URL}/posts`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Error creando post en Zernio (${res.status}): ${err}`);
  }

  return res.json();
}