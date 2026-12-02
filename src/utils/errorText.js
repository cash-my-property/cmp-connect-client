// Server ka error → aam aadmi ki zuban. Backend ke saaf jumle ("Your company is already on Pro.") waise hi rehte hain;
// sirf technical cheezen badalti hain (HTTP 500, Cast to ObjectId, E11000, "field" is required, TypeError…).

const TECHNICAL = /(^HTTP \d+$)|Cast to \w+ failed|E11000|duplicate key|TypeError|ReferenceError|SyntaxError|Unexpected token|ECONN|ETIMEDOUT|ENOTFOUND|MongoServerError|ValidationError:|is not a function|Cannot read propert|undefined|<!DOCTYPE|<html|stack|Internal Server Error|Bad Gateway|Gateway Time-?out|Service Unavailable/i;

const BY_STATUS = {
  400: 'Some details are not right. Check the form and try again.',
  403: 'You do not have access to do this. Ask your account owner if you need it.',
  404: 'We could not find that. It may have been moved or deleted.',
  408: 'This took too long. Please try again.',
  409: 'This clashes with something that already exists. Refresh the page and try again.',
  413: 'That file is too large. Try a smaller one.',
  415: 'That file type is not supported.',
  422: 'Some details are not right. Check the form and try again.',
  429: 'Too many attempts in a short time. Please wait a minute and try again.',
  500: 'Something went wrong on our side. Please try again in a minute.',
  502: 'CMP Connect is busy right now. Please try again shortly.',
  503: 'CMP Connect is busy right now. Please try again shortly.',
  504: 'CMP Connect took too long to answer. Please try again shortly.'
};

export const NETWORK_ERROR = 'Could not reach CMP Connect. Check your internet connection and try again.';

// "propertyTitle" → "Property title"
const human = (field) => {
  const last = String(field).split('.').pop().replace(/\[\d+\]/g, '');
  const words = last.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : 'This field';
};

/**
 * friendlyError(status, data) → jumla
 * data = server ka JSON ({ message, error, code }) ya text
 */
export function friendlyError(status, data) {
  const raw = (data && typeof data === 'object' ? (data.message || data.error) : typeof data === 'string' ? data : '') || '';
  const msg = String(raw).trim();

  // Joi: "\"propertyTitle\" is required" / "\"price\" must be a number"
  const joi = msg.match(/^"([^"]+)"\s+(.+)$/);
  if (joi) return `${human(joi[1])} ${joi[2].replace(/\bref:[^\s]+/g, 'the other field')}.`.replace(/\.\.$/, '.');

  if (/E11000|duplicate key/i.test(msg)) return 'That already exists. Use a different value.';
  if (/Cast to ObjectId failed/i.test(msg)) return BY_STATUS[404];

  if (msg && !TECHNICAL.test(msg) && msg.length <= 300) return msg;
  return BY_STATUS[status] || (status >= 500 ? BY_STATUS[500] : 'Something went wrong. Please try again.');
}
