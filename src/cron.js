'use strict';
// Offline crontab, K8s CronJob and GitHub Actions schedule parser, decoder, next-25 UTC calculator,
// 24-hour overlap/collision detector, and Markdown/CSV/iCal exporters. Pure JS, zero dependencies.

const MACROS = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
};

const MONTH_NAMES = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
  JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
};

const DOW_NAMES = {
  SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6,
};

const DOW_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_LABELS = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function replaceNames(str, map) {
  return str.replace(/[A-Za-z]{3}/g, (m) => {
    const up = m.toUpperCase();
    return Object.prototype.hasOwnProperty.call(map, up) ? String(map[up]) : m;
  });
}

function parseField(raw, min, max, nameMap, isDow) {
  const token = String(raw || '').trim();
  if (!token) return { error: 'empty field' };
  const normalized = nameMap ? replaceNames(token, nameMap) : token;
  const set = new Set();
  const parts = normalized.split(',');
  for (const part of parts) {
    if (!part) return { error: `empty list item in "${token}"` };
    const slashSplit = part.split('/');
    if (slashSplit.length > 2) return { error: `invalid step syntax "${part}"` };
    const rangeStr = slashSplit[0];
    let step = 1;
    if (slashSplit.length === 2) {
      if (!/^\d+$/.test(slashSplit[1])) return { error: `non-numeric step "${slashSplit[1]}"` };
      step = Number(slashSplit[1]);
      if (step <= 0) return { error: `step must be >= 1 in "${part}"` };
    }
    let start = min;
    let end = max;
    if (rangeStr === '*' || rangeStr === '?') {
      start = min;
      end = max;
    } else if (rangeStr.includes('-')) {
      const bounds = rangeStr.split('-');
      if (bounds.length !== 2 || !/^\d+$/.test(bounds[0]) || !/^\d+$/.test(bounds[1])) {
        return { error: `invalid range "${rangeStr}"` };
      }
      start = Number(bounds[0]);
      end = Number(bounds[1]);
      if (isDow && start === 7) start = 0;
      if (isDow && end === 7) end = 7;
      if (start < min || start > (isDow ? 7 : max) || end < min || end > (isDow ? 7 : max)) {
        return { error: `range ${rangeStr} out of bounds (${min}-${max})` };
      }
      if (start > end) return { error: `reversed range "${rangeStr}"` };
    } else {
      if (!/^\d+$/.test(rangeStr)) return { error: `invalid token "${rangeStr}"` };
      start = Number(rangeStr);
      if (isDow && start === 7) start = 0;
      if (start < min || start > (isDow ? 7 : max)) {
        return { error: `value ${start} out of bounds (${min}-${max})` };
      }
      end = slashSplit.length === 2 ? max : start;
    }
    for (let v = start; v <= end; v += step) {
      set.add(isDow && v === 7 ? 0 : v);
    }
  }
  const values = Array.from(set).sort((a, b) => a - b);
  return {
    values,
    set,
    isWildcard: token === '*' || token === '?',
    raw: token,
  };
}

