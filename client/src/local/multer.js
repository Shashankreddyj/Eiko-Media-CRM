export class MulterError extends Error { constructor(code) { super(code); this.code = code; } }
const multer = (opts = {}) => ({
  single: () => (req, _res, next) => {
    const f = req.file; if (!f) return next();
    if (opts.limits?.fileSize && f.size > opts.limits.fileSize) return next(new MulterError('LIMIT_FILE_SIZE'));
    if (opts.fileFilter) return opts.fileFilter(req, f, (err) => next(err));
    next();
  },
});
multer.memoryStorage = () => ({});
multer.MulterError = MulterError;
export default multer;
