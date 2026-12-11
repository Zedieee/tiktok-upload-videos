import { NextRequest, NextResponse } from "next/server";
import {
  listQueueFiles,
  downloadFileBuffer,
  moveFileToPublished,
} from "@/lib/drive";
import {
  uploadMediaToZernio,
  publishTikTokPost,
  SupportedMediaMimeType,
} from "@/lib/zernio";
import { DailyManifest } from "@/types/manifest";

export const maxDuration = 300; // Hasta 300s en Vercel Pro

function getImageMimeType(filename: string): SupportedMediaMimeType {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

function getMexicoCityISOPlusMinutes(minutesToAdd: number): string {
  const targetDate = new Date(Date.now() + minutesToAdd * 60 * 1000);

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(targetDate);

  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? "00";

  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}:${get("second")}`;
}

export async function GET(req: NextRequest) {
  // 1. Verificar CRON_SECRET
  const authHeader = req.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    // 2. Listar archivos en TikTok_Cola/
    const files = await listQueueFiles();
    const manifestFile = files.find((f) => f.name === "manifest.json");

    if (!manifestFile) {
      return NextResponse.json(
        { status: "skipped", message: "No se encontró manifest.json en TikTok_Cola/" },
        { status: 200 }
      );
    }

    // 3. Descargar y parsear manifest.json
    const manifestBuffer = await downloadFileBuffer(manifestFile.id);
    const manifest: DailyManifest = JSON.parse(manifestBuffer.toString("utf-8"));

    if (!manifest.videos || manifest.videos.length === 0) {
      return NextResponse.json(
        { status: "empty", message: "manifest.json no contiene videos" },
        { status: 200 }
      );
    }

    const results: Array<{
      filename: string;
      status: "scheduled" | "error";
      scheduledFor?: string;
      zernioPostId?: string | null;
      hasCover?: boolean;
      reason?: string;
    }> = [];

    // 4. Procesar cada video del manifest con 10 minutos de diferencia entre sí
    for (let i = 0; i < manifest.videos.length; i++) {
      const item = manifest.videos[i];
      const videoFile = files.find((f) => f.name === item.filename);

      if (!videoFile) {
        results.push({
          filename: item.filename,
          status: "error",
          reason: "Archivo MP4 no encontrado en TikTok_Cola/",
        });
        continue;
      }

      try {
        // Descargar y subir video MP4
        const videoBuffer = await downloadFileBuffer(videoFile.id);
        const zernioMediaUrl = await uploadMediaToZernio(
          videoBuffer,
          item.filename,
          "video/mp4"
        );

        // Descargar y subir miniatura (.jpg, .png o .webp) si existe
        let coverUrl: string | undefined;
        let thumbFileId: string | undefined;

        if (item.thumbnailFilename) {
          const thumbFile = files.find((f) => f.name === item.thumbnailFilename);
          if (thumbFile) {
            const thumbBuffer = await downloadFileBuffer(thumbFile.id);
            const mimeType = getImageMimeType(item.thumbnailFilename);
            coverUrl = await uploadMediaToZernio(
              thumbBuffer,
              item.thumbnailFilename,
              mimeType
            );
            thumbFileId = thumbFile.id;
          }
        }

        // Construir caption
        const formattedHashtags = item.hashtags
          .map((tag) => (tag.startsWith("#") ? tag : `#${tag}`))
          .join(" ");
        const caption = `${item.description}\n\n${formattedHashtags}`.trim();

        // Programar con 10 min de separación: +2 min, +12 min, +22 min
        const offsetMinutes = 2 + i * 10;
        const scheduledForISO = getMexicoCityISOPlusMinutes(offsetMinutes);

        // Programar en Zernio con video_cover_image_url
        const postResponse = await publishTikTokPost({
          videoUrl: zernioMediaUrl,
          coverUrl,
          caption,
          scheduledForISO,
        });

        // Mover MP4 y miniatura (si aplica) a TikTok_Publicados/
        await moveFileToPublished(videoFile.id);
        if (thumbFileId) {
          await moveFileToPublished(thumbFileId);
        }

        results.push({
          filename: item.filename,
          status: "scheduled",
          scheduledFor: scheduledForISO,
          zernioPostId: postResponse?.id || postResponse?._id || null,
          hasCover: Boolean(coverUrl),
        });
      } catch (videoErr: unknown) {
        const reason =
          videoErr instanceof Error ? videoErr.message : "Error procesando video";
        console.error(`Error con ${item.filename}:`, reason);
        results.push({
          filename: item.filename,
          status: "error",
          reason,
        });
      }
    }

    // 5. Mover manifest.json SOLO si todos los videos fueron programados con éxito
    const allSucceeded =
      results.length === manifest.videos.length &&
      results.every((r) => r.status === "scheduled");

    if (allSucceeded) {
      await moveFileToPublished(manifestFile.id);
    }

    return NextResponse.json(
      {
        status: allSucceeded ? "completed" : "partial_failure",
        date: manifest.date,
        manifestArchived: allSucceeded,
        processed: results,
      },
      { status: allSucceeded ? 200 : 207 }
    );
  } catch (error: unknown) {
    console.error("Error en cron publish-tiktok:", error);
    const message = error instanceof Error ? error.message : "Error desconocido";
    return NextResponse.json({ status: "error", message }, { status: 500 });
  }
}