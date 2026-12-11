import { NextRequest, NextResponse } from "next/server";
import {
  listQueueFiles,
  downloadFileBuffer,
  moveFileToPublished,
} from "@/lib/drive";
import { uploadMediaToZernio, scheduleTikTokPost } from "@/lib/zernio";
import { DailyManifest } from "@/types/manifest";

export const maxDuration = 300; // Hasta 300s en Vercel Pro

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

        // Descargar y subir miniatura si existe en manifest y en Drive
        let coverUrl: string | undefined;
        let thumbFileId: string | undefined;

        if (item.thumbnailFilename) {
          const thumbFile = files.find((f) => f.name === item.thumbnailFilename);
          if (thumbFile) {
            const thumbBuffer = await downloadFileBuffer(thumbFile.id);
            const mimeType = item.thumbnailFilename.toLowerCase().endsWith(".png")
              ? "image/png"
              : "image/jpeg";
            coverUrl = await uploadMediaToZernio(
              thumbBuffer,
              item.thumbnailFilename,
              mimeType
            );
            thumbFileId = thumbFile.id;
          }
        }

        // Construir caption y fecha programada
        const formattedHashtags = item.hashtags
          .map((tag) => (tag.startsWith("#") ? tag : `#${tag}`))
          .join(" ");
        const caption = `${item.description}\n\n${formattedHashtags}`.trim();
        const scheduledForISO = `${manifest.date}T${item.scheduledTime}:00`;

        // Programar publicación en Zernio con video_cover_image_url
        const postResponse = await scheduleTikTokPost({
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