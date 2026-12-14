import {
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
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

export type FileKind = 'cv' | 'verificationDocument' | 'logbookAttachment' | 'mediaImage';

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
    maxBytes: 20 * 1024 * 1024,
    contentTypes: {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
      '.avif': 'image/avif',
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

export async function signedUploadUrl(config: R2Config, key: string, contentType: string): Promise<string> {
  return getSignedUrl(client(config), new PutObjectCommand({ Bucket: config.bucketName, Key: key, ContentType: contentType }), { expiresIn: 300 });
}

export async function signedDownloadUrl(config: R2Config, key: string, contentType?: string, expiresIn = 300): Promise<string> {
  return getSignedUrl(client(config), new GetObjectCommand({ Bucket: config.bucketName, Key: key, ResponseContentType: contentType }), { expiresIn });
}

export async function headObject(config: R2Config, key: string): Promise<Pick<HeadObjectCommandOutput, 'ContentLength' | 'ContentType'>> {
  const result = await client(config).send(new HeadObjectCommand({ Bucket: config.bucketName, Key: key }));
  return { ContentLength: result.ContentLength, ContentType: result.ContentType };
}

export async function deleteObject(config: R2Config, key: string): Promise<void> {
  await client(config).send(new DeleteObjectCommand({ Bucket: config.bucketName, Key: key }));
}
