import {
  InsufficientScopeError,
  UnauthorizedWorkspaceError,
} from "./googleSheets";

const objectUrlCache = new Map<string, string>();

export function extractDriveFileId(input: string | undefined | null): string | null {
  const val = (input || "").trim();
  if (!val) return null;
  if (/^[a-zA-Z0-9_-]{20,}$/.test(val)) return val;

  const dMatch = val.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (dMatch) return dMatch[1];

  const idMatch = val.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idMatch) return idMatch[1];

  return null;
}

export async function compressImageFileToBlob(file: File): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("ছবি পড়া সম্ভব হয়নি।"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("বৈধ ছবি নির্বাচন করুন।"));
      img.onload = () => {
        const maxDim = 1800;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (blob) {
              resolve(blob);
            } else {
              resolve(file);
            }
          },
          "image/jpeg",
          0.85
        );
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

export async function uploadGreyPhotoToDrive(
  accessToken: string,
  fileOrDataUrl: File | string,
  label: string
): Promise<string> {
  const blob =
    typeof fileOrDataUrl === "string"
      ? await dataUrlToBlob(fileOrDataUrl)
      : await compressImageFileToBlob(fileOrDataUrl);

  const safeLabel = (label || "grey-program")
    .replace(/[^\w\u0980-\u09FF\- ]+/g, "")
    .trim()
    .slice(0, 40);
  const fileName = `${safeLabel || "grey-program"}-${Date.now()}.jpg`;

  const metadata = {
    name: fileName,
    mimeType: blob.type || "image/jpeg",
  };

  const form = new FormData();
  form.append(
    "metadata",
    new Blob([JSON.stringify(metadata)], { type: "application/json" })
  );
  form.append("file", blob, fileName);

  const res = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: form,
    }
  );

  if (res.status === 401) {
    throw new UnauthorizedWorkspaceError();
  }
  if (res.status === 403) {
    const errText = await res.text().catch(() => "");
    if (
      errText.includes("ACCESS_TOKEN_SCOPE_INSUFFICIENT") ||
      errText.includes("insufficientPermissions")
    ) {
      throw new InsufficientScopeError();
    }
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Google Drive-এ ছবি আপলোড করা যায়নি: ${errText}`);
  }

  const data = (await res.json()) as { id?: string; webViewLink?: string };
  if (!data.id) {
    throw new Error("Google Drive থেকে ছবির আইডি পাওয়া যায়নি।");
  }

  // Cache local preview immediately so clicking right away shows instantaneously
  const localObjUrl = URL.createObjectURL(blob);
  objectUrlCache.set(data.id, localObjUrl);

  return `https://drive.google.com/file/d/${data.id}/view`;
}

export async function resolvePhotoPreviewUrl(
  photoUrl: string,
  accessToken: string | null
): Promise<string> {
  const trimmed = (photoUrl || "").trim();
  if (!trimmed) {
    throw new Error("ছবি পাওয়া যায়নি।");
  }
  if (trimmed.startsWith("data:") || trimmed.startsWith("blob:")) {
    return trimmed;
  }

  const driveId = extractDriveFileId(trimmed);
  if (!driveId) {
    return trimmed;
  }

  const cached = objectUrlCache.get(driveId);
  if (cached) {
    return cached;
  }

  if (!accessToken) {
    throw new UnauthorizedWorkspaceError(
      "ছবি দেখতে অনুগ্রহ করে Google Sheet / Drive সংযুক্ত করুন।"
    );
  }

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveId)}?alt=media`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (res.status === 401) {
    throw new UnauthorizedWorkspaceError();
  }
  if (res.status === 403) {
    const errText = await res.text().catch(() => "");
    if (
      errText.includes("ACCESS_TOKEN_SCOPE_INSUFFICIENT") ||
      errText.includes("insufficientPermissions")
    ) {
      throw new InsufficientScopeError();
    }
  }
  if (!res.ok) {
    throw new Error("Google Drive থেকে ছবি লোড করা যায়নি।");
  }

  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  objectUrlCache.set(driveId, objUrl);
  return objUrl;
}
