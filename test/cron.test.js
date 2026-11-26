'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const {
  decodeCronExpression,
  nextRunsUtc,
  parseScheduleFile,
  buildAuditMarkdown,
  buildDiffMarkdown,
  buildScheduleCsv,
  buildScheduleIcal,
  buildScheduleMarkdown,
} = require('../src/cron');
const { CronViewModel } = require('../src/view');
const { editorHtml, csp } = require('../src/html');

const FIXED_NOW = new Date('2026-11-26T12:00:00Z');

test('decodes standard 5-field expressions and macros', () => {
  const a = decodeCronExpression('*/15 * * * *');
  assert.equal(a.valid, true);
  assert.match(a.description, /Every 15 minutes/);
  assert.equal(a.runsPerDay, 96);

  const b = decodeCronExpression('0 9 * * 1-5');
  assert.equal(b.valid, true);
  assert.match(b.description, /09:00 UTC/);
  assert.match(b.description, /weekdays/i);

  const c = decodeCronExpression('@hourly');
  assert.equal(c.valid, true);
  assert.equal(c.runsPerDay, 24);

  const d = decodeCronExpression('@reboot');
  assert.equal(d.valid, true);
  assert.equal(d.isReboot, true);
  assert.equal(d.runsPerDay, 0);
});

test('rejects invalid cron syntax cleanly', () => {
  assert.equal(decodeCronExpression('65 * * * *').valid, false);
  assert.equal(decodeCronExpression('* * *').valid, false);
  assert.equal(decodeCronExpression('*/0 * * * *').valid, false);
  assert.equal(decodeCronExpression('10-5 * * * *').valid, false);
});

test('computes next 25 UTC timestamps accurately', () => {
  const dec = decodeCronExpression('*/30 * * * *');
  const runs = nextRunsUtc(dec, 25, FIXED_NOW);
  assert.equal(runs.length, 25);
  assert.equal(runs[0], '2026-11-26T12:30:00Z');
  assert.equal(runs[1], '2026-11-26T13:00:00Z');
});

test('parses sample production.crontab with collisions and burst warnings', () => {
  const buf = fs.readFileSync(path.join(__dirname, '..', 'samples', 'production.crontab'));
  const parsed = parseScheduleFile(buf, 'production.crontab', FIXED_NOW);
  assert.equal(parsed.format, 'crontab');
  assert.equal(parsed.stats.jobCount, 8);
  assert.equal(parsed.stats.errorCount, 0);
  assert.ok(parsed.stats.burstJobCount >= 1);
  assert.ok(parsed.stats.collisionCount >= 1);
  assert.ok(parsed.collisions.some((c) => c.timeUtc.endsWith('T00:00Z') && c.count >= 3));
});

test('parses K8s CronJob YAML and GitHub Actions workflow YAML', () => {
  const k8sYaml = [
    'apiVersion: batch/v1',
    'kind: CronJob',
    'metadata:',
    '  name: nightly-etl',
    '  namespace: data',
    'spec:',
    '  schedule: "0 2 * * *"',
    '  jobTemplate:',
    '    spec:',
    '      template:',
    '        spec:',
    '          containers:',
    '            - name: etl',
    '              image: ghcr.io/acme/etl:1.4',
  ].join('\n');
  const k = parseScheduleFile(k8sYaml, 'nightly.cronjob.yaml', FIXED_NOW);
  assert.equal(k.format, 'k8s-cronjob');
  assert.equal(k.stats.jobCount, 1);
  assert.equal(k.jobs[0].name, 'data/nightly-etl');
  assert.equal(k.jobs[0].warningCount, 1); // missing timeZone

  const ghaYaml = [
    'name: Nightly Build',
    'on:',
    '  schedule:',
    '    - cron: "30 4 * * 1-5" # weekday build',
  ].join('\n');
  const g = parseScheduleFile(ghaYaml, 'nightly.yml', FIXED_NOW);
  assert.equal(g.format, 'github-actions');
  assert.equal(g.stats.jobCount, 1);
  assert.equal(g.jobs[0].expression, '30 4 * * 1-5');
});

test('view model filters, paginates and formats exports', () => {
  const buf = fs.readFileSync(path.join(__dirname, '..', 'samples', 'production.crontab'));
  const parsed = parseScheduleFile(buf, 'production.crontab', FIXED_NOW);
  const vm = new CronViewModel(parsed, 'production.crontab', buf.length);
  assert.equal(vm.totalCount(), 8);
  assert.equal(vm.setFilter({ text: 'backup', status: '' }), 1);
  assert.equal(vm.rows(0, 10).length, 1);
  assert.ok(vm.detail(1).nextRuns.length === 25);

  const audit = buildAuditMarkdown([{ fileName: 'production.crontab', parsed }]);
  assert.match(audit, /Cron & Schedule Collision and Burst-Load Audit/);

  const diff = buildDiffMarkdown('a.crontab', parsed, 'b.crontab', parseScheduleFile('0 1 * * * /bin/true\n', 'b.crontab', FIXED_NOW));
  assert.match(diff, /Crontab & Schedule Diff/);

  const csv = buildScheduleCsv(parsed);
  assert.match(csv, /^index,name,expression,/);

  const ics = buildScheduleIcal(parsed, 'production.crontab');
  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.match(ics, /BEGIN:VEVENT/);

  const md = buildScheduleMarkdown(parsed, 'production.crontab');
  assert.match(md, /Run Schedule Export/);
});

test('editorHtml enforces strict CSP without unsafe-inline', () => {
  const html = editorHtml({
    cspSource: 'vscode-webview://test',
    script: 'vscode-webview://test/viewer.js',
    styleUri: 'vscode-webview://test/viewer.css',
    title: 'production.crontab',
    nonce: 'abc123',
    showSupportLinks: true,
  });
  assert.match(html, /Content-Security-Policy/);
  assert.doesNotMatch(csp('vscode-webview://test', 'abc123'), /unsafe-inline|unsafe-eval/);
});
