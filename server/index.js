import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import routes, { triggerShiftRemindersCycle } from './routes.js';
import { pruneExpiredMoments, pruneExpiredStories } from './teamMoments.js';
import { auditOpenShifts } from './flags.js';
import { uploadsDir } from './db.js';
import { cloudDb } from './supabase.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3001;

const ALLOWED_ORIGINS = new Set([
  'https://absensi-jplc.vercel.app',
  ...(process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean) : [])
]);
const corsOptions = {
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    if (
      ALLOWED_ORIGINS.has(origin) ||
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin) ||
      /^https:\/\/absensi-jplc(-[a-z0-9-]+)?\.vercel\.app$/i.test(origin)
    ) {
      return callback(null, true);
    }
    return callback(new Error('Origin tidak diizinkan oleh kebijakan CORS.'));
  },
  credentials: true
};

// Middlewares
app.use(cors(corsOptions));
// Set JSON limit high enough for client-side compressed base64 images (~100-250KB)
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// Static uploads serving
app.use('/uploads', express.static(uploadsDir));

// API routes
app.use('/api', routes);

// Periodic audit scanner & push reminder scheduler every 10 minutes
setInterval(() => {
  try {
    auditOpenShifts();
  } catch (err) {
    console.error('Audit scanner error:', err);
  }
  triggerShiftRemindersCycle().catch((err) => {
    console.warn('Shift reminders cycle error:', err.message);
  });
  pruneExpiredMoments().catch((err) => {
    console.warn('Moments retention cleanup note:', err.message);
  });
  pruneExpiredStories().catch((err) => {
    console.warn('Stories 24h cleanup note:', err.message);
  });
}, 10 * 60 * 1000);

// Production static file serving for built React PWA
const clientDist = path.join(__dirname, '..', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  // Catch-all route for SPA navigation in Express 5
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api') && !req.path.startsWith('/uploads')) {
      return res.sendFile(path.join(clientDist, 'index.html'));
    }
    next();
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`===============================================`);
  console.log(`JP Check-in Server running on http://localhost:${PORT}`);
  console.log(`API endpoints active at http://localhost:${PORT}/api/`);
  console.log(`===============================================`);

  // Sync staff roster to toilet inspection database in background
  cloudDb.syncStaffToToiletDb().catch((err) => {
    console.warn('Initial toilet staff sync note:', err.message);
  });
});
