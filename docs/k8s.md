# Oversight on Kubernetes (GKE)

Oversight runs on a GKE Autopilot cluster in `us-central1`. Pulumi creates the cluster and
everything on it. The code is in `infra/gke.py`, next to the private Cloud Run dev copy in
`infra/app.py`. Both are in the `dev` stack.

The live Cloud Run service `outcome-graph` is separate. Nothing here changes it.

## What `pulumi up` makes

| Resource | Name | What it is for |
|---|---|---|
| Kubernetes Engine API | `container.googleapis.com` | Switched on. `pulumi destroy` leaves it on |
| Autopilot cluster | `undersigned-dev` | Google runs the nodes; we pay for what the pods request |
| Namespace | `oversight` | Holds Oversight's resources |
| Deployment | `oversight` | 2 copies of the app, 0.5 CPU and 2 GiB each, with health checks on `/api/health` |
| Service | `oversight` | Sends traffic to the pods. Container-native, so the load balancer reaches pods directly |
| Global static IP | `oversight-dev` | Stays the same if the Ingress is recreated, so a DNS record can point at it |
| Ingress | `oversight` | A Google HTTP load balancer on that IP |

The image is in the existing Artifact Registry repo `undersigned`, as
`us-central1-docker.pkg.dev/ac215-undersigned/undersigned/outcome-graph`. The stack pins it by
digest in `infra/Pulumi.dev.yaml` (`oversightImage`). The nodes run as the project's default
compute service account, which can already pull from that repo, so no role was granted.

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
kubectl -n oversight logs deploy/oversight
kubectl -n oversight describe ingress oversight
IP=$(cd infra && pulumi stack output oversight_ip)
curl "http://$IP/api/health"
curl "http://$IP/api/rules"
```

`/api/health` should say `"rules": 3` and `"accounts": false`. `/api/rules` lists
EPA-HQ-OW-2017-0300, EPA-HQ-OW-2022-0114 and EPA-HQ-OW-2022-0801.

To change the number of copies by hand, for the scaling demo:

```bash
kubectl -n oversight scale deploy/oversight --replicas 4
```

Pulumi sets it back to 2 on the next `pulumi up`. Use `pulumi config set replicas 4` to keep it.

## What it does not do yet

- **HTTPS on undersigned.me.** Needs a Cloudflare DNS record (DNS only) for the static IP, a
  Google-managed certificate on the Ingress, and the hostname in Identity Platform's authorized
  domains. Until then it is plain HTTP on the IP.
- **Sign-in, teams and requests.** The pods have no `DATABASE_URL`, so the app runs signed-out only.
  Cloud SQL through the Auth Proxy with Workload Identity is issue #135.
- **Iris and the coach.** `AGENT=0`. The Anthropic key will come from Secret Manager.
- **An HPA.** There is a fixed count of 2. The autoscaler is part of the scaling demo.
- **A shared Pulumi state.** The state is a file on one laptop (`~/.pulumi-undersigned`). A team
  needs it in a bucket.
- **Deploys from CI.** A merge to `main` does not yet build the image or run `pulumi up`.
