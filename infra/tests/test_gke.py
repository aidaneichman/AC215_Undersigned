"""Runs the GKE program against fake cloud calls: no login, nothing created."""

import pulumi
import pytest

IMAGE = "us-central1-docker.pkg.dev/p/undersigned/outcome-graph@sha256:" + "0" * 64
made = {}
SECRET_SIG = "4dabf18193072939515e22adb298388d"  # how the mocks receive a secret value


def plain(x):
    """The inputs with secret wrappers removed, so tests can read them."""
    if isinstance(x, dict):
        if SECRET_SIG in x:
            return plain(x["value"])
        return {k: plain(v) for k, v in x.items()}
    if isinstance(x, list):
        return [plain(v) for v in x]
    return x


class Fakes(pulumi.runtime.Mocks):
    def new_resource(self, args):
        made[(args.typ, args.name)] = plain(args.inputs)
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
        {
            "undersigned:oversightImage": IMAGE,
            "undersigned:firebaseWebKey": "public-web-key",
            "gcp:region": "us-central1",
            "gcp:project": "ac215-undersigned",
        }
    )

    @pulumi.runtime.test
    def run():
        import importlib

        import gke

        importlib.reload(gke)  # tests/test_api.py may have imported it under other mocks

        return pulumi.Output.all(gke.cluster.name, gke.address.address)

    run()


def one(typ):
    found = [v for (t, _), v in made.items() if t == typ or t.endswith(":" + typ)]
    assert len(found) == 1, typ
    return found[0]


def spec():
    return one("kubernetes:apps/v1:Deployment")["spec"]["template"]["spec"]


def pod():
    return spec()["containers"][0]


def env():
    return {e["name"]: e["value"] for e in pod()["env"]}


def test_autopilot_cluster_in_us_central1():
    c = one("gcp:container/cluster:Cluster")
    assert c["enableAutopilot"] is True
    assert c["location"] == "us-central1"
    assert c["name"] == "undersigned-dev"


def test_two_copies_from_the_pinned_image():
    assert "replicas" not in one("kubernetes:apps/v1:Deployment")["spec"]  # the HPA owns it
    assert pod()["image"] == IMAGE


def test_requests_and_probes_on_the_health_endpoint():
    assert pod()["resources"]["requests"]["cpu"] == "500m"
    for p in ("startupProbe", "readinessProbe", "livenessProbe"):
        assert pod()[p]["httpGet"]["path"] == "/api/health"


def test_runs_as_the_workload_identity_account():
    ksa = one("kubernetes:core/v1:ServiceAccount")["metadata"]
    assert (ksa["name"], ksa["namespace"]) == ("oversight", "oversight")
    assert ksa["annotations"]["iam.gke.io/gcp-service-account"] == (
        "oversight-gke@ac215-undersigned.iam.gserviceaccount.com"
    )
    assert spec()["serviceAccountName"] == "oversight"


def test_cloud_sql_proxy_is_a_native_sidecar_on_the_cloud_run_socket_path():
    (proxy,) = spec()["initContainers"]
    assert proxy["restartPolicy"] == "Always"
    assert "--unix-socket=/cloudsql" in proxy["args"]
    assert "ac215-undersigned:us-central1:oversight-db" in proxy["args"]
    for c in (proxy, pod()):
        assert {"name": "cloudsql", "mountPath": "/cloudsql"} in c["volumeMounts"]


def test_secrets_come_from_secret_manager_files_not_from_config():
    assert one("gcp:container/cluster:Cluster")["secretManagerConfig"]["enabled"] is True
    params = one("secrets-store.csi.x-k8s.io/v1:SecretProviderClass")["spec"]["parameters"]
    assert "secrets/oversight-database-url/versions/latest" in params["secrets"]
    assert "secrets/anthropic-api-key/versions/latest" in params["secrets"]
    assert not {"DATABASE_URL", "ANTHROPIC_API_KEY"} & set(env())
    start = pod()["command"][-1]
    assert (
        "cat /var/secrets/database-url" in start and "cat /var/secrets/anthropic-api-key" in start
    )
    assert not [t for t, _ in made if t == "kubernetes:core/v1:Secret"]


def test_settings_match_the_live_service():
    e = env()
    assert (e["AGENT"], e["LLM_BACKEND"]) == ("1", "anthropic")
    assert e["FIREBASE_PROJECT"] == "ac215-undersigned"
    assert e["FIREBASE_AUTH_DOMAIN"] == "ac215-undersigned.firebaseapp.com"
    assert e["FIREBASE_API_KEY"] == "public-web-key"


def test_load_balancer_allows_five_minute_streams():
    bc = one("cloud.google.com/v1:BackendConfig")
    assert bc["spec"]["timeoutSec"] == 300
    svc = one("kubernetes:core/v1:Service")["metadata"]["annotations"]
    assert svc["cloud.google.com/backend-config"] == '{"default": "oversight"}'


def test_ingress_uses_the_reserved_ip():
    ing = one("kubernetes:networking.k8s.io/v1:Ingress")
    assert ing["metadata"]["annotations"]["kubernetes.io/ingress.global-static-ip-name"] == (
        "oversight-dev"
    )


def test_no_iam_changes():
    assert not [t for t, _ in made if "iam" in t.lower()]


def test_managed_certificate_for_the_hostname_on_the_ingress():
    cert = one("networking.gke.io/v1:ManagedCertificate")
    assert cert["spec"]["domains"] == ["k8s.undersigned.me"]
    notes = one("kubernetes:networking.k8s.io/v1:Ingress")["metadata"]["annotations"]
    assert notes["networking.gke.io/managed-certificates"] == cert["metadata"]["name"]
    assert notes["kubernetes.io/ingress.global-static-ip-name"] == "oversight-dev"


def test_https_redirect_is_off_until_switched_on():
    fc = one("networking.gke.io/v1beta1:FrontendConfig")
    assert fc["spec"]["redirectToHttps"]["enabled"] is False
    notes = one("kubernetes:networking.k8s.io/v1:Ingress")["metadata"]["annotations"]
    assert notes["networking.gke.io/v1beta1.FrontendConfig"] == fc["metadata"]["name"]


def test_hpa_scales_the_app_container_on_cpu_within_the_database_limit():
    hpa = one("kubernetes:autoscaling/v2:HorizontalPodAutoscaler")["spec"]
    assert hpa["scaleTargetRef"]["name"] == "oversight"
    assert (hpa["minReplicas"], hpa["maxReplicas"]) == (2, 6)
    (m,) = hpa["metrics"]
    assert m["containerResource"]["container"] == "oversight"
    assert m["containerResource"]["target"]["averageUtilization"] == 60
