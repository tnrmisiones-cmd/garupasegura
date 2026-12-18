import type {
  BarrioDoc,
  GenderOption,
  GenderRollupDoc,
  LatLngPoint,
  TimeSlot,
} from '../types';

export function approximateCoordinate(lat: number, lng: number, seedStr: string): LatLngPoint {
  // Deterministic ~140m offset so public maps never reveal exact address
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) | 0;
  }
  const angle = ((Math.abs(hash) % 360) * Math.PI) / 180;
  const distDeg = 0.0011 + (Math.abs(hash >> 4) % 5) * 0.00015;
  return {
    lat: Number((lat + Math.sin(angle) * distDeg).toFixed(5)),
    lng: Number((lng + Math.cos(angle) * distDeg).toFixed(5)),
  };
}

export function generateTrackingCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const rand = (len: number) =>
    Array.from({ length: len }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  return `GS-${rand(4)}-${rand(2)}`;
}

export function generateRandomId(prefix = 'id'): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const rand = Array.from({ length: 14 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  return `${prefix}_${rand}`;
}

export function getTimeSlotFromHour(hour: number): TimeSlot {
  if (hour >= 6 && hour < 12) return 'manana';
  if (hour >= 12 && hour < 19) return 'tarde';
  return 'noche';
}

export function haversineMeters(a: LatLngPoint, b: LatLngPoint): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLng / 2);
  const q = s1 * s1 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * s2 * s2;
  return 2 * R * Math.atan2(Math.sqrt(q), Math.sqrt(1 - q));
}

export function pointInPolygon(point: LatLngPoint, polygon: LatLngPoint[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].lat;
    const yi = polygon[i].lng;
    const xj = polygon[j].lat;
    const yj = polygon[j].lng;
    const intersect =
      yi > point.lng !== yj > point.lng &&
      point.lat < ((xj - xi) * (point.lng - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function findBarrioForPoint(point: LatLngPoint, barrios: BarrioDoc[]): BarrioDoc | null {
  for (const b of barrios) {
    if (pointInPolygon(point, b.coordinates)) {
      return b;
    }
  }
  // Fallback to closest centroid if slightly outside drawn polygons
  let best: BarrioDoc | null = null;
  let bestDist = Infinity;
  for (const b of barrios) {
    if (!b.coordinates.length) continue;
    const centroid = b.coordinates.reduce(
      (acc, cur) => ({ lat: acc.lat + cur.lat / b.coordinates.length, lng: acc.lng + cur.lng / b.coordinates.length }),
      { lat: 0, lng: 0 }
    );
    const d = haversineMeters(point, centroid);
    if (d < bestDist && d < 3500) {
      bestDist = d;
      best = b;
    }
  }
  return best;
}

export function stripExifAndCompressImage(file: File | Blob, maxWidth = 960, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const scale = Math.min(1, maxWidth / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error('No se pudo procesar la imagen.'));
          return;
        }
        // Drawing to canvas strips all EXIF/GPS metadata automatically
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        URL.revokeObjectURL(url);
        resolve(dataUrl);
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo cargar la foto.'));
    };
    img.src = url;
  });
}

export function blurPhotoDataUrl(dataUrl: string, blurPx = 12): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('No se pudo difuminar la imagen.'));
        return;
      }
      ctx.filter = `blur(${blurPx}px)`;
      ctx.drawImage(img, 0, 0);
      resolve(canvas.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = () => reject(new Error('Error al leer la imagen.'));
    img.src = dataUrl;
  });
}

export function sanitizePublicSummary(detail: string, categoryLabel: string, barrioName: string): string {
  if (!detail.trim()) {
    return `${categoryLabel} reportado en ${barrioName}.`;
  }
  // Redact obvious phone numbers, emails, DNIs, or plates
  const redacted = detail
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[dato protegido]')
    .replace(/\b\d{7,11}\b/g, '[dato protegido]')
    .replace(/\b[A-Z]{2,3}\s?\d{3}\s?[A-Z]{0,2}\b/g, '[patente oculta]')
    .trim();
  return redacted.slice(0, 220);
}

export interface SafeGenderRow {
  key: GenderOption;
  label: string;
  count: number | null; // null => suppressed (< 5 or complementary suppression)
  suppressed: boolean;
}

/**
 * Enforces strict k-anonymity (k >= 5) with complementary suppression:
 * If any non-zero cell is < 5, suppress it AND suppress the next smallest non-zero cell
 * so a hidden value can never be inferred by subtracting visible cells from the total.
 */
export function computeSafeGenderStats(rollups: GenderRollupDoc[]): {
  total: number;
  rows: SafeGenderRow[];
  hasSufficientData: boolean;
} {
  const totals: Record<GenderOption, number> = {
    mujer: 0,
    hombre: 0,
    no_binario: 0,
    prefiero_no_decir: 0,
  };

  for (const r of rollups) {
    totals.mujer += r.mujer || 0;
    totals.hombre += r.hombre || 0;
    totals.no_binario += r.no_binario || 0;
    totals.prefiero_no_decir += r.prefiero_no_decir || 0;
  }

  const grandTotal =
    totals.mujer + totals.hombre + totals.no_binario + totals.prefiero_no_decir;

  const entries: Array<{ key: GenderOption; label: string; raw: number }> = [
    { key: 'mujer', label: 'Mujer', raw: totals.mujer },
    { key: 'hombre', label: 'Hombre', raw: totals.hombre },
    { key: 'no_binario', label: 'No binario', raw: totals.no_binario },
    { key: 'prefiero_no_decir', label: 'Prefiero no decir', raw: totals.prefiero_no_decir },
  ];

  const suppressedKeys = new Set<GenderOption>();
  if (grandTotal < 5) {
    entries.forEach((e) => suppressedKeys.add(e.key));
  } else {
    const smallNonZero = entries.filter((e) => e.raw > 0 && e.raw < 5);
    const zeroEntries = entries.filter((e) => e.raw === 0);
    smallNonZero.forEach((e) => suppressedKeys.add(e.key));
    zeroEntries.forEach((e) => suppressedKeys.add(e.key));

    // Complementary suppression: if exactly 1 non-zero cell is suppressed, suppress the next smallest >=5 cell
    if (smallNonZero.length === 1) {
      const remaining = entries
        .filter((e) => !suppressedKeys.has(e.key))
        .sort((a, b) => a.raw - b.raw);
      if (remaining.length > 0) {
        suppressedKeys.add(remaining[0].key);
      }
    }
  }

  const rows: SafeGenderRow[] = entries.map((e) => {
    const suppressed = suppressedKeys.has(e.key) || e.raw < 5;
    return {
      key: e.key,
      label: e.label,
      count: suppressed ? null : e.raw,
      suppressed,
    };
  });

  return {
    total: grandTotal,
    rows,
    hasSufficientData: grandTotal >= 5 && rows.some((r) => !r.suppressed),
  };
}
