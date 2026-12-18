import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type FirebaseAppletConfig = {
  projectId: string;
};

let firebaseProjectId = '';
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as FirebaseAppletConfig;
    if (raw.projectId && raw.projectId !== 'remixed-project-id') {
      firebaseProjectId = raw.projectId;
    }
  }
} catch (err) {
  console.error('Error leyendo firebase-applet-config.json:', err);
}

const adminApp = firebaseProjectId
  ? (getApps().length ? getApp() : initializeApp({ projectId: firebaseProjectId }))
  : null;
const adminAuth = adminApp ? getAuth(adminApp) : null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY no configurada en el servidor.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function verifyBearerToken(req: express.Request): Promise<{ uid: string; email?: string; email_verified?: boolean } | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || !adminAuth) return null;
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    return {
      uid: decoded.uid,
      email: decoded.email,
      email_verified: decoded.email_verified,
    };
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'garupa-segura' });
  });

  app.post('/api/ai/analyze-report', async (req, res) => {
    const caller = await verifyBearerToken(req);
    if (!caller) {
      res.status(401).json({ error: 'Se requiere sesión de Firebase válida.' });
      return;
    }

    const body = req.body as {
      category?: string;
      detail?: string;
      photoBase64?: string;
      dateStr?: string;
      timeSlot?: string;
      barrioName?: string;
      recentSummaries?: Array<{ id: string; category: string; dateStr: string; timeSlot: string; summary: string }>;
    };

    const detail = typeof body.detail === 'string' ? body.detail.slice(0, 600) : '';
    const category = typeof body.category === 'string' ? body.category.slice(0, 40) : 'otro';
    const dateStr = typeof body.dateStr === 'string' ? body.dateStr.slice(0, 12) : '';
    const timeSlot = typeof body.timeSlot === 'string' ? body.timeSlot.slice(0, 20) : '';
    const barrioName = typeof body.barrioName === 'string' ? body.barrioName.slice(0, 100) : '';
    const recentList = Array.isArray(body.recentSummaries) ? body.recentSummaries.slice(0, 12) : [];

    let imageDataUrl = '';
    if (typeof body.photoBase64 === 'string' && body.photoBase64.startsWith('data:image/jpeg;base64,')) {
      imageDataUrl = body.photoBase64.slice('data:image/jpeg;base64,'.length);
    } else if (typeof body.photoBase64 === 'string' && body.photoBase64.startsWith('data:image/png;base64,')) {
      imageDataUrl = body.photoBase64.slice('data:image/png;base64,'.length);
    }

    if (imageDataUrl.length > 480000) {
      res.status(400).json({ error: 'La imagen supera el tamaño permitido.' });
      return;
    }

    try {
      const ai = getGeminiClient();

      const promptText = [
        `Analizá este reporte ciudadano comunitario de Garupá, Misiones (Argentina).`,
        `Categoría elegida por quien reporta: ${category}`,
        `Barrio aproximado: ${barrioName}`,
        `Fecha: ${dateStr} | Franja: ${timeSlot}`,
        `Detalle ingresado: ${detail || '(sin texto adicional)'}`,
        `Reportes recientes cercanos para chequear duplicados: ${JSON.stringify(recentList)}`,
        ``,
        `Reglas estrictas:`,
        `1. Sugerí categoría ("robo", "acoso", "alumbrado", "zona_insegura", "otro") y prioridad ("baja", "media", "alta") como ayuda para un moderador humano.`,
        `2. Detectá si el texto contiene datos personales o acusaciones nominales (nombres propios, DNI, teléfonos, correos, patentes de vehículos).`,
        `3. Si hay imagen, detectá si se ven personas, rostros o patentes de vehículos que requieran rechazo o difuminado antes de publicar.`,
        `4. Indicá si parece duplicado de alguno de los reportes recientes.`,
        `5. PROHIBIDO predecir delitos futuros, inferir género de quien reporta o perfilar personas o barrios.`
      ].join('\n');

      const inputContent: Array<{ type: 'image'; mime_type: string; data: string } | { type: 'text'; text: string }> = [];
      if (imageDataUrl) {
        inputContent.push({
          type: 'image',
          mime_type: 'image/jpeg',
          data: imageDataUrl,
        });
      }
      inputContent.push({
        type: 'text',
        text: promptText,
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: inputContent,
        system_instruction:
          'Sos un asistente de moderación cívica para Garupá Segura. Respondés únicamente en JSON válido según el esquema. Nunca predecís delitos ni perfilás personas o barrios.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              suggestedCategory: {
                type: 'string',
                enum: ['robo', 'acoso', 'alumbrado', 'zona_insegura', 'otro'],
              },
              priority: {
                type: 'string',
                enum: ['baja', 'media', 'alta'],
              },
              piiDetected: { type: 'boolean' },
              piiWarning: { type: 'string' },
              photoHasFacesOrPlates: { type: 'boolean' },
              photoWarning: { type: 'string' },
              duplicateCandidateId: { type: 'string' },
              duplicateReason: { type: 'string' },
              humanReviewNote: { type: 'string' },
            },
            required: [
              'suggestedCategory',
              'priority',
              'piiDetected',
              'piiWarning',
              'photoHasFacesOrPlates',
              'photoWarning',
              'duplicateCandidateId',
              'duplicateReason',
              'humanReviewNote',
            ],
          },
        },
      });

      const rawText = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(rawText);
      res.json({ ok: true, analysis: parsed });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error al consultar el servicio de IA.';
      console.error('Error en /api/ai/analyze-report:', message);
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/ai/weekly-summary', async (req, res) => {
    const caller = await verifyBearerToken(req);
    if (!caller || !caller.email_verified) {
      res.status(403).json({ error: 'Solo usuarios autorizados con Google verificado pueden generar resúmenes.' });
      return;
    }

    const body = req.body as {
      periodLabel?: string;
      totalReports?: number;
      topBarrios?: Array<{ name: string; count: number; topCategory: string }>;
      byCategory?: Array<{ category: string; count: number }>;
      byTimeSlot?: Array<{ slot: string; count: number }>;
    };

    try {
      const ai = getGeminiClient();
      const prompt = [
        `Generá un resumen ejecutivo breve en español de Argentina (máximo 180 palabras) sobre las tendencias agregadas de reportes comunitarios en Garupá, Misiones.`,
        `Período: ${body.periodLabel ?? 'Últimos 30 días'}`,
        `Total de reportes: ${body.totalReports ?? 0}`,
        `Por barrio: ${JSON.stringify(body.topBarrios ?? [])}`,
        `Por tipo: ${JSON.stringify(body.byCategory ?? [])}`,
        `Por franja horaria: ${JSON.stringify(body.byTimeSlot ?? [])}`,
        `Reglas: resumí patrones observables (ej. problemas de alumbrado nocturno o concentración en ciertas franjas) para apoyar mesas de trabajo y foros vecinales. NO predigas delitos futuros, NO menciones género si no se incluye, NO estigmatices ni perfiles barrios o personas. Aclará que el borrador requiere revisión humana.`,
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: prompt,
        system_instruction:
          'Sos redactor técnico municipal de Garupá Segura. Redactás resúmenes claros, objetivos y respetuosos en español rioplatense sin predicciones policiales ni estigmatización.',
        store: false,
      });

      res.json({
        ok: true,
        summary: interaction.output_text?.trim() ?? '',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error generando resumen semanal.';
      console.error('Error en /api/ai/weekly-summary:', message);
      res.status(502).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Garupá Segura escuchando en http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Error iniciando el servidor:', err);
  process.exit(1);
});
