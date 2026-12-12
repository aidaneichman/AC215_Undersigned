# Oversight on Kubernetes (GKE)

Oversight runs on a GKE Autopilot cluster in `us-central1`. Pulumi creates the cluster and
everything on it. The code is in `infra/gke.py`, next to the private Cloud Run dev copy in
`infra/app.py`. Both are in the `dev` stack.

The live Cloud Run service `outcome-graph` is separate. Nothing here changes it.

## What `pulumi up` makes

| Resource | Name | What it is for |
|---|---|---|
| Kubernetes Engine API | `container.googleapis.com` | Switched on. `pulumi destroy` leaves it on |
| Autopilot cluster | `undersigned-dev` | Google runs the nodes; we pay for what the pods request. The Secret Manager add-on is on |
| Namespace | `oversight` | Holds Oversight's resources |
| Kubernetes service account | `oversight/oversight` | Acts as the Google service account `oversight-gke` through Workload Identity |
| SecretProviderClass | `oversight-secrets` | Mounts the Secret Manager secrets `oversight-database-url` and `anthropic-api-key` as files |
| Deployment | `oversight` | 2 to 6 copies of the app, 0.5 CPU and 2 GiB each, with health checks on `/api/health`, and the Cloud SQL Auth Proxy as a sidecar |
| HorizontalPodAutoscaler | `oversight` | Keeps the app container near 60% CPU with 2 to 6 copies |
| BackendConfig | `oversight` | A 300 second load balancer timeout, so Iris can stream long answers, as on Cloud Run |
| Service | `oversight` | Sends traffic to the pods. Container-native, so the load balancer reaches pods directly |
| Global static IP | `oversight-dev` | Stays the same if the Ingress is recreated, so a DNS record can point at it |
| ManagedCertificate | `oversight-cert` | A Google-managed certificate for `k8s.undersigned.me` |
| FrontendConfig | `oversight` | Redirects http:// to https://. On |
| Ingress | `oversight` | A Google load balancer on that IP, HTTP on port 80 and HTTPS on port 443 |
| Deployment and Service | `api-service/api-service` | `api-service`, reachable only inside the cluster |

The image is in the existing Artifact Registry repo `undersigned`, as
`us-central1-docker.pkg.dev/ac215-undersigned/undersigned/outcome-graph`. The stack pins it by
digest in `infra/Pulumi.dev.yaml` (`oversightImage`). The nodes run as the project's default
compute service account, which can already pull from that repo, so no role was granted.

## Database and secrets

The pods use the live Cloud SQL instance `oversight-db`, the same database as the Cloud Run site.

- **Identity.** The pods run as the Kubernetes service account `oversight` in namespace
  `oversight`. Workload Identity maps it to `oversight-gke@ac215-undersigned.iam.gserviceaccount.com`.
  That account has `roles/cloudsql.client` on the project and `roles/secretmanager.secretAccessor`
  on the two secrets. The project Owner granted these by hand. Pulumi does not manage them.
- **Database.** The Cloud SQL Auth Proxy runs as a native sidecar. It starts before the app and
  creates the socket under `/cloudsql`, the same path Cloud Run uses. The `DATABASE_URL` in Secret
  Manager therefore works unchanged.
- **Secrets.** The Secret Manager add-on mounts both secrets as files in `/var/secrets`. The
  container's command copies them into `DATABASE_URL` and `ANTHROPIC_API_KEY` and then starts the
  server. The values are not in Pulumi's config or state, and there is no Kubernetes Secret.
- **Settings.** `AGENT=1`, `LLM_BACKEND=anthropic` and the Firebase settings match the Cloud Run
  service. The browser sign-in key is public: the site sends it to every visitor. It is in the
  stack config as `firebaseWebKey`. To set it from the local file:
  `pulumi config set --secret firebaseWebKey < ../outcome-graph/.firebase-web-key`.
  `ADMIN_EMAILS` is empty. See the last section for how to set it.

At startup the app creates any missing tables (`CREATE ... IF NOT EXISTS` only) and updates the
rows of the rules it carries. The Cloud Run site does the same on every cold start. Only deploy an
image whose code matches the live site, or whose schema changes the live site already expects.

## HTTPS on k8s.undersigned.me

The certificate is issued only after `k8s.undersigned.me` resolves to the reserved IP. That needs a
Cloudflare A record `k8s.undersigned.me` to `136.69.75.199`, set to "DNS only". A proxied record
hides the IP and the certificate is never issued. After the record exists, issuing takes about 15
to 60 minutes.

```bash
dig +short k8s.undersigned.me A
kubectl -n oversight get managedcertificate oversight-cert -o jsonpath='{.status.certificateStatus}'
```

The certificate has been `Active` since 12 December 2026, and Google renews it. The redirect from
http:// to https:// is on (`redirectToHttps: true` in `infra/Pulumi.dev.yaml`). For a new hostname,
set it to `false` until the certificate is `Active`, because a redirect before then leaves the site
unreachable. The health checks go to the pods directly, so the redirect does not affect them. The
bare IP also redirects to https, where no certificate matches it. Use the hostname.

Google sign-in also needs `k8s.undersigned.me` in Identity Platform's authorized domains and in
the web API key's allowed referrers. Both were set by hand on 12 December 2026.

## Build the image

```bash
infra/scripts/build-oversight.sh
```

The script copies the rule data from `gs://ac215-undersigned-data/oversight/data/`, builds the web
pages, packs the rules the same way as `outcome-graph/deploy.sh`, and builds the image with Cloud
Build. The image is tagged with the current commit. The last line it prints is the image by digest.
Put that in the stack:

