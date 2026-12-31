import path from 'node:path';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Response } from 'express';
import type { StorageConfig } from './config.js';

/** Sends a finished recording: a short-lived signed link for S3, or the file itself for local storage. */
export async function sendRecording(storage: StorageConfig, fileKey: string, filename: string, res: Response) {
  if (storage.kind === 'local') {
    await new Promise<void>((resolve, reject) =>
      res.download(fileKey, filename, { root: path.resolve(storage.dir) }, (error) => (error ? reject(error) : resolve())),
    );
    return;
  }
  const client = new S3Client({
    region: storage.region, endpoint: storage.endpoint, forcePathStyle: Boolean(storage.endpoint),
    credentials: { accessKeyId: storage.accessKeyId, secretAccessKey: storage.secretAccessKey },
  });
  const command = new GetObjectCommand({
    Bucket: storage.bucket, Key: fileKey, ResponseContentDisposition: `attachment; filename="${filename}"`,
  });
  res.redirect(await getSignedUrl(client, command, { expiresIn: 300 }));
}
