'use strict';
module.exports = {
  prefix: 'zovoCron',
  triesKey: 'zovoCron.proTrial',
  slot: '#protools',
  tools: [
    { id: 'auditSchedules', title: 'Audit cron collisions and burst load', command: 'zovoCron.auditSchedules' },
    { id: 'diffCrontabs', title: 'Compare two crontab or schedule files', command: 'zovoCron.diffCrontabs' },
    { id: 'exportCalendar', title: 'Export run schedule to CSV, iCal and Markdown', command: 'zovoCron.exportCalendar' },
  ],
};