function describeSchedule(expr, parsedFields) {
  const trimmed = String(expr || '').trim();
  const lower = trimmed.toLowerCase();
  if (lower === '@reboot') return 'Once at system startup (@reboot)';
  if (lower === '@yearly' || lower === '@annually') return 'Yearly on Jan 1 at 00:00 UTC';
  if (lower === '@monthly') return 'Monthly on day 1 at 00:00 UTC';
  if (lower === '@weekly') return 'Weekly on Sunday at 00:00 UTC';
  if (lower === '@daily' || lower === '@midnight') return 'Daily at 00:00 UTC';
  if (lower === '@hourly') return 'Hourly at minute 00 UTC';
  if (!parsedFields) return 'Invalid cron expression';

  const { minute, hour, dom, month, dow, second } = parsedFields;
  const parts = [];

  if (second && !second.isWildcard && second.values.length === 1 && second.values[0] === 0) {
    // standard 0 second in 6-field cron
  } else if (second) {
    if (second.raw.startsWith('*/')) parts.push(`Every ${second.raw.slice(2)} seconds`);
    else if (second.isWildcard) parts.push('Every second');
    else parts.push(`At second ${second.values.join(',')}`);
  }

  if (minute.isWildcard && hour.isWildcard) {
    parts.push('Every minute');
  } else if (minute.raw.startsWith('*/') && hour.isWildcard) {
    parts.push(`Every ${minute.raw.slice(2)} minutes`);
  } else if (hour.isWildcard) {
    parts.push(`Hourly at minute ${minute.values.map(pad2).join(', ')}`);
  } else if (hour.raw.startsWith('*/') && minute.values.length === 1) {
    parts.push(`Every ${hour.raw.slice(2)} hours at :${pad2(minute.values[0])} UTC`);
  } else if (minute.values.length === 1 && hour.values.length <= 4) {
    const times = hour.values.map((h) => `${pad2(h)}:${pad2(minute.values[0])}`).join(', ');
    parts.push(`At ${times} UTC`);
  } else {
    parts.push(`At min ${minute.raw}, hour ${hour.raw} UTC`);
  }

  if (!dom.isWildcard) {
    parts.push(`on day ${dom.raw} of month`);
  }
  if (!month.isWildcard) {
    const mText = month.values.length <= 4
      ? month.values.map((m) => MONTH_LABELS[m] || m).join(', ')
      : month.raw;
    parts.push(`in ${mText}`);
  }
  if (!dow.isWildcard) {
    if (dow.values.length === 5 && dow.values.join(',') === '1,2,3,4,5') {
      parts.push('on weekdays (Mon-Fri)');
    } else if (dow.values.length === 2 && dow.values.join(',') === '0,6') {
      parts.push('on weekends (Sat-Sun)');
    } else if (dow.values.length <= 4) {
      parts.push(`on ${dow.values.map((d) => DOW_LABELS[d] || d).join(', ')}`);
    } else {
      parts.push(`on weekday ${dow.raw}`);
    }
  } else if (dom.isWildcard && !hour.isWildcard && !hour.raw.startsWith('*/')) {
    parts.push('daily');
  }

  return parts.join(' ');
}

function decodeCronExpression(expr) {
  const raw = String(expr || '').trim();
  if (!raw) return { valid: false, error: 'Empty cron expression', description: 'Invalid expression' };
  const lower = raw.toLowerCase();
  if (lower === '@reboot') {
    return {
      valid: true,
      isReboot: true,
      fieldCount: 1,
      normalized: '@reboot',
      description: 'Once at system startup (@reboot)',
      fields: null,
      runsPerDay: 0,
    };
  }
  const expanded = MACROS[lower] || raw;
  const tokens = expanded.split(/\s+/);
  if (tokens.length !== 5 && tokens.length !== 6) {
    return {
      valid: false,
      error: `Expected 5 or 6 cron fields, found ${tokens.length}`,
      description: 'Invalid cron expression',
    };
  }
  let secField = null;
  let offset = 0;
  if (tokens.length === 6) {
    secField = parseField(tokens[0], 0, 59, null, false);
    if (secField.error) return { valid: false, error: `Seconds field: ${secField.error}`, description: 'Invalid cron expression' };
    offset = 1;
  }
  const minute = parseField(tokens[offset], 0, 59, null, false);
  if (minute.error) return { valid: false, error: `Minute field: ${minute.error}`, description: 'Invalid cron expression' };
  const hour = parseField(tokens[offset + 1], 0, 23, null, false);
  if (hour.error) return { valid: false, error: `Hour field: ${hour.error}`, description: 'Invalid cron expression' };
  const dom = parseField(tokens[offset + 2], 1, 31, null, false);
  if (dom.error) return { valid: false, error: `Day-of-month field: ${dom.error}`, description: 'Invalid cron expression' };
  const month = parseField(tokens[offset + 3], 1, 12, MONTH_NAMES, false);
  if (month.error) return { valid: false, error: `Month field: ${month.error}`, description: 'Invalid cron expression' };
  const dow = parseField(tokens[offset + 4], 0, 6, DOW_NAMES, true);
  if (dow.error) return { valid: false, error: `Day-of-week field: ${dow.error}`, description: 'Invalid cron expression' };

  const fields = { second: secField, minute, hour, dom, month, dow };
  const secMul = secField ? secField.values.length : 1;
  const dayFactor = (!dom.isWildcard && !dow.isWildcard)
    ? Math.min(1, (dom.values.length / 30) + (dow.values.length / 7))
    : (!dom.isWildcard ? dom.values.length / 30 : (!dow.isWildcard ? dow.values.length / 7 : 1));
  const runsPerDay = Math.round(secMul * minute.values.length * hour.values.length * dayFactor * 10) / 10;

  return {
    valid: true,
    isReboot: false,
    fieldCount: tokens.length,
    normalized: expanded,
    description: describeSchedule(raw, fields),
    fields,
    runsPerDay,
  };
}

