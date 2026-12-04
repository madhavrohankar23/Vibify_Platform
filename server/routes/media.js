import { Router } from 'express';
import multer from 'multer';
import { ObjectId } from 'mongodb';
import { fileTypeFromBuffer } from 'file-type';
import { bucket, storeMedia, canReadFile } from '../services/media.js';
import { fail } from '../middleware/security.js';
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1, fields: 3 } });
export const mediaRouter = Router();
mediaRouter.post('/:bucket', upload.single('file'), async (req, res) => {
  const kind = req.params.bucket;
  if (!['avatars', 'posts', 'stories', 'chat-media', 'voice-notes'].includes(kind)) throw fail(400, 'Invalid media bucket');
  if (!req.file) throw fail(400, 'Select a file');
  const type = await fileTypeFromBuffer(req.file.buffer);
  const accepted = kind === 'voice-notes' ? ['audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/webm', 'video/webm', 'audio/mp4', 'video/mp4'] : ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];
  if (kind === 'stories') accepted.push('video/mp4', 'video/webm');
  if (!type || !accepted.includes(type.mime)) throw fail(400, 'Unsupported file format');
  const url = await storeMedia(req.file.buffer, `${kind}-${Date.now()}.${type.ext}`, { owner: req.user.id, bucket: kind, contentType: type.mime, ...(kind === 'stories' ? { expires_at: new Date(Date.now() + 25 * 3600000) } : {}) });
  res.status(201).json({ data: { path: url, publicUrl: url }, error: null });
});
mediaRouter.get('/:id', async (req, res) => {
  if (!/^[a-f0-9]{24}$/.test(req.params.id)) throw fail(404, 'Media not found');
  const objectId = new ObjectId(req.params.id);
  const file = await bucket().find({ _id: objectId }).next();
  if (!file || !await canReadFile(file, req.user.id)) throw fail(404, 'Media not found');
  res.set({ 'Content-Type': file.metadata?.contentType || 'application/octet-stream', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes' });
  let start = 0, end = file.length - 1;
  if (req.headers.range) {
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (!range || !range[1] && !range[2]) return res.status(416).set('Content-Range', `bytes */${file.length}`).end();
    if (!range[1]) start = Math.max(0, file.length - Number(range[2]));
    else { start = Number(range[1]); if (range[2]) end = Math.min(end, Number(range[2])); }
    if (start > end || start >= file.length) return res.status(416).set('Content-Range', `bytes */${file.length}`).end();
    res.status(206).set('Content-Range', `bytes ${start}-${end}/${file.length}`);
  }
  res.set('Content-Length', String(end - start + 1));
  const stream = bucket().openDownloadStream(objectId, { start, end: end + 1 });
  stream.on('error', () => res.destroy()); res.on('close', () => stream.destroy()); stream.pipe(res);
});
