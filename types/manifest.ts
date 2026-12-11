export interface VideoItem {
  filename: string;
  thumbnailFilename?: string; // Opcional: ej. "video_1_thumb.jpg" o ".png"
  title: string;
  description: string;
  hashtags: string[];
  scheduledTime: string; // Formato "HH:mm", ej. "14:00"
}

export interface DailyManifest {
  date: string; // Formato "YYYY-MM-DD", ej. "2026-12-11"
  videos: VideoItem[];
}