export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message); this.status = status; this.code = code; this.details = details;
  }
}
export const badRequest = (m = 'Invalid request', details) => new HttpError(400, 'bad_request', m, details);
export const unauthorized = (m = 'Authentication required') => new HttpError(401, 'unauthorized', m);
export const forbidden = (m = 'You do not have permission to do that') => new HttpError(403, 'forbidden', m);
export const notFound = (m = 'Not found') => new HttpError(404, 'not_found', m);
export const conflict = (m = 'Conflict', details) => new HttpError(409, 'conflict', m, details);
