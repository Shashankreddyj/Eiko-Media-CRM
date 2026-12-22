const noop = () => {};
export const logger = { info: noop, warn: noop, error: (...a) => console.error(...a), debug: noop, child: () => logger };
