# Setting up the rule intake job

The job turns an approved request into a built map with no laptop involved (section E of
[`ms5-plan.md`](ms5-plan.md)). The image is built and tested. What is left needs a GCP Owner: two
service accounts, one secret, the Cloud Run Job and its schedule.

Run the blocks in order, from the repository root, signed in to `gcloud` as an Owner of
`ac215-undersigned`. Nothing here changes the live site.

| Step | What it makes | Plan item |
|---|---|---|
| 1 | The image, rebuilt from `main` | E3 |
| 2 | The secret `api-data-gov-key` | E7 |
| 3 | The service account `oversight-build` and its access | E5 |
| 4 | The job `oversight-build` | E4, E5 |
| 5 | A test on copper smelting | E5 |
| 6 | A check of the job's database access | E8 |
| 7 | The hourly schedule | E9 |
| 8 | The daily digest (optional) | H1 |
| 9 | Email (optional) | E11 |
| 10 | Cited comments from DOCKET (optional, not set up) | |

## Before you start

Deploy a version of the site that includes this branch first. It adds the `job_runs` table, the
"Approve build" button, and the code that marks a built rule ready. An
older site would not announce a built rule.

## 1. The image

```bash
gcloud config set project ac215-undersigned
gcloud builds submit --config intake-job/cloudbuild.yaml --ignore-file intake-job/.gcloudignore .
```

The build fails if `process_request.py --help`, or any step's own program, does not start without a
network.

## 2. The Regulations.gov key

This reads the key from your local `.env` and never prints it.

```bash
grep '^API_DATA_GOV_KEY=' .env | cut -d= -f2- | tr -d '\r\n"' \
  | gcloud secrets create api-data-gov-key --replication-policy=automatic --data-file=-
```

## 3. The service account

```bash
gcloud iam service-accounts create oversight-build --display-name="Oversight rule intake job"

for ROLE in roles/aiplatform.user roles/cloudsql.client; do
  gcloud projects add-iam-policy-binding ac215-undersigned --condition=None \
    --member=serviceAccount:oversight-build@ac215-undersigned.iam.gserviceaccount.com --role=$ROLE
done

for SECRET in api-data-gov-key oversight-database-url; do
  gcloud secrets add-iam-policy-binding $SECRET \
    --member=serviceAccount:oversight-build@ac215-undersigned.iam.gserviceaccount.com \
    --role=roles/secretmanager.secretAccessor
done

# Read the bucket, and write only under oversight/data.
gcloud storage buckets add-iam-policy-binding gs://ac215-undersigned-data --condition=None \
  --member=serviceAccount:oversight-build@ac215-undersigned.iam.gserviceaccount.com \
  --role=roles/storage.objectViewer
gcloud storage buckets add-iam-policy-binding gs://ac215-undersigned-data \
  --member=serviceAccount:oversight-build@ac215-undersigned.iam.gserviceaccount.com \
  --role=roles/storage.objectUser \
  --condition='title=oversight-data,expression=resource.name.startsWith("projects/_/buckets/ac215-undersigned-data/objects/oversight/data/")'
```

Only `oversight-build` gets `api-data-gov-key` by name. Accounts with the project's Owner role can
read every secret.

## 4. The job

```bash
gcloud run jobs create oversight-build --region=us-central1 \
  --image=us-central1-docker.pkg.dev/ac215-undersigned/undersigned/oversight-build:latest \
  --service-account=oversight-build@ac215-undersigned.iam.gserviceaccount.com \
  --set-cloudsql-instances=ac215-undersigned:us-central1:oversight-db \
  --set-secrets=DATABASE_URL=oversight-database-url:latest,API_DATA_GOV_KEY=api-data-gov-key:latest \
  --set-env-vars=DATA_BUCKET=gs://ac215-undersigned-data/oversight/data,GOOGLE_CLOUD_PROJECT=ac215-undersigned,PUBLIC_URL=https://undersigned.me,EXTRACT_USD=5,ASSIGN_USD=10 \
  --tasks=1 --max-retries=0 --task-timeout=3600 --cpu=2 --memory=8Gi \
  --args=--approved
```

| Setting | Why |
|---|---|
| `--args=--approved` | The scheduled run works on new approvals only. It builds a map only after "Approve build" on the admin page |
| `EXTRACT_USD`, `ASSIGN_USD` | Caps on the model cost of one rule, in dollars |
| `--max-retries=0` | A failed run is not repeated by itself |
| `--memory=8Gi` | Files written by a Cloud Run job are held in memory: the document, the cited letters and the embedding model |
| `DATA_BUCKET` | The job copies the rule's folders down before the run and sends changes back after every step |

