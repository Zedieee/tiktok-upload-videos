import { google } from "googleapis";

function getDriveClient() {
  const auth = new google.auth.GoogleAuth({
    credentials: {
      client_email: process.env.GOOGLE_CLIENT_EMAIL,
      // Reemplaza saltos de línea escapados de las env vars de Vercel
      private_key: process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, "\n"),
    },
    scopes: ["https://www.googleapis.com/auth/drive"],
  });

  return google.drive({ version: "v3", auth });
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
}

export async function listQueueFiles(): Promise<DriveFile[]> {
  const drive = getDriveClient();
  const folderId = process.env.DRIVE_QUEUE_FOLDER_ID!;

  const res = await drive.files.list({
    q: `'${folderId}' in parents and trashed = false`,
    fields: "files(id, name, mimeType)",
    pageSize: 50,
  });

  return (res.data.files as DriveFile[]) || [];
}

export async function downloadFileBuffer(fileId: string): Promise<Buffer> {
  const drive = getDriveClient();

  const res = await drive.files.get(
    { fileId, alt: "media" },
    { responseType: "arraybuffer" }
  );

  return Buffer.from(res.data as ArrayBuffer);
}

export async function moveFileToPublished(fileId: string): Promise<void> {
  const drive = getDriveClient();
  const queueFolderId = process.env.DRIVE_QUEUE_FOLDER_ID!;
  const publishedFolderId = process.env.DRIVE_PUBLISHED_FOLDER_ID!;

  await drive.files.update({
    fileId,
    addParents: publishedFolderId,
    removeParents: queueFolderId,
    fields: "id, parents",
  });
}