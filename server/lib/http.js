export const ok = (res, data, status = 200) => res.status(status).json({ data });
export const page = (res, rows, total, p, pageSize) =>
  res.json({ data: rows, meta: { page: p, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) } });
