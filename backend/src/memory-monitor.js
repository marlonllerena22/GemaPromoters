// Operational measurements only: no customer data, request bodies or credentials.
export function startMemoryMonitor() {
  const sample = () => {
    const memory = process.memoryUsage();
    const mib = bytes => Math.round(bytes / 1048576 * 10) / 10;
    const limit = typeof process.constrainedMemory === 'function' ? process.constrainedMemory() : 0;
    const measurement = {
      uptime_seconds: Math.round(process.uptime()),
      rss_mib: mib(memory.rss),
      heap_used_mib: mib(memory.heapUsed),
      heap_total_mib: mib(memory.heapTotal),
      external_mib: mib(memory.external),
      array_buffers_mib: mib(memory.arrayBuffers),
      ...(limit > 0 ? { container_limit_mib: mib(limit) } : {})
    };
    const log = limit > 0 && memory.rss > limit * .85 ? console.warn : console.info;
    log('[memory] ' + JSON.stringify(measurement));
  };
  sample();
  const timer = setInterval(sample, 60000);
  timer.unref();
  return () => clearInterval(timer);
}