A run stopped by the one-hour limit keeps the model replies it paid for. Two hours later the request
turns to "Couldn't build"; reopening it and approving the build again goes on from there.

To use a newer image later, run step 1 again, then:

```bash
gcloud run jobs update oversight-build --region=us-central1 \
  --image=us-central1-docker.pkg.dev/ac215-undersigned/undersigned/oversight-build:latest
```

## 5. Test it on copper smelting

```bash
gcloud run jobs execute oversight-build --region=us-central1 --wait \
  --args=--docket,EPA-HQ-OAR-2020-0430,--build
gcloud storage ls -l gs://ac215-undersigned-data/oversight/data/derived/outcomes/EPA-HQ-OAR-2020-0430/graph.json
gcloud logging read 'resource.type="cloud_run_job" AND resource.labels.job_name="oversight-build"' \
  --limit=20 --order=desc --format='value(textPayload)'
```

The log ends with the number of excerpts found, the organizations named and the cost.

## 6. The job's database access

The job uses the same secret, and so the same Postgres role, as the site. That role created the tables
and owns them, so it can already do all of the job's work. The job reads and writes these tables:

| Table | What the job does |
|---|---|
| `platform_items` | Reads requests, adds notes to their history (the requests live here, not in a `requests` table) |
| `rules` | Sets `processing`, `built` or `failed` |
| `rule_follows`, `users` | Reads who follows a rule, and their email address |
| `notifications` | Adds inbox items, marks them emailed |
| `job_runs` | One row per run, shown on the admin page |
| `comment_digests` | One row per rule and day (the digest) |

To check, open `gcloud sql connect oversight-db --user=oversight --database=oversight` and run:

```sql
SELECT t AS table_name,
       has_table_privilege(t, 'SELECT') AS can_read, has_table_privilege(t, 'INSERT') AS can_add,
       has_table_privilege(t, 'UPDATE') AS can_change
FROM unnest(ARRAY['platform_items', 'rules', 'rule_follows', 'users', 'notifications', 'job_runs']) AS t;
```

Every cell should be `t`. If the job is ever given its own role, named `oversight_build`, it needs:

```sql
GRANT SELECT, INSERT, UPDATE ON platform_items, rules, notifications, job_runs, comment_digests TO oversight_build;
GRANT SELECT ON rule_follows, users TO oversight_build;
GRANT USAGE ON SEQUENCE notifications_id_seq, job_runs_id_seq TO oversight_build;
```

The job also runs the site's `CREATE TABLE IF NOT EXISTS` statements when it starts. With its own role
those would need `CREATE` on the schema, so sharing the site's role is simpler for now.

## 7. The hourly schedule

```bash
gcloud iam service-accounts create oversight-scheduler --display-name="Starts Oversight's jobs"
gcloud run jobs add-iam-policy-binding oversight-build --region=us-central1 \
  --member=serviceAccount:oversight-scheduler@ac215-undersigned.iam.gserviceaccount.com \
  --role=roles/run.invoker
gcloud scheduler jobs create http oversight-build-hourly --location=us-central1 \
  --schedule="15 * * * *" --time-zone=America/New_York --http-method=POST \
  --uri=https://run.googleapis.com/v2/projects/ac215-undersigned/locations/us-central1/jobs/oversight-build:run \
  --oauth-service-account-email=oversight-scheduler@ac215-undersigned.iam.gserviceaccount.com
gcloud scheduler jobs run oversight-build-hourly --location=us-central1
```

After the last line the admin page shows "Processing runs hourly; last run" with the time. To stop the
job from starting:

```bash
gcloud scheduler jobs pause oversight-build-hourly --location=us-central1
```

## 8. The daily digest (optional)

It tells the followers of a rule that is open for comment about yesterday's new letters. It uses the
same image. Each rule costs at most 45 requests to Regulations.gov and a few cents a day.

