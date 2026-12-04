# The cloud setup as code (Pulumi)

`outcome-graph/deploy.sh` deploys the live site with one long `gcloud` command. This folder describes the
same kind of service in Python, so a change to it can be read in a pull request and previewed before it
happens.

**It does not touch the live site.** The stack name is part of every resource name, so the `dev` stack
makes `outcome-graph-dev`. The live site is `outcome-graph` and is still deployed by `deploy.sh`.

## What it makes

| Resource | What it is for |
|---|---|
| Service account `outcome-graph-dev` | The app's own identity, with no project roles. The live site runs as the project's default service account |
| Cloud Run service `outcome-graph-dev` | The app, 0 to 1 copies, from the same image as the live site |
| Permission for `allUsers` to open it | A public link |

The dev copy has no database and no model key. Search, the rule pages and the map work. Sign-in and Iris
are off.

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
pulumi up          # make it, and print the link
pulumi destroy     # remove all of it
```

The tests run against fake cloud calls, so they need no login: `uv run pytest -q`.

`preview.txt` is a real preview against our project.

## Not done yet

- **The record of what exists is on one laptop.** A team needs it in one shared place, such as a storage
  bucket, so two people cannot change the same thing at once.
- **The live site is not managed here.** It would be imported (`pulumi import`), along with the database,
  the secrets and the monitoring that `monitoring/setup.sh` makes.
- **CI does not run this.** The plan is a preview on each pull request and `pulumi up` after a merge.
