import { NextRequest, NextResponse } from "next/server";
import {
  listQueueFiles,
  downloadFileBuffer,
  moveFileToPublished,
} from "@/lib/drive";
import { uploadVideoToZernio, scheduleTikTokPost } from "@/lib/zernio";
import { DailyManifest } from "@/types/manifest";

export const runtime = "nodejs";
export const maxDuration = 300; // Hasta 300s en Vercel Pro
export const dynamic = "force-dynamic";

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

    const results = [];

    // 4. Procesar cada video del manifest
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

      // Descargar MP4
      const videoBuffer = await downloadFileBuffer(videoFile.id);

      // Subir a Zernio
      const zernioMediaUrl = await uploadVideoToZernio(videoBuffer, item.filename);

      // Construir caption (descripción + 5 hashtags)
      const formattedHashtags = item.hashtags
        .map((tag) => (tag.startsWith("#") ? tag : `#${tag}`))
        .join(" ");
      const caption = `${item.description}\n\n${formattedHashtags}`.trim();

      // Construir fecha/hora local MX (YYYY-MM-DDTHH:mm:00)
      const scheduledForISO = `${manifest.date}T${item.scheduledTime}:00`;

      // Programar publicación en Zernio
      const postResponse = await scheduleTikTokPost({
        videoUrl: zernioMediaUrl,
        caption,
        scheduledForISO,
      });

      // Mover MP4 a TikTok_Publicados/
      await moveFileToPublished(videoFile.id);

      results.push({
        filename: item.filename,
        status: "scheduled",
        scheduledFor: scheduledForISO,
        zernioPostId: postResponse?.id || postResponse?._id || null,
      });
    }

    // 5. Archivar manifest.json con timestamp para evitar colisiones de nombre
    await moveFileToPublished(manifestFile.id);

    return NextResponse.json({
      status: "completed",
      date: manifest.date,
      processed: results,
    });
  } catch (error: unknown) {
    console.error("Error en cron publish-tiktok:", error);
    const message = error instanceof Error ? error.message : "Error desconocido";
    return NextResponse.json({ status: "error", message }, { status: 500 });
  }
}