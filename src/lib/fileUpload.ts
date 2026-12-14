export function putSignedFile(uploadUrl: string, file: File, onProgress?: (percent: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PUT', uploadUrl);
    request.timeout = 120_000;
    request.setRequestHeader('Content-Type', file.type);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress?.(Math.round((event.loaded / event.total) * 100));
    };
    request.onerror = () => reject(new Error('Upload could not reach Cloudflare R2. Check the bucket CORS origin and network, then retry.'));
    request.ontimeout = () => reject(new Error('The upload timed out. Check your connection and retry.'));
    request.onabort = () => reject(new Error('The upload was cancelled.'));
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        onProgress?.(100);
        resolve();
      } else if (request.status === 403) {
        reject(new Error('The temporary upload URL expired or was rejected. Start a new upload.'));
      } else if (request.status === 413) {
        reject(new Error('The image exceeds the storage upload limit.'));
      } else {
        reject(new Error(`Cloudflare R2 rejected the upload (HTTP ${request.status}). Check bucket CORS and retry.`));
      }
    };
    request.send(file);
  });
}