```bash
cd infra
pulumi config set oversightImage us-central1-docker.pkg.dev/ac215-undersigned/undersigned/outcome-graph@sha256:...
```

## Run Pulumi

You need uv, the Pulumi CLI, gcloud with `gke-gcloud-auth-plugin`, and access to the project.

```bash
gcloud components install gke-gcloud-auth-plugin
gcloud auth application-default login
cd infra
uv sync
export PULUMI_BACKEND_URL="file://$HOME/.pulumi-undersigned"
export PULUMI_CONFIG_PASSPHRASE=""
pulumi stack select dev --create
pulumi preview
pulumi up
pulumi stack output oversight_url
```

A first `pulumi up` takes about 15 minutes. Most of it is the cluster, then the load balancer.
After the Ingress is created, the address can return 404 or 502 for a few more minutes while
Google sets up the load balancer.

`pulumi destroy` removes everything in the stack: the cluster, the app, the IP and also the Cloud
Run dev copy.

The tests run against fake cloud calls and need no login: `cd infra && uv run pytest -q`.

## Check it

```bash
gcloud container clusters get-credentials undersigned-dev --region us-central1 --project ac215-undersigned
kubectl -n oversight get deploy,pods,svc,ingress
kubectl -n oversight logs deploy/oversight -c oversight
kubectl -n oversight logs deploy/oversight -c cloud-sql-proxy
kubectl -n oversight describe ingress oversight
curl https://k8s.undersigned.me/api/health
curl https://k8s.undersigned.me/api/rules
```

`/api/health` should say `"rules": 3`, `"accounts": true` and `"agent": true`. `/api/rules` lists
EPA-HQ-OW-2017-0300, EPA-HQ-OW-2022-0114 and EPA-HQ-OW-2022-0801.

## Scaling demonstration

Open a second terminal and leave this running, so the replica counts are on screen:

```bash
kubectl -n oversight get hpa oversight --watch
```

**By hand.** Scale to 3, wait for the pod, then scale back to 2.

```bash
kubectl -n oversight get deploy oversight
kubectl -n oversight scale deploy/oversight --replicas 3
kubectl -n oversight rollout status deploy/oversight
kubectl -n oversight get pods
kubectl -n oversight scale deploy/oversight --replicas 2
```

If you skip the last command, the autoscaler does it. On 12 December the third pod was ready in
under 20 seconds, and the autoscaler went back to 2 about two and a half minutes later.

**Under load.** This takes 10 minutes: 1 idle, 5 with 80 simulated users, 4 idle.

```bash
infra/loadtest/run.sh
kubectl -n oversight describe hpa oversight
```

`run.sh` needs uv and kubectl. It writes the replica counts, the latency table and a plot to
`infra/loadtest/results/<time>/`. The last command prints the scaling events and their reasons.

The test only sends GET requests to pages that use no database and no model. The pods and the live
site share one small database, so the test also asks undersigned.me for its rule list every 5
seconds. It stops at the first error or the first reply slower than 2 seconds. The limit of 6 pods
is there for the same reason: each pod keeps a database connection open.

Result of the run on 12 December 2026 (`infra/loadtest/results/20261212-1114/`):

| Measure | Value |
|---|---|
| Requests | 21,175, with 0 failures, 70.6 per second |
| Latency | median 63 ms, 95th percentile 190 ms, 99th percentile 280 ms |
| Pods | 2 at rest, 4 wanted about 35 seconds after the load began, 4 ready after about 70 seconds |
| Scale down | back to 2 about two and a half minutes after the load ended |
| App CPU | 100% of the request on 2 pods, about 50% on 4 pods |
| Database connections | at most 11 |
| undersigned.me during the test | 58 checks, all 200, median 170 ms, slowest 378 ms |

![Pods, CPU and latency during the load test](../infra/loadtest/results/20261212-1114/scaling.png)

The 95th percentile rose to about 1 second for roughly 20 seconds, while the first two pods were
full and the new ones were starting.

## api-service on the cluster

`infra/api.py` runs the image that the Cloud Run service `undersigned-api` runs, pinned by digest
(`apiImage` in the stack config). ChromaDB runs inside that image: the rule index, the linker model
and the passages are baked in. There is no separate ChromaDB server. It needs no secret and no IAM
grant. The Cloud Run service is not changed.

It has no public address. Pods call it at `http://api-service.api-service.svc.cluster.local`:

```bash
kubectl -n oversight exec deploy/oversight -c oversight -- python -c \
  "import urllib.request as u; print(u.urlopen('http://api-service.api-service.svc.cluster.local/health').read().decode())"
```

Oversight's code does not call it yet. That is issue #123. To take it off the cluster, run
`pulumi config rm apiImage` and `pulumi up`.

## What it does not do yet

- **Admin emails.** `ADMIN_EMAILS` is empty, so nobody is an admin on the GKE copy. To set it, run
  `pulumi config set adminEmails "first@example.edu;second@example.edu"` in `infra/` with the real
  addresses, then `pulumi up`. Do not commit the change to `Pulumi.dev.yaml`: the repository is
  public, and the stack's passphrase is empty, so `--secret` would not hide the addresses.
- **Iris's voice.** Text-to-Speech now runs as `oversight-gke`, which has no role for it. It may
  need one.
- **A shared Pulumi state.** The state is a file on one laptop (`~/.pulumi-undersigned`). A team
  needs it in a bucket.
- **Deploys from CI.** A merge to `main` does not yet build the image or run `pulumi up`.
