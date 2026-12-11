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
      status: "published" | "error";
      zernioPostId?: string | null;
      hasCover?: boolean;
      reason?: string;
    }> = [];

    // 4. Procesar cada video del manifest de forma aislada
    for (const item of manifest.videos) {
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

        // Publicar directamente en Zernio (publishNow: true)
        const postResponse = await publishTikTokPost({
          videoUrl: zernioMediaUrl,
          coverUrl,
          caption,
        });

        // Mover MP4 y miniatura (si aplica) a TikTok_Publicados/
        await moveFileToPublished(videoFile.id);
        if (thumbFileId) {
          await moveFileToPublished(thumbFileId);
        }

        results.push({
          filename: item.filename,
          status: "published",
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

    // 5. Mover manifest.json SOLO si todos los videos fueron publicados con éxito
    const allSucceeded =
      results.length === manifest.videos.length &&
      results.every((r) => r.status === "published");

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