function matchesDay(fields, date) {
  const m = date.getUTCMonth() + 1;
  if (!fields.month.set.has(m)) return false;
  const domOk = fields.dom.set.has(date.getUTCDate());
  const dowOk = fields.dow.set.has(date.getUTCDay());
  if (!fields.dom.isWildcard && !fields.dow.isWildcard) {
    return domOk || dowOk;
  }
  return domOk && dowOk;
}

function nextRunsUtc(decoded, count = 25, fromDate = new Date()) {
  if (!decoded || !decoded.valid || decoded.isReboot || !decoded.fields) return [];
  const fields = decoded.fields;
  const results = [];
  const startMs = Math.floor(fromDate.getTime() / 60000) * 60000 + 60000;
  const cur = new Date(startMs);
  const maxYear = cur.getUTCFullYear() + 4;

  let guard = 0;
  while (results.length < count && cur.getUTCFullYear() <= maxYear && guard < 600000) {
    guard += 1;
    const m = cur.getUTCMonth() + 1;
    if (!fields.month.set.has(m)) {
      cur.setUTCMonth(cur.getUTCMonth() + 1, 1);
      cur.setUTCHours(0, 0, 0, 0);
      continue;
    }
    if (!matchesDay(fields, cur)) {
      cur.setUTCDate(cur.getUTCDate() + 1);
      cur.setUTCHours(0, 0, 0, 0);
      continue;
    }
    if (!fields.hour.set.has(cur.getUTCHours())) {
      cur.setUTCHours(cur.getUTCHours() + 1, 0, 0, 0);
      continue;
    }
    if (!fields.minute.set.has(cur.getUTCMinutes())) {
      cur.setUTCMinutes(cur.getUTCMinutes() + 1, 0, 0);
      continue;
    }
    if (fields.second) {
      for (const s of fields.second.values) {
        if (results.length >= count) break;
        const hit = new Date(cur.getTime());
        hit.setUTCSeconds(s, 0);
        results.push(hit.toISOString().replace('.000Z', 'Z'));
      }
    } else {
      results.push(cur.toISOString().replace('.000Z', 'Z'));
    }
    cur.setUTCMinutes(cur.getUTCMinutes() + 1, 0, 0);
  }
  return results;
}

function runsInWindow24h(decoded, fromDate = new Date()) {
  if (!decoded || !decoded.valid || decoded.isReboot || !decoded.fields) return [];
  const fields = decoded.fields;
  const startMs = Math.floor(fromDate.getTime() / 60000) * 60000 + 60000;
  const endMs = startMs + 24 * 60 * 60 * 1000;
  const cur = new Date(startMs);
  const slots = [];
  while (cur.getTime() < endMs) {
    if (matchesDay(fields, cur) && fields.hour.set.has(cur.getUTCHours()) && fields.minute.set.has(cur.getUTCMinutes())) {
      slots.push(cur.toISOString().slice(0, 16) + 'Z');
    }
    cur.setUTCMinutes(cur.getUTCMinutes() + 1, 0, 0);
  }
  return slots;
}

function detectFormat(text, fileName) {
  const lower = String(fileName || '').toLowerCase();
  if (/\.ya?ml$/i.test(lower)) {
    if (/^\s*kind\s*:\s*CronJob\b/m.test(text)) return 'k8s-cronjob';
    if (/^\s*on\s*:/m.test(text) && /\bcron\s*:/m.test(text)) return 'github-actions';
    return 'yaml-schedule';
  }
  if (/^\s*kind\s*:\s*CronJob\b/m.test(text)) return 'k8s-cronjob';
  if (/^\s*on\s*:/m.test(text) && /^\s*-\s*cron\s*:/m.test(text)) return 'github-actions';
  return 'crontab';
}

