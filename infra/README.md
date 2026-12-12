# The cloud setup as code (Pulumi)

`outcome-graph/deploy.sh` deploys the live site with one long `gcloud` command. This folder describes the
same kind of service in Python, so a change to it can be read in a pull request and previewed before it
happens.

**It does not touch the live site.** The stack name is part of every resource name, so the `dev` stack
makes `outcome-graph-dev`. The live site is `outcome-graph` and is still deployed by `deploy.sh`.

## What it makes

Oversight on a GKE Autopilot cluster is in `gke.py`. See [docs/k8s.md](../docs/k8s.md). The rest of this page is
about the Cloud Run dev copy in `app.py`.

| Resource | What it is for |
|---|---|
| Service account `outcome-graph-dev` | The app's own identity, with no project roles. The live site runs as the project's default service account |
| Cloud Run service `outcome-graph-dev` | The app, 0 to 1 copies, from the same image as the live site |

The dev copy has no database and no model key. Search, the rule pages and the map work. Sign-in and Iris
are off.

It is private: only people with access to the Google Cloud project can open it. Making it public takes
`run.services.setIamPolicy`, which most of us do not have. Someone who does can run
`pulumi config set public true` and then `pulumi up`.

## Run it

You need [uv](https://docs.astral.sh/uv/), the [Pulumi CLI](https://www.pulumi.com/docs/install/) and
access to the Google Cloud project.

```bash
cd infra
uv sync
gcloud auth application-default login
mkdir -p ~/.pulumi-undersigned
export PULUMI_BACKEND_URL="file://$HOME/.pulumi-undersigned"   # where Pulumi keeps its record of what it made
export PULUMI_CONFIG_PASSPHRASE=""                            # this stack holds no secrets

pulumi stack select dev --create
pulumi preview     # what would change, without changing it
pulumi up          # make it, and print the address
pulumi destroy     # remove all of it
```

To open the private copy, run this and go to http://localhost:8081:

```bash
gcloud run services proxy outcome-graph-dev --project ac215-undersigned --region us-central1 --port 8081
```

The tests run against fake cloud calls, so they need no login: `uv run pytest -q`.

`deployed.txt` is the stack after we deployed it on 4 December 2026.

## Not done yet

- **The record of what exists is on one laptop.** A team needs it in one shared place, such as a storage
  bucket, so two people cannot change the same thing at once.
- **The live site is not managed here.** It would be imported (`pulumi import`), along with the database,
  the secrets and the monitoring that `monitoring/setup.sh` makes.
- **CI does not run this.** The plan is a preview on each pull request and `pulumi up` after a merge.
