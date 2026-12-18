// Upload se pehle file check — backend signature ke `rules` jaisa (listing / RTO: 5 MB, formats neeche).
// Cloudinary signature sirf folder + timestamp sign karta hai, is liye size/format ki rok yahin honi chahiye.

export const DEFAULT_UPLOAD_RULES = {
  images: { maxSizeBytes: 5 * 1024 * 1024, allowedFormats: ['jpg', 'jpeg', 'png', 'webp'] },
  documents: { maxSizeBytes: 5 * 1024 * 1024, allowedFormats: ['pdf', 'jpg', 'jpeg', 'png'] }
};

// Backend ki listing / RTO Joi: propertyImages max 25
export const MAX_LISTING_PHOTOS = 25;

const MIME_EXT = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf'
};

const extOf = (file) => {
  const fromName = String(file?.name || '').split('.').pop().toLowerCase();
  if (fromName && fromName !== String(file?.name || '').toLowerCase()) return fromName === 'jpeg' ? 'jpg' : fromName;
  return MIME_EXT[file?.type] || '';
};

const mb = (bytes) => `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;

/**
 * files: File[] | FileList
 * opts: { maxBytes, formats: ['jpg','png',…], maxCount, current = 0, noun = 'photo' }
 * → { ok: true } | { ok: false, error }
 */
export function validateUploadFiles(files, { maxBytes, formats, maxCount, current = 0, noun = 'file' } = {}) {
  const list = Array.from(files || []);
  if (!list.length) return { ok: false, error: '' };

  if (maxCount != null && current + list.length > maxCount) {
    const left = Math.max(0, maxCount - current);
    return {
      ok: false,
      error: left === 0
        ? `You already have the maximum of ${maxCount} ${noun}s. Remove one to add another.`
        : `You can add ${left} more ${noun}${left === 1 ? '' : 's'} (maximum ${maxCount}).`
    };
  }

  const allowed = (formats || []).map((f) => (f === 'jpeg' ? 'jpg' : String(f).toLowerCase()));
  if (allowed.length) {
    const bad = list.filter((f) => !allowed.includes(extOf(f)));
    if (bad.length) {
      const pretty = [...new Set(allowed)].map((f) => f.toUpperCase()).join(', ');
      return { ok: false, error: `${bad.map((f) => f.name).slice(0, 3).join(', ')}: only ${pretty} files can be uploaded.` };
    }
  }

  if (maxBytes) {
    const big = list.filter((f) => f.size > maxBytes);
    if (big.length) {
      return { ok: false, error: `${big.map((f) => f.name).slice(0, 3).join(', ')} ${big.length === 1 ? 'is' : 'are'} larger than ${mb(maxBytes)}.` };
    }
  }

  return { ok: true };
}

// Signature ke jawab se rules (na hon to default)
export function rulesFrom(sigData, kind) {
  const r = sigData?.rules?.[kind] || DEFAULT_UPLOAD_RULES[kind];
  return { maxBytes: r.maxSizeBytes, formats: r.allowedFormats };
}

// Promise.allSettled ke nateeje → { ok: [...values], failed: n, reason }
export function settledSummary(results) {
  const ok = [];
  const errs = [];
  results.forEach((r) => (r.status === 'fulfilled' ? ok.push(r.value) : errs.push(r.reason)));
  const reason = errs.map((e) => e?.message).filter(Boolean)[0] || '';
  return { ok, failed: errs.length, reason };
}
