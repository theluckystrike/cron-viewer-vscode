# Cron & Schedule Viewer for VS Code

Open crontab files, Kubernetes CronJob manifests and GitHub Actions workflow schedules in the editor without guessing what a five-field expression means. Production crontabs mix `@hourly` macros, stepped ranges and midnight backup jobs where a typo or an accidental `* * * * *` burst can overload a host. This extension decodes cron expressions locally in plain JavaScript with no cloud calls and no external runtime.

![Cron & Schedule Viewer showing decoded schedules, next 25 UTC run timestamps, 24-hour overlap checks and burst warnings](images/screenshot.png)

## What it opens

- Crontab files (`*.cron`, `*.crontab`, `crontab`) and Kubernetes CronJob files (`*.cronjob.yaml`, `*.cronjob.yml`).
- Any open GitHub Actions workflow YAML or Kubernetes YAML file via the Command Palette or Explorer context menu (Open in Cron & Schedule Viewer).
- Nothing to install, no external binary, nothing uploaded.

## The free part

- Plain-English schedule decoder: translates 5-field Unix cron expressions, 6-field expressions and `@reboot`, `@hourly`, `@daily`, `@weekly`, `@monthly` and `@yearly` macros into readable text.
- Next 25 UTC run timestamps: calculates the next 25 execution times in UTC for every valid job in the file.
- 24-hour overlap and collision table: groups jobs that fire in the same UTC minute over the next 24 hours so midnight and top-of-hour stampedes stand out.
- Syntax and burst-load checks: flags invalid fields, out-of-range numbers, every-minute burst jobs (`* * * * *`), high-frequency schedules and missing time zones on Kubernetes CronJobs.

## The Pro tools, with 1 free try

Pro adds the audit, comparison and export steps: generate a Markdown collision and burst-load audit report across one file or a folder, compare two crontab or schedule files in Markdown with added, removed and frequency-changed jobs, or export upcoming UTC runs to CSV, RFC 5545 iCalendar (`.ics`) and Markdown locally. Your first try of each Pro tool is free. Zovo Pro is USD 19 once, and the team licence is USD 59.

## Why not plain text

Reading `15 2 * * 1-5` or spotting that four jobs all fire at `00:00 UTC` takes mental arithmetic in a raw text editor. A local viewer puts the decoded schedule, next 25 UTC timestamps, overlap table and syntax warnings on one screen.

## More tools by Zovo

See full docs and install options at [vscode.zovo.one/extensions/zovo-cron-viewer/](https://vscode.zovo.one/extensions/zovo-cron-viewer/), browse all Zovo VS Code extensions at [vscode.zovo.one](https://vscode.zovo.one/), or explore [Zovo Pro](https://vscode.zovo.one/pro/).
