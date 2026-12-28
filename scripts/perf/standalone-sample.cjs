// Loaded only by standalone-measure. Counters are cumulative in this one
// process. The parent also measures the full IPC round trip for each sample.
process.on('message', (message) => {
  if (message !== 'standalone-sample') return;
  const started = performance.now();
  const { userCPUTime, systemCPUTime, maxRSS } = process.resourceUsage();
  const { rss, heapUsed } = process.memoryUsage();
  const { utilization } = performance.eventLoopUtilization();
  process.send({
    cpuUserUs: userCPUTime,
    cpuSystemUs: systemCPUTime,
    peakRssBytes: maxRSS * 1024,
    rssBytes: rss,
    heapUsedBytes: heapUsed,
    eventLoopUtilization: utilization,
    sampleMs: performance.now() - started,
  });
});
// Sampling alone must never keep a failed startup alive.
process.channel.unref();
