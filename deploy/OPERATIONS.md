# Operating PatchPlanner

Backups, monitoring, logs and opening sign-up. Do the setup in this order, as root
on the server unless a step says otherwise. `specs/018-deployment/quickstart.md`
covers the first installation.

Deploys copy only the binary and the migrations. When a file in `deploy/`
changes, copy it to the server again by hand.

## 1. Backup storage (Cloudflare R2)

1. In the Cloudflare dashboard, create an R2 bucket named `patchplanner-backup`.
   Set its jurisdiction to **European Union**. This cannot be changed later.
2. Create an R2 API token with **Object Read & Write**, limited to that bucket.
   Note the access key, the secret and the account id.
3. Accept Cloudflare's data processing addendum if the account has not already.
4. On your own machine, make two long passwords and save both in your password
   manager. **Without them no backup can ever be read**, and the server must not
   be the only place that has them.
5. On the server, as root, run these steps in one session. Steps c to f depend on
   step b.

   a. Install rclone, which encrypts and uploads the backups, and sqlite3, which
      copies the database and checks the copy. Then look at rclone's version. It
      must be 1.59 or newer, because older versions do not support R2. If it is
      older, install it from [rclone.org/install](https://rclone.org/install/).

      ```bash
      apt install rclone sqlite3
      rclone version
      ```

   b. Make a folder that only root can open, and tell rclone to keep its settings
      there. The `export` lasts until you log out. Run it again only if you type
      `rclone` commands yourself in a new session. The backup and restore scripts
      set the path themselves.

      ```bash
      install -d -m 700 /etc/patchplanner
      export RCLONE_CONFIG=/etc/patchplanner/rclone.conf
      ```

   c. Save the connection to Cloudflare under the name `r2`. Replace `ACCOUNT_ID`,
      `KEY` and `SECRET` with the values from step 2. The `.eu.` in the address is
      required for an EU bucket. `no_check_bucket=true` stops rclone from trying to
      create the bucket, which this token is not allowed to do.

      ```bash
      rclone config create r2 s3 provider=Cloudflare region=auto no_check_bucket=true \
        endpoint=https://ACCOUNT_ID.eu.r2.cloudflarestorage.com \
        access_key_id=KEY secret_access_key=SECRET
      ```

   d. Add a second connection, `patchplanner-backup`, on top of the first. It
      encrypts file names and contents before `r2` uploads them. The scripts use
      this one. Replace `FIRST` and `SECOND` with the two passwords from step 4.
      `--obscure` stores them in the scrambled form rclone expects. That form is
      easy to reverse, so the file must stay private.

      ```bash
      rclone config create patchplanner-backup crypt remote=r2:patchplanner-backup \
        password=FIRST password2=SECOND --obscure
      ```

   e. Let only root read the settings file. It holds the Cloudflare key and both
      passwords.

      ```bash
      chmod 600 /etc/patchplanner/rclone.conf
      ```

   f. Test the connection. An empty bucket prints nothing. An error here means a
      wrong key, account id or bucket name.

      ```bash
      rclone lsf patchplanner-backup:
      ```

   g. Clear this session's command history, because the commands above contain the
      key and the passwords. Clear the terminal window too: rclone prints the
      Cloudflare secret when it saves the connection.

      ```bash
      history -c
      clear
      ```

## 2. Nightly backup

```bash
install -m 755 backup.sh  /usr/local/sbin/patchplanner-backup
install -m 755 restore.sh /usr/local/sbin/patchplanner-restore
install -m 644 patchplanner-backup.service patchplanner-backup.timer /etc/systemd/system/
systemctl daemon-reload
systemctl start patchplanner-backup            # one run now
journalctl -u patchplanner-backup -n 20        # ends with "backed up ..."
systemctl enable --now patchplanner-backup.timer
```

Then remove the old backup from cron (`crontab -l`, for root and for `deploy`) and
delete its folder, `/opt/patchplanner/backups`, once the drill below has passed.

Copies are kept 28 days at Cloudflare and 7 days in `/var/backups/patchplanner`.

## 3. Restore drill

Do this once before sign-up opens, and again after any change to the backup. Do it
**on your own machine**, with the passwords from your password manager, because
that is the case that matters: the server is gone.

1. Install rclone and sqlite3, and create the two remotes as in part 1 with a
   config file of your own. Set `RCLONE_CONFIG` to it.
2. `deploy/restore.sh /tmp/drill.db`. It prints the number of accounts and events.
   Compare them with the Admin page.
3. Start the app on the copy, from the repository root after `make build`:

   ```bash
   cd backend && PATCHPLANNER_DB=/tmp/drill.db PATCHPLANNER_ADDR=127.0.0.1:7399 ./patchplanner
   ```

   In a second terminal, `curl -i http://127.0.0.1:7399/health` must answer 200.
   Stop the app with Ctrl+C.
4. Delete `/tmp/drill.db` and the config file. Both hold other people's data or the
   keys to it.
5. Write a line in the table.

| Date | Backup restored | Accounts / events | Time it took | By |
|---|---|---|---|---|
| 2026-12-22 | patchplanner-2026-12-22T210858Z.db.gz | 2 accounts, 3 events | <1s | Gustav |

### Restoring for real

```bash
patchplanner-restore --list
patchplanner-restore /var/lib/patchplanner/restored.db    # or add a name from the list
systemctl stop patchplanner
cd /var/lib/patchplanner
mkdir before-restore
mv patchplanner.db before-restore/
[ -e patchplanner.db-journal ] && mv patchplanner.db-journal before-restore/
mv restored.db patchplanner.db
chown --reference=before-restore/patchplanner.db patchplanner.db
systemctl start patchplanner && sleep 2 && curl -i http://127.0.0.1:7331/health
```

Move the `-journal` file away together with the old database: SQLite would apply it
to the restored one. Everything since the backup is lost, and accounts deleted
since then are back, so delete those again. Delete `before-restore` when you are
sure.

## 4. Web server logs

```bash
install -m 644 logrotate-nginx /etc/logrotate.d/nginx
logrotate -d /etc/logrotate.d/nginx            # a dry run; must show no error
ls -la /var/log/nginx                          # delete any file older than 14 days
```

The app's own log is in the systemd journal. Keep that within 14 days too: set
both lines in `/etc/systemd/journald.conf`, then
`systemctl restart systemd-journald`. They apply to the whole server's journal.

```
MaxFileSec=1day
MaxRetentionSec=12day
```

The first line is needed because only finished journal files are deleted, and a
file is otherwise written to for a month.

## 5. Grafana Cloud

1. Create a free account and a stack in **EU Sweden**. The region cannot be changed
   later. If a free stack cannot be there, choose another EU region.
2. Sign Grafana's [data processing agreement](https://grafana.com/legal/data-processing-agreement)
   and ask whether it covers a free account.
3. From the stack's details, note the Prometheus and Loki URLs and user ids. Create
   an access policy token with `metrics:write` and `logs:write` only.
4. Turn on the app's metrics: add this to `/etc/patchplanner/patchplanner.env`, then
   `systemctl restart patchplanner`.

   ```
   PATCHPLANNER_METRICS_ADDR=127.0.0.1:9101
   ```
5. Install Alloy from [Grafana's apt repository](https://grafana.com/docs/alloy/latest/set-up/install/linux/), then:

   ```bash
   usermod -aG adm,systemd-journal alloy       # without this it reads no log, and says nothing
   install -m 644 config.alloy /etc/alloy/config.alloy
   install -d -m 755 /var/lib/patchplanner-metrics
   cat >> /etc/default/alloy <<'EOF'
   GRAFANA_METRICS_URL=https://.../api/prom/push
   GRAFANA_METRICS_USER=...
   GRAFANA_LOGS_URL=https://.../loki/api/v1/push
   GRAFANA_LOGS_USER=...
   GRAFANA_TOKEN=...
   EOF
   chmod 600 /etc/default/alloy
   systemctl enable --now alloy && systemctl restart alloy
   ```
6. In Explore, check that `up{job="patchplanner"}` is 1 and that
   `{app="patchplanner"}` shows lines without addresses.
7. **Uptime check:** Testing & synthetics > Synthetics > new HTTP check. Job name
   `patchplanner`, target `https://patchplanner.net/health`, two European
   locations, every 60 seconds. That is about 88,000 of the 100,000 free runs a
   month, so do not add a third location at that frequency.
8. **Discord:** in the channel's settings, create a webhook. In Grafana, add a
   Discord contact point with its URL, press Test, and make it the default
   notification policy's contact point. Treat the URL as a password.
9. **Alert rules:** import `alerts.yml` under Alerting > Alert rules, against the
   stack's Prometheus data source.
10. **See one alert arrive.** `systemctl stop alloy`, wait 12 minutes for *NoData*
    in Discord, then start it again.

## 6. Google sign-in in Production

In the [Google Cloud console](https://console.cloud.google.com/auth/overview), under
Google Auth Platform:

1. **Branding:** app name PatchPlanner, support email, home page
   `https://patchplanner.net`, privacy policy `https://patchplanner.net/privacy`,
   terms `https://patchplanner.net/terms`, authorised domain `patchplanner.net`,
   developer contact.
2. If Google asks for it, prove that you own the domain in Search Console.
3. **Data access:** only `openid`, `email` and `profile`. These need no review.
4. **Audience:** Publish app.
5. Sign in with a Google account that was never a test user. With sign-up still
   closed, it must reach our not-on-the-list message and not a Google error.

A logo starts Google's brand review, which can take days. Leave it out at first.

## 7. Open sign-up

Check first:

- [x] The restore drill table has a line.
- [x] A test alert has reached Discord.
- [x] The uptime check is green, and `BackupMissing` is quiet.
- [x] The nginx log files are rotated by the new rule.
- [x] Google shows the app as In production.
- [x] Privacy policy version 2 is in effect.

Then turn on the switch on the Admin page, and sign in once with a new account.
Close it with the same switch. Accounts made in between stay.

## 8. Moving the app off root (once)

For a server set up before 2026-12-23, where the app runs as root and the database
and the settings are in `/opt/patchplanner`. The site is down for a few seconds during step 4. No
deploy may run meanwhile.

1. From the repository on your own machine, copy the changed files to the
   server:

   ```bash
   scp deploy/patchplanner.service deploy/backup.sh root@your-server:/root/
   scp deploy/remote-deploy.sh deploy@your-server:/opt/patchplanner/deploy.sh
   ```

   If root cannot sign in over SSH, copy them as another user and move them to
   `/root`.
2. On the server, as root, make a backup and keep the old files. Go on only if the
   log ends with "backed up".

   ```bash
   systemctl start patchplanner-backup
   journalctl -u patchplanner-backup -n 3 --no-pager
   mkdir -m 700 /root/before-move
   cp -p /etc/systemd/system/patchplanner.service /opt/patchplanner/patchplanner.env /usr/local/sbin/patchplanner-backup /root/before-move/
   ```
3. Compare your setup with what the next step assumes:

   ```bash
   systemctl cat patchplanner | diff - /root/patchplanner.service
   grep -E 'PATCHPLANNER_(DB|ADDR)=' /opt/patchplanner/patchplanner.env
   ls -ld /opt/patchplanner /opt/patchplanner/patchplanner.db*
   id patchplanner; id deploy
   sudo -l -U patchplanner
   ps -u patchplanner -o pid,cmd
   ls -lA ~patchplanner ~patchplanner/.ssh
   ```

   - The first shows lines you added yourself with a `<`. Put those in the new
     file; old comments (`< #`) and the old `EnvironmentFile` line can go. If it names a second file under `patchplanner.service.d`, that file still
     applies after the move, so check that it does not undo the new unit.
   - The second must print `PATCHPLANNER_DB=/opt/patchplanner/patchplanner.db`
     exactly, and an address that ends in `:7331`. With another database path, stop:
     the steps below do not fit, and the block in step 4 refuses to run. With another
     port, change `PORT` in `/opt/patchplanner/deploy.sh`.
   - If there is no `patchplanner` user, the rest prints errors and step 4 makes the
     user. If there is one, step 4 uses it, and the app gets every right it has. So
     `id` must show only its own group, `sudo -l` must say it may not run sudo, and
     nothing else may run as it. A normal home folder is fine: the unit hides
     `/home` from the app. If nobody signs in as this user, close the login:

     ```bash
     usermod --lock --expiredate 1 --shell /usr/sbin/nologin patchplanner
     ```
4. Move. This block stops at the first error:

   ```bash
   bash -e <<'EOF'
   grep -qx 'PATCHPLANNER_DB=/opt/patchplanner/patchplanner.db' /opt/patchplanner/patchplanner.env
   id patchplanner >/dev/null 2>&1 || useradd --system --user-group --no-create-home --home-dir /var/lib/patchplanner --shell /usr/sbin/nologin patchplanner
   install -d -o patchplanner -g patchplanner -m 700 /var/lib/patchplanner
   systemctl stop patchplanner
   mv /opt/patchplanner/patchplanner.db* /var/lib/patchplanner/
   chown -R patchplanner:patchplanner /var/lib/patchplanner
   sed -i 's#^PATCHPLANNER_DB=.*#PATCHPLANNER_DB=/var/lib/patchplanner/patchplanner.db#' /opt/patchplanner/patchplanner.env
   install -d -m 700 /etc/patchplanner
   install -m 600 /opt/patchplanner/patchplanner.env /etc/patchplanner/patchplanner.env
   rm /opt/patchplanner/patchplanner.env
   chown -R deploy:deploy /opt/patchplanner
   chmod 755 /opt/patchplanner
   chmod -R a+rX /opt/patchplanner/patchplanner /opt/patchplanner/migrations
   install -m 644 /root/patchplanner.service /etc/systemd/system/patchplanner.service
   install -m 755 /root/backup.sh /usr/local/sbin/patchplanner-backup
   systemctl daemon-reload
   systemctl start patchplanner
   EOF
   ```

   The settings move too, because systemd reads them as root. In a folder that
   `deploy` owns, whoever has the deploy key could put a link to the backup keys in
   their place.
5. Check:

   ```bash
   curl -i http://127.0.0.1:7331/health                    # 200
   ps -o user:20=,cmd= -C patchplanner                     # patchplanner, not root
   ls -la /var/lib/patchplanner                            # owned by patchplanner
   systemctl start patchplanner-backup
   journalctl -u patchplanner-backup -n 3 --no-pager       # "backed up ..."
   ```

   In the browser: sign out and in, change something in an event, and export an LV1
   session. Then run the Deploy workflow by hand on GitHub (Actions > Deploy > Run
   workflow), and reboot the server when it suits you.
6. When all of that works, delete `/root/before-move`, `/root/patchplanner.service`
   and `/root/backup.sh`. The old env file holds the Google secret.

**Going back**, if the app does not start:

```bash
journalctl -u patchplanner -n 30 --no-pager             # why; keep this
systemctl stop patchplanner
mv /var/lib/patchplanner/patchplanner.db* /opt/patchplanner/
chown root:root /opt/patchplanner/patchplanner.db*
cp -p /root/before-move/patchplanner.env /opt/patchplanner/
rm -f /etc/patchplanner/patchplanner.env
cp -p /root/before-move/patchplanner.service /etc/systemd/system/
cp -p /root/before-move/patchplanner-backup /usr/local/sbin/
systemctl daemon-reload
systemctl reset-failed patchplanner                     # or systemd may refuse after many failed starts
systemctl start patchplanner && sleep 2
curl -i http://127.0.0.1:7331/health
```

To try again later, run step 4 again.

## When an alert fires

| Alert | Look at |
|---|---|
| SiteDown | `systemctl status patchplanner nginx`, then the VPS provider's status page |
| ServerErrors | In Explore: `{app="patchplanner", level="ERROR"}`. Each line has the route and the cause |
| BackupMissing | `journalctl -u patchplanner-backup`, then `systemctl start patchplanner-backup` |
| NoData | `systemctl status patchplanner alloy`. If the site is up, it is Alloy or Grafana |
