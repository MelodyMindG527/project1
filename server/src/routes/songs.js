import express from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import { GridFsStorage } from 'multer-gridfs-storage';
import gridfsStream from 'gridfs-stream';
import mime from 'mime-types';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { Song } from '../models/Song.js';

const router = express.Router();

// GridFS setup
let gfs;
mongoose.connection.once('open', () => {
  gfs = gridfsStream(mongoose.connection.db, mongoose.mongo);
  gfs.collection('uploads');
});

const storage = new GridFsStorage({
  url: env.MONGODB_URI,
  file: (req, file) => {
    return {
      filename: `${Date.now()}-${file.originalname}`,
      bucketName: 'uploads',
      metadata: { uploadedBy: req.user?.id },
      contentType: file.mimetype,
    };
  },
});

const upload = multer({ storage });

// Upload a song
router.post('/upload', requireAuth, upload.single('file'), async (req, res, next) => {
  try {
    const { title, artist, album, duration, genres, moodTags } = req.body;
    const fileId = req.file?.id;
    if (!fileId) return res.status(400).json({ success: false, message: 'File required' });
    const song = await Song.create({
      title: title || req.file.originalname,
      artist,
      album,
      duration: duration ? Number(duration) : undefined,
      genres: genres ? [].concat(genres) : [],
      moodTags: moodTags ? [].concat(moodTags) : [],
      fileId,
    });
    res.status(201).json({ success: true, song });
  } catch (e) {
    next(e);
  }
});

// List songs
router.get('/', requireAuth, async (req, res, next) => {
  try {
    const songs = await Song.find({}).sort({ createdAt: -1 }).limit(200);
    res.json({ success: true, items: songs });
  } catch (e) {
    next(e);
  }
});

// Stream song by id
router.get('/stream/:id', requireAuth, async (req, res, next) => {
  try {
    const song = await Song.findById(req.params.id);
    if (!song) return res.status(404).json({ success: false, message: 'Song not found' });
    const file = await mongoose.connection.db
      .collection('uploads.files')
      .findOne({ _id: song.fileId });
    if (!file) return res.status(404).json({ success: false, message: 'File not found' });
    const readstream = gfs.createReadStream({ _id: song.fileId, root: 'uploads' });
    res.set('Content-Type', file.contentType || mime.lookup(song.title) || 'audio/mpeg');
    readstream.on('error', (err) => next(err));
    readstream.pipe(res);
  } catch (e) {
    next(e);
  }
});

export default router;


