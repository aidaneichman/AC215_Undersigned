"""api-service on the cluster, run against fake cloud calls."""

import pulumi
import pytest

IMAGE = "us-central1-docker.pkg.dev/p/undersigned/api-service@sha256:" + "1" * 64
made = {}


class Fakes(pulumi.runtime.Mocks):
    def new_resource(self, args):
        made[(args.typ, args.name)] = args.inputs
        extra = {}
        if args.typ == "gcp:container/cluster:Cluster":
            extra = {"endpoint": "10.0.0.1", "masterAuth": {"clusterCaCertificate": "Y2E="}}
        return f"{args.name}-id", {**args.inputs, **extra}

    def call(self, args):
        return {}


@pytest.fixture(scope="module", autouse=True)
def program():
    pulumi.runtime.set_mocks(Fakes(), project="undersigned", stack="dev")
    pulumi.runtime.set_all_config(
        {
            "undersigned:oversightImage": "img",
            "undersigned:firebaseWebKey": "k",
            "undersigned:apiImage": IMAGE,
            "gcp:region": "us-central1",
            "gcp:project": "ac215-undersigned",
        }
    )

    @pulumi.runtime.test
    def run():
        import importlib

        import api
        import gke

        importlib.reload(gke)  # the modules may already be imported under other mocks
        importlib.reload(api)
        return api.service.metadata

    run()


def of(typ, name="api-service"):
    return made[(typ, name)]


def test_runs_the_cloud_run_image_inside_the_cluster_only():
    pod = of("kubernetes:apps/v1:Deployment")["spec"]["template"]["spec"]
    assert pod["containers"][0]["image"] == IMAGE
    assert of("kubernetes:core/v1:Service")["spec"]["type"] == "ClusterIP"


def test_needs_no_secrets_and_no_google_identity():
    pod = of("kubernetes:apps/v1:Deployment")["spec"]["template"]["spec"]
    assert "serviceAccountName" not in pod
    assert pod["automountServiceAccountToken"] is False
    assert pod["containers"][0]["env"] == [{"name": "PORT", "value": "8080"}]
    mine = [t for t, n in made if n == "api-service"]
    assert not [t for t in mine if "Secret" in t or "iam" in t.lower()]


def test_health_checks_on_health():
    c = of("kubernetes:apps/v1:Deployment")["spec"]["template"]["spec"]["containers"][0]
    for p in ("startupProbe", "readinessProbe", "livenessProbe"):
        assert c[p]["httpGet"]["path"] == "/health"
