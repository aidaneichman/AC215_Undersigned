"""Runs the GKE program against fake cloud calls: no login, nothing created."""

import pulumi
import pytest

IMAGE = "us-central1-docker.pkg.dev/p/undersigned/outcome-graph@sha256:" + "0" * 64
made = {}


class Fakes(pulumi.runtime.Mocks):
    def new_resource(self, args):
        made[(args.typ, args.name)] = args.inputs
        extra = {}
        if args.typ == "gcp:container/cluster:Cluster":
            extra = {"endpoint": "10.0.0.1", "masterAuth": {"clusterCaCertificate": "Y2E="}}
        if args.typ == "gcp:compute/globalAddress:GlobalAddress":
            extra = {"address": "203.0.113.7"}
        return f"{args.name}-id", {**args.inputs, **extra}

    def call(self, args):
        return {}


@pytest.fixture(scope="module", autouse=True)
def program():
    pulumi.runtime.set_mocks(Fakes(), project="undersigned", stack="dev")
    pulumi.runtime.set_all_config(
        {"undersigned:oversightImage": IMAGE, "gcp:region": "us-central1"}
    )

    @pulumi.runtime.test
    def run():
        import gke

        return pulumi.Output.all(gke.cluster.name, gke.address.address)

    run()


def one(typ):
    found = [v for (t, _), v in made.items() if t == typ]
    assert len(found) == 1, typ
    return found[0]


def pod():
    return one("kubernetes:apps/v1:Deployment")["spec"]["template"]["spec"]["containers"][0]


def test_autopilot_cluster_in_us_central1():
    c = one("gcp:container/cluster:Cluster")
    assert c["enableAutopilot"] is True
    assert c["location"] == "us-central1"
    assert c["name"] == "undersigned-dev"


def test_two_copies_from_the_pinned_image():
    assert one("kubernetes:apps/v1:Deployment")["spec"]["replicas"] == 2
    assert pod()["image"] == IMAGE


def test_requests_and_probes_on_the_health_endpoint():
    assert pod()["resources"]["requests"]["cpu"] == "500m"
    for p in ("startupProbe", "readinessProbe", "livenessProbe"):
        assert pod()[p]["httpGet"]["path"] == "/api/health"


def test_no_database_and_no_model_key():
    names = {e["name"] for e in pod()["env"]}
    assert names == {"PORT", "AGENT"}
    assert "envFrom" not in pod()


def test_ingress_uses_the_reserved_ip():
    ing = one("kubernetes:networking.k8s.io/v1:Ingress")
    assert ing["metadata"]["annotations"]["kubernetes.io/ingress.global-static-ip-name"] == (
        "oversight-dev"
    )


def test_no_iam_changes():
    assert not [t for t, _ in made if "iam" in t.lower()]
