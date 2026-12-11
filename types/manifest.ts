export interface VideoItem {
  filename: string;          // Ej: "video_1.mp4"
  title: string;             // Título interno o gancho
  description: string;       // Cuerpo de la descripción
  hashtags: string[];        // Ej: ["#ciencia", "#curiosidades", ...]
  scheduledTime: string;     // Hora local MX en formato "HH:mm" (ej. "13:00", "17:30", "21:00")
}

export interface DailyManifest {
  date: string;              // Ej: "2026-12-11"
  videos: VideoItem[];
}