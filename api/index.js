import express from 'express';
import cors from 'cors';
import routes from '../server/routes.js';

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

const app = express();
app.use(cors(corsOptions));
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

app.use('/api', routes);

export default app;