```bash
gcloud run jobs create oversight-digest --region=us-central1 \
  --image=us-central1-docker.pkg.dev/ac215-undersigned/undersigned/oversight-build:latest \
  --service-account=oversight-build@ac215-undersigned.iam.gserviceaccount.com \
  --set-cloudsql-instances=ac215-undersigned:us-central1:oversight-db \
  --set-secrets=DATABASE_URL=oversight-database-url:latest,API_DATA_GOV_KEY=api-data-gov-key:latest \
  --set-env-vars=GOOGLE_CLOUD_PROJECT=ac215-undersigned,PUBLIC_URL=https://undersigned.me \
  --tasks=1 --max-retries=0 --task-timeout=1800 --cpu=1 --memory=2Gi \
  --command=uv --args=run,--project,outcome-graph,python,outcome-graph/src/jobs/comment_digest.py
gcloud run jobs add-iam-policy-binding oversight-digest --region=us-central1 \
  --member=serviceAccount:oversight-scheduler@ac215-undersigned.iam.gserviceaccount.com \
  --role=roles/run.invoker
gcloud scheduler jobs create http oversight-digest-daily --location=us-central1 \
  --schedule="0 8 * * *" --time-zone=America/New_York --http-method=POST \
  --uri=https://run.googleapis.com/v2/projects/ac215-undersigned/locations/us-central1/jobs/oversight-digest:run \
  --oauth-service-account-email=oversight-scheduler@ac215-undersigned.iam.gserviceaccount.com
```

## 9. Email (optional)

Resend does not send to our users without a verified domain. From its shared `resend.dev` address it
answers 403 for every recipient except the owner of the Resend account
([Resend's page on this error](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain),
read 12 Dec 2026). Until a domain is verified, the in-app inbox is the channel, and it needs no setup.

To turn email on:

1. In Resend, add the domain `updates.undersigned.me`, and add the DNS records it shows to
   `undersigned.me` in Cloudflare. Wait for "Verified".
2. Make an API key in Resend with "Sending access", copy it, and store it. This prompts for the key and
   does not show it:

```bash
printf 'Resend API key: ' && read -rs RESEND && printf '%s' "$RESEND" \
  | gcloud secrets create resend-api-key --replication-policy=automatic --data-file=- ; unset RESEND
for SA in oversight-build@ac215-undersigned.iam.gserviceaccount.com 658318685216-compute@developer.gserviceaccount.com; do
  gcloud secrets add-iam-policy-binding resend-api-key --member=serviceAccount:$SA \
    --role=roles/secretmanager.secretAccessor
done
for JOB in oversight-build oversight-digest oversight-watcher; do
  gcloud run jobs update $JOB --region=us-central1 \
    --update-secrets=RESEND_API_KEY=resend-api-key:latest \
    --update-env-vars="EMAIL_FROM=Oversight <oversight@updates.undersigned.me>,PUBLIC_URL=https://undersigned.me"
done
```

Email carries only unread inbox items from the last seven days, so turning it on does not send people
their whole history. A refused email stays unsent and is tried again at the next run; the job's log
counts refusals.

## 10. Cited comments from DOCKET (optional, not set up)

Without `DOCKET_DIR` the job collects every cited comment from Regulations.gov. With it, the job takes
the cited comments from [DOCKET](docket-evaluation.md) first and asks Regulations.gov only for
those it lacks or has poor text for. The image already holds the code that reads it.

`DOCKET_DIR` is a folder laid out like `data/derived_docket/`:

| Path | Made by |
|---|---|
| `merged/<docket>/*.parquet` | `merge.py` in [`docket-adapter`](../docket-adapter/README.md), one folder per rule, names already masked |
| `catalog.parquet` | `catalog.py`. Only `docket_catalog.py` reads it, and the job does not |

None of this has been run. It needs the bucket, which is closed until billing works. The plan is to copy
the merged letters once and mount that folder in the job, read-only:

```bash
gcloud storage rsync --recursive data/derived_docket/merged gs://ac215-undersigned-data/oversight/docket/merged
```

```bash
gcloud run jobs update oversight-build --region=us-central1 \
  --add-volume="name=docket,type=cloud-storage,bucket=ac215-undersigned-data,readonly=true,mount-options=only-dir=oversight/docket" \
  --add-volume-mount=volume=docket,mount-path=/docket \
  --update-env-vars=DOCKET_DIR=/docket
```

- The five rules merged so far take 57 MB. Step 3 already lets the job read the whole bucket and write
  only under `oversight/data/`, so it cannot change the copy.
- A rule without a folder there, or a folder that cannot be read, is collected from Regulations.gov as
  before. The step's line on the admin page then says why DOCKET was not used.
- To turn it off, remove the variable. The mount can stay:

```bash
gcloud run jobs update oversight-build --region=us-central1 --remove-env-vars=DOCKET_DIR
```
