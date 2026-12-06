const BLOB_ENDPOINT = "https://prm-swr.vercel.app/api/blob";

/** Store a file on Vercel Blob and return its public URL. */
export async function uploadPublicFile(file: File) {
  const { upload } = await import("@vercel/blob/client");
  const onVercel = typeof window !== "undefined" && window.location.hostname.endsWith("vercel.app");
  const blob = await upload(file.name, file, {
    access: "public",
    handleUploadUrl: onVercel ? "/api/blob" : BLOB_ENDPOINT,
  });
  return blob.url;
}
