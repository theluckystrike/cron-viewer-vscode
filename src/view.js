'use strict';
// View model for Cron & Schedule Viewer: pagination, search/filter, collisions and findings.

class CronViewModel {
  constructor(parsed, name, fileSize) {
    this.parsed = parsed;
    this.name = name;
    this.fileSize = fileSize;
    this.filter = { text: '', status: '' };
    this.filtered = parsed.jobs.slice();
  }

  summary() {
    const s = this.parsed.stats;
    return {
      name: this.name,
      format: this.parsed.format,
      fileSize: this.fileSize,
      jobCount: s.jobCount,
      validCount: s.validCount,
      invalidCount: s.invalidCount,
      burstJobCount: s.burstJobCount,
      collisionCount: s.collisionCount,
      peakConcurrency: s.peakConcurrency,
      totalRuns24h: s.totalRuns24h,
      errorCount: s.errorCount,
      warningCount: s.warningCount,
      envCount: s.envCount,
      collisions: this.parsed.collisions.slice(0, 300),
      findings: this.parsed.findings.slice(0, 400),
    };
  }

  totalCount() {
    return this.parsed.jobs.length;
  }

  count() {
    return this.filtered.length;
  }

  setFilter(f) {
    const text = f && typeof f.text === 'string' ? f.text.trim().toLowerCase() : '';
    const status = f && typeof f.status === 'string' ? f.status.trim() : '';
    this.filter = { text, status };
    this.filtered = this.parsed.jobs.filter((job) => {
      if (status === 'error' && job.status !== 'error') return false;
      if (status === 'warning' && job.status !== 'warning') return false;
      if (status === 'ok' && job.status !== 'ok') return false;
      if (text) {
        const hay = `${job.name} ${job.expression} ${job.description} ${job.command} ${job.sourceType}`.toLowerCase();
        if (!hay.includes(text)) return false;
      }
      return true;
    });
    return this.filtered.length;
  }

  rows(from, limit) {
    const start = Math.max(0, Number(from) || 0);
    const n = Math.max(1, Math.min(500, Number(limit) || 100));
    return this.filtered.slice(start, start + n).map((j) => ({
      index: j.index,
      name: j.name,
      expression: j.expression,
      description: j.description,
      nextRun: j.nextRun,
      runsPerDay: j.runsPerDay,
      errorCount: j.errorCount,
      warningCount: j.warningCount,
      status: j.status,
      line: j.line,
    }));
  }

  detail(index) {
    const j = this.parsed.jobs.find((x) => x.index === index) || this.parsed.jobs[0] || null;
    if (!j) return null;
    return {
      index: j.index,
      name: j.name,
      expression: j.expression,
      normalized: j.normalized,
      description: j.description,
      command: j.command,
      sourceType: j.sourceType,
      line: j.line,
      timeZone: j.timeZone,
      suspend: j.suspend,
      runsPerDay: j.runsPerDay,
      runs24hCount: j.runs24hCount,
      nextRuns: j.nextRuns,
      errorCount: j.errorCount,
      warningCount: j.warningCount,
      status: j.status,
      findings: j.findings,
      rawLine: j.rawLine,
    };
  }
}

module.exports = { CronViewModel };
