import {
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  type HeadObjectCommandOutput,
} from 'npm:@aws-sdk/client-s3@3.797.0';
import { getSignedUrl } from 'npm:@aws-sdk/s3-request-presigner@3.797.0';

export type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  endpoint: string;
};

export type FileKind = 'cv' | 'verificationDocument' | 'profilePicture' | 'cvEvidence' | 'logbookAttachment' | 'mediaImage';

export type FileRule = {
  maxBytes: number;
  contentTypes: Record<string, string>;
};

export const FILE_RULES: Record<FileKind, FileRule> = {
  cv: {
    maxBytes: 8 * 1024 * 1024,
    contentTypes: {
      '.pdf': 'application/pdf',
      '.doc': 'application/msword',
      '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    },
  },
  cvEvidence: {
    maxBytes: 10 * 1024 * 1024,
    contentTypes: { '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' },
  },
  profilePicture: {
    maxBytes: 8 * 1024 * 1024,
    contentTypes: {
      '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
    },
  },
  verificationDocument: {
    maxBytes: 10 * 1024 * 1024,
    contentTypes: {
      '.pdf': 'application/pdf',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
    },
  },
  logbookAttachment: {
    maxBytes: 8 * 1024 * 1024,
    contentTypes: {
      '.pdf': 'application/pdf',
      '.doc': 'application/msword',
      '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
    },
  },
  mediaImage: {
    maxBytes: 50 * 1024 * 1024, // image baseline: 20 * 1024 * 1024; video ceiling is 50 MB
    contentTypes: {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
      '.avif': 'image/avif',
      '.mp4': 'video/mp4',
      '.webm': 'video/webm',
    },
  },
};

function client(config: R2Config): S3Client {
  return new S3Client({
    region: 'auto',
    endpoint: config.endpoint,
    forcePathStyle: false,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
  });
}

function extension(fileName: string): string {
  const match = /\.[a-z0-9]+$/i.exec(fileName);
  return match ? match[0].toLowerCase() : '';
}

export function validateFileMetadata(kind: FileKind, fileName: unknown, contentType: unknown, size: unknown): { fileName: string; contentType: string; size: number; extension: string } {
  const rule = FILE_RULES[kind];
  if (!rule) throw new Error('Unsupported file kind.');
  if (typeof fileName !== 'string' || fileName.trim().length < 1 || fileName.trim().length > 255) throw new Error('The file name is invalid.');
  const normalizedName = fileName.trim().replaceAll('\\', '/').split('/').pop() ?? '';
  if (!normalizedName || normalizedName === '.' || normalizedName === '..') throw new Error('The file name is invalid.');
  if (typeof contentType !== 'string' || !Object.values(rule.contentTypes).includes(contentType)) throw new Error('This file type is not supported.');
  const ext = extension(normalizedName);
  if (!ext || rule.contentTypes[ext] !== contentType) throw new Error('The file extension does not match its content type.');
  const numericSize = typeof size === 'number' ? size : Number(size);
  if (!Number.isSafeInteger(numericSize) || numericSize < 1 || numericSize > rule.maxBytes) throw new Error(`The file must be between 1 byte and ${Math.floor(rule.maxBytes / (1024 * 1024))} MB.`);
  return { fileName: normalizedName, contentType, size: numericSize, extension: ext };
}

export function objectKey(scope: 'profiles' | 'logbook' | 'media', actorId: string, recordId: string, fileExtension: string): string {
  return `${scope}/${actorId}/${recordId}/${crypto.randomUUID()}${fileExtension}`;
}

export async function signedUploadUrl(config: R2Config, key: string, contentType: string, expiresIn = 300): Promise<string> {
  return getSignedUrl(client(config), new PutObjectCommand({ Bucket: config.bucketName, Key: key, ContentType: contentType }), { expiresIn });
}

export async function readObjectBytes(config: R2Config, key: string, maxBytes: number): Promise<Uint8Array> {
  const result = await client(config).send(new GetObjectCommand({ Bucket: config.bucketName, Key: key }));
  const contentLength = Number(result.ContentLength ?? 0);
  if (!Number.isSafeInteger(contentLength) || contentLength < 1 || contentLength > maxBytes) throw new Error('The stored object exceeds the allowed size.');
  if (!result.Body) throw new Error('The stored object could not be read.');
  const reader = result.Body.transformToWebStream().getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error('The stored object exceeds the allowed size.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (total !== contentLength) throw new Error('The stored object size could not be verified.');
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

export async function signedDownloadUrl(config: R2Config, key: string, contentType?: string, expiresIn = 300): Promise<string> {
  return getSignedUrl(client(config), new GetObjectCommand({ Bucket: config.bucketName, Key: key, ResponseContentType: contentType }), { expiresIn });
}

export async function headObject(config: R2Config, key: string): Promise<Pick<HeadObjectCommandOutput, 'ContentLength' | 'ContentType' | 'LastModified'>> {
  const result = await client(config).send(new HeadObjectCommand({ Bucket: config.bucketName, Key: key }));
  return { ContentLength: result.ContentLength, ContentType: result.ContentType, LastModified: result.LastModified };
}

export async function listMediaR2Objects(
  config: R2Config,
  continuationToken?: string,
  maxKeys = 100,
): Promise<{ objects: { key: string; size: number; lastModified: string | null }[]; nextContinuationToken: string | null }> {
  if (!Number.isInteger(maxKeys) || maxKeys < 1 || maxKeys > 1000) throw new Error('The object listing page size is invalid.');
  const result = await client(config).send(new ListObjectsV2Command({
    Bucket: config.bucketName,
    Prefix: 'media/',
    MaxKeys: maxKeys,
    ...(continuationToken ? { ContinuationToken: continuationToken } : {}),
  }));
  const objects = (result.Contents ?? []).flatMap((item) => item.Key ? [{
    key: item.Key,
    size: Number(item.Size ?? 0),
    lastModified: item.LastModified instanceof Date ? item.LastModified.toISOString() : null,
  }] : []);
  return { objects, nextContinuationToken: result.NextContinuationToken ?? null };
}

export async function deleteObject(config: R2Config, key: string): Promise<void> {
  try {
    await client(config).send(new DeleteObjectCommand({ Bucket: config.bucketName, Key: key }));
  } catch (error) {
    if (isMissingR2ObjectError(error)) return;
    throw error;
  }
}

export function isMissingR2ObjectError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const value = error as { name?: unknown; Code?: unknown; code?: unknown; $metadata?: { httpStatusCode?: unknown } };
  const code = String(value.Code ?? value.code ?? value.name ?? '');
  return Number(value.$metadata?.httpStatusCode) === 404 || ['NoSuchKey', 'NotFound', 'NoSuchObject', '404'].includes(code);
}