function parseK8sCronJobs(text) {
  const jobs = [];
  const docs = text.split(/^---\s*$/m);
  let lineOffset = 1;
  for (const docText of docs) {
    const lines = docText.split(/\r?\n/);
    if (/^\s*kind\s*:\s*CronJob\b/m.test(docText)) {
      let name = 'unnamed-cronjob';
      let namespace = 'default';
      let schedule = '';
      let scheduleLine = lineOffset;
      let timeZone = '';
      let suspend = false;
      let image = '';
      for (let i = 0; i < lines.length; i += 1) {
        const l = lines[i];
        const mName = l.match(/^\s{2}name\s*:\s*["']?([^"'\s#]+)["']?/);
        if (mName && name === 'unnamed-cronjob') name = mName[1];
        const mNs = l.match(/^\s{2}namespace\s*:\s*["']?([^"'\s#]+)["']?/);
        if (mNs) namespace = mNs[1];
        const mSched = l.match(/^\s*schedule\s*:\s*["']([^"']+)["']/) || l.match(/^\s*schedule\s*:\s*([^#\r\n]+)/);
        if (mSched) {
          schedule = mSched[1].trim();
          scheduleLine = lineOffset + i;
        }
        const mTz = l.match(/^\s*timeZone\s*:\s*["']?([^"'\s#]+)["']?/);
        if (mTz) timeZone = mTz[1];
        const mSusp = l.match(/^\s*suspend\s*:\s*(true|false)/i);
        if (mSusp) suspend = mSusp[1].toLowerCase() === 'true';
        const mImg = l.match(/^\s*image\s*:\s*["']?([^"'\s#]+)["']?/);
        if (mImg && !image) image = mImg[1];
      }
      if (schedule) {
        jobs.push({
          name: `${namespace}/${name}`,
          expression: schedule,
          command: image ? `container: ${image}` : `CronJob ${namespace}/${name}`,
          sourceType: 'K8s CronJob',
          line: scheduleLine,
          timeZone,
          suspend,
          rawLine: `schedule: "${schedule}"`,
        });
      }
    }
    lineOffset += lines.length;
  }
  return jobs;
}

function parseGithubActionsCron(text, fileName) {
  const jobs = [];
  const lines = text.split(/\r?\n/);
  let workflowName = fileName || 'workflow';
  const mWf = text.match(/^\s*name\s*:\s*["']?([^"'\r\n#]+)["']?/m);
  if (mWf) workflowName = mWf[1].trim();
  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i];
    const m = l.match(/^\s*-\s*cron\s*:\s*["']([^"']+)["']/) || l.match(/^\s*cron\s*:\s*["']([^"']+)["']/);
    if (m) {
      const comment = l.includes('#') ? l.slice(l.indexOf('#') + 1).trim() : '';
      jobs.push({
        name: comment || `${workflowName} (L${i + 1})`,
        expression: m[1].trim(),
        command: `workflow: ${workflowName}`,
        sourceType: 'GitHub Actions',
        line: i + 1,
        timeZone: 'UTC',
        suspend: false,
        rawLine: l.trim(),
      });
    }
  }
  return jobs;
}

function parseCrontabText(text) {
  const jobs = [];
  const envVars = [];
  const lines = text.split(/\r?\n/);
  let lastComment = '';

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed) {
      lastComment = '';
      continue;
    }
    if (trimmed.startsWith('#')) {
      const c = trimmed.replace(/^#+\s*/, '').trim();
      if (c) lastComment = c;
      continue;
    }
    const envMatch = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (envMatch && !trimmed.startsWith('@')) {
      envVars.push({ key: envMatch[1], value: envMatch[2].trim(), line: i + 1 });
      lastComment = '';
      continue;
    }

    let expression = '';
    let command = '';
    if (trimmed.startsWith('@')) {
      const m = trimmed.match(/^(@\S+)\s+(.+)$/);
      if (m) {
        expression = m[1];
        command = m[2].trim();
      } else {
        expression = trimmed;
        command = '';
      }
    } else {
      const tokens = trimmed.split(/\s+/);
      if (tokens.length >= 6) {
        expression = tokens.slice(0, 5).join(' ');
        command = tokens.slice(5).join(' ');
      } else {
        expression = trimmed;
        command = '';
      }
    }

    const label = lastComment || (command ? command.split(/\s+/)[0].replace(/^.*\//, '') : `line-${i + 1}`);
    jobs.push({
      name: label,
      expression,
      command: command || '(no command)',
      sourceType: 'Crontab',
      line: i + 1,
      timeZone: '',
      suspend: false,
      rawLine: trimmed,
    });
    lastComment = '';
  }
  return { jobs, envVars };
}

function parseScheduleFile(bufOrText, fileName = 'crontab', now = new Date()) {
  const text = Buffer.isBuffer(bufOrText) ? bufOrText.toString('utf8') : String(bufOrText || '');
  const format = detectFormat(text, fileName);
  let rawJobs = [];
  let envVars = [];

  if (format === 'k8s-cronjob') {
    rawJobs = parseK8sCronJobs(text);
  } else if (format === 'github-actions') {
    rawJobs = parseGithubActionsCron(text, fileName);
  } else if (format === 'yaml-schedule') {
    rawJobs = parseK8sCronJobs(text).concat(parseGithubActionsCron(text, fileName));
  } else {
    const res = parseCrontabText(text);
    rawJobs = res.jobs;
    envVars = res.envVars;
  }

  const findings = [];
  const slotMap = new Map();
  const jobs = rawJobs.map((j, idx) => {
    const index = idx + 1;
    const decoded = decodeCronExpression(j.expression);
    const nextRuns = decoded.valid ? nextRunsUtc(decoded, 25, now) : [];
    const window24h = decoded.valid ? runsInWindow24h(decoded, now) : [];
    const jobFindings = [];

    if (!decoded.valid) {
      jobFindings.push({
        severity: 'error',
        category: 'Syntax',
        job: j.name,
        line: j.line,
        finding: `Invalid cron expression "${j.expression}": ${decoded.error}`,
      });
    } else {
      if (decoded.runsPerDay >= 1440) {
        jobFindings.push({
          severity: 'warning',
          category: 'Burst Load',
          job: j.name,
          line: j.line,
          finding: `Runs every minute (${decoded.runsPerDay} runs/day). Verify idempotency and locking to avoid overlapping processes.`,
        });
      } else if (decoded.runsPerDay >= 288) {
        jobFindings.push({
          severity: 'warning',
          category: 'High Frequency',
          job: j.name,
          line: j.line,
          finding: `High-frequency schedule (${decoded.runsPerDay} runs/day, every 5 minutes or faster).`,
        });
      }
      if (j.sourceType === 'K8s CronJob' && !j.timeZone) {
        jobFindings.push({
          severity: 'warning',
          category: 'TimeZone',
          job: j.name,
          line: j.line,
          finding: 'Kubernetes CronJob does not set spec.timeZone (defaults to kube-controller-manager local time).',
        });
      }
      if (j.suspend) {
        jobFindings.push({
          severity: 'warning',
          category: 'Suspended',
          job: j.name,
          line: j.line,
          finding: 'CronJob is marked suspend: true and will not execute.',
        });
      }
      for (const slot of window24h) {
        if (!slotMap.has(slot)) slotMap.set(slot, []);
        slotMap.get(slot).push({ index, name: j.name, expression: j.expression });
      }
    }

    for (const f of jobFindings) findings.push(f);
    const errorCount = jobFindings.filter((f) => f.severity === 'error').length;
    const warningCount = jobFindings.filter((f) => f.severity === 'warning').length;
    const status = errorCount > 0 ? 'error' : (warningCount > 0 ? 'warning' : 'ok');

    return {
      index,
      name: j.name,
      expression: j.expression,
      normalized: decoded.normalized || '',
      description: decoded.description,
      command: j.command,
      sourceType: j.sourceType,
      line: j.line,
      timeZone: j.timeZone || 'UTC',
      suspend: !!j.suspend,
      valid: !!decoded.valid,
      error: decoded.error || '',
      runsPerDay: decoded.runsPerDay || 0,
      nextRun: nextRuns[0] || (decoded.isReboot ? '@reboot' : '-'),
      nextRuns,
      runs24hCount: window24h.length,
      errorCount,
      warningCount,
      status,
      findings: jobFindings,
      rawLine: j.rawLine,
    };
  });

  const collisions = [];
  for (const [slot, items] of slotMap.entries()) {
    if (items.length >= 2) {
      collisions.push({
        timeUtc: slot,
        count: items.length,
        jobs: items.map((x) => x.name),
        expressions: items.map((x) => x.expression),
      });
    }
  }
  collisions.sort((a, b) => b.count - a.count || a.timeUtc.localeCompare(b.timeUtc));

  if (collisions.length > 0) {
    const peak = collisions[0];
    findings.push({
      severity: 'warning',
      category: 'Collision',
      job: peak.jobs.join(', '),
      line: 1,
      finding: `${collisions.length} overlapping UTC minute slot(s) in the next 24h; peak of ${peak.count} concurrent jobs at ${peak.timeUtc}.`,
    });
  }

  const errorCount = findings.filter((f) => f.severity === 'error').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const burstJobCount = jobs.filter((j) => j.runsPerDay >= 288).length;
  const totalRuns24h = jobs.reduce((acc, j) => acc + j.runs24hCount, 0);

  return {
    fileName,
    format,
    envVars,
    jobs,
    collisions,
    findings,
    stats: {
      jobCount: jobs.length,
      validCount: jobs.filter((j) => j.valid).length,
      invalidCount: jobs.filter((j) => !j.valid).length,
      burstJobCount,
      collisionCount: collisions.length,
      peakConcurrency: collisions.length ? collisions[0].count : (jobs.some((j) => j.runs24hCount > 0) ? 1 : 0),
      totalRuns24h,
      errorCount,
      warningCount,
      envCount: envVars.length,
    },
  };
}

function csvEscape(v) {
  const s = String(v == null ? '' : v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildAuditMarkdown(entries) {
  const lines = [
    '# Cron & Schedule Collision and Burst-Load Audit',
    '',
    `Audited **${entries.length}** file(s) offline.`,
    '',
  ];
  let totalJobs = 0;
  let totalErrors = 0;
  let totalWarnings = 0;
  let totalCollisions = 0;

  for (const e of entries) {
    const s = e.parsed.stats;
    totalJobs += s.jobCount;
    totalErrors += s.errorCount;
    totalWarnings += s.warningCount;
    totalCollisions += s.collisionCount;
  }

  lines.push('| Metric | Value |');
  lines.push('| --- | ---: |');
  lines.push(`| Files audited | ${entries.length} |`);
  lines.push(`| Total jobs | ${totalJobs} |`);
  lines.push(`| Syntax errors | ${totalErrors} |`);
  lines.push(`| Warnings (burst / timezone / collision) | ${totalWarnings} |`);
  lines.push(`| 24h collision slots | ${totalCollisions} |`);
  lines.push('');

  for (const e of entries) {
    const p = e.parsed;
    lines.push(`## ${e.fileName} (${p.format})`);
    lines.push('');
    lines.push('| # | Line | Expression | Decoded Schedule | Runs/Day | Status |');
    lines.push('| ---: | ---: | --- | --- | ---: | --- |');
    for (const j of p.jobs) {
      lines.push(`| ${j.index} | L${j.line} | \`${j.expression}\` | ${j.description} | ${j.runsPerDay} | ${j.status.toUpperCase()} |`);
    }
    lines.push('');
    if (p.collisions.length) {
      lines.push('### Top 24h Overlap Slots (UTC)');
      lines.push('');
      lines.push('| Time (UTC) | Concurrent Jobs | Jobs |');
      lines.push('| --- | ---: | --- |');
      for (const c of p.collisions.slice(0, 20)) {
        lines.push(`| ${c.timeUtc} | ${c.count} | ${c.jobs.join(', ')} |`);
      }
      lines.push('');
    }
    if (p.findings.length) {
      lines.push('### Findings');
      lines.push('');
      for (const f of p.findings) {
        lines.push(`- **[${f.severity.toUpperCase()}] ${f.category}** (L${f.line}, ${f.job}): ${f.finding}`);
      }
      lines.push('');
    }
  }
  return lines.join('\n');
}

function buildDiffMarkdown(leftName, leftParsed, rightName, rightParsed) {
  const leftMap = new Map(leftParsed.jobs.map((j) => [j.name, j]));
  const rightMap = new Map(rightParsed.jobs.map((j) => [j.name, j]));
  const allNames = Array.from(new Set([...leftMap.keys(), ...rightMap.keys()])).sort();

  const added = [];
  const removed = [];
  const changed = [];
  const unchanged = [];

  for (const name of allNames) {
    const a = leftMap.get(name);
    const b = rightMap.get(name);
    if (!a && b) added.push(b);
    else if (a && !b) removed.push(a);
    else if (a.expression !== b.expression || a.command !== b.command) changed.push({ left: a, right: b });
    else unchanged.push(a);
  }

  const lines = [
    `# Crontab & Schedule Diff: ${leftName} vs ${rightName}`,
    '',
    '| Metric | Baseline | Comparison | Delta |',
    '| --- | ---: | ---: | ---: |',
    `| Jobs | ${leftParsed.stats.jobCount} | ${rightParsed.stats.jobCount} | ${rightParsed.stats.jobCount - leftParsed.stats.jobCount} |`,
    `| Total runs (24h) | ${leftParsed.stats.totalRuns24h} | ${rightParsed.stats.totalRuns24h} | ${rightParsed.stats.totalRuns24h - leftParsed.stats.totalRuns24h} |`,
    `| 24h Collisions | ${leftParsed.stats.collisionCount} | ${rightParsed.stats.collisionCount} | ${rightParsed.stats.collisionCount - leftParsed.stats.collisionCount} |`,
    `| Syntax Errors | ${leftParsed.stats.errorCount} | ${rightParsed.stats.errorCount} | ${rightParsed.stats.errorCount - leftParsed.stats.errorCount} |`,
    '',
    `Summary: **${added.length}** added, **${removed.length}** removed, **${changed.length}** changed, **${unchanged.length}** unchanged.`,
    '',
  ];

  if (added.length) {
    lines.push('## Added Jobs', '');
    for (const j of added) lines.push(`- **${j.name}**: \`${j.expression}\` (${j.description}, ${j.runsPerDay}/day)`);
    lines.push('');
  }
  if (removed.length) {
    lines.push('## Removed Jobs', '');
    for (const j of removed) lines.push(`- **${j.name}**: \`${j.expression}\` (${j.description}, ${j.runsPerDay}/day)`);
    lines.push('');
  }
  if (changed.length) {
    lines.push('## Changed Jobs', '');
    lines.push('| Job | Before | After | Runs/Day Delta |');
    lines.push('| --- | --- | --- | ---: |');
    for (const c of changed) {
      const delta = Math.round((c.right.runsPerDay - c.left.runsPerDay) * 10) / 10;
      lines.push(`| ${c.left.name} | \`${c.left.expression}\` | \`${c.right.expression}\` | ${delta >= 0 ? '+' : ''}${delta} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

function buildScheduleCsv(parsed) {
  const header = ['index', 'name', 'expression', 'decoded_schedule', 'runs_per_day', 'next_run_utc', 'status', 'command'];
  const rows = [header.join(',')];
  for (const j of parsed.jobs) {
    rows.push([
      j.index,
      csvEscape(j.name),
      csvEscape(j.expression),
      csvEscape(j.description),
      j.runsPerDay,
      csvEscape(j.nextRun),
      j.status,
      csvEscape(j.command),
    ].join(','));
  }
  return rows.join('\n') + '\n';
}

function toIcalStamp(iso) {
  return String(iso).replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

function buildScheduleIcal(parsed, fileName) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Zovo//Cron & Schedule Viewer//EN',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${String(fileName || 'crontab').replace(/[\r\n]/g, '')}`,
  ];
  let uidCounter = 1;
  for (const j of parsed.jobs) {
    for (const run of j.nextRuns.slice(0, 10)) {
      const stamp = toIcalStamp(run);
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:zovo-cron-${uidCounter}@local`);
      lines.push(`DTSTAMP:${stamp}`);
      lines.push(`DTSTART:${stamp}`);
      lines.push(`SUMMARY:${j.name.replace(/[\r\n,;]/g, ' ')}`);
      lines.push(`DESCRIPTION:${(`${j.expression} - ${j.description} (${j.command})`).replace(/[\r\n,;]/g, ' ')}`);
      lines.push('END:VEVENT');
      uidCounter += 1;
    }
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

function buildScheduleMarkdown(parsed, fileName) {
  const lines = [
    `# Run Schedule Export: ${fileName}`,
    '',
    `Format: **${parsed.format}** | Jobs: **${parsed.stats.jobCount}** | 24h Runs: **${parsed.stats.totalRuns24h}** | 24h Collisions: **${parsed.stats.collisionCount}**`,
    '',
    '| # | Job | Expression | Decoded Schedule | Next Run (UTC) | Runs/Day |',
    '| ---: | --- | --- | --- | --- | ---: |',
  ];
  for (const j of parsed.jobs) {
    lines.push(`| ${j.index} | ${j.name} | \`${j.expression}\` | ${j.description} | ${j.nextRun} | ${j.runsPerDay} |`);
  }
  lines.push('');
  return lines.join('\n');
}

module.exports = {
  decodeCronExpression,
  nextRunsUtc,
  parseScheduleFile,
  buildAuditMarkdown,
  buildDiffMarkdown,
  buildScheduleCsv,
  buildScheduleIcal,
  buildScheduleMarkdown,
};
