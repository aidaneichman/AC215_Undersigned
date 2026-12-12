"""Oversight on a GKE Autopilot cluster.

What this makes, all named after the stack (the `dev` stack makes `undersigned-dev`):
- the Kubernetes Engine API, switched on (it is left on by `pulumi destroy`);
- an Autopilot cluster in us-central1;
- a namespace `oversight` with a Deployment (2 copies) and a Service;
- a reserved global IP and an Ingress on it, which is what HTTPS on undersigned.me needs later.

The image comes from the existing Artifact Registry repo `undersigned` and is set by digest in the
stack's config (`oversightImage`). infra/scripts/build-oversight.sh builds it.

No database and no model key yet: the app runs signed-out only, with Iris off. Cloud SQL, sign-in
and the Anthropic key come in later issues.
"""

import json

import pulumi
import pulumi_gcp as gcp
import pulumi_kubernetes as k8s

config = pulumi.Config()
stack = pulumi.get_stack()
region = gcp.config.region or "us-central1"
cluster_name = f"undersigned-{stack}"

APP = "oversight"
PORT = 8080
HEALTH = "/api/health"  # answers without a database: {"ok": true, "rules": 3, ...}

container_api = gcp.projects.Service(
    "container-api",
    service="container.googleapis.com",
    disable_on_destroy=False,  # other things may come to rely on it
)

cluster = gcp.container.Cluster(
    "cluster",
    name=cluster_name,
    location=region,
    enable_autopilot=True,
    release_channel=gcp.container.ClusterReleaseChannelArgs(channel="REGULAR"),
    deletion_protection=False,  # so `pulumi destroy` can remove it
    opts=pulumi.ResourceOptions(depends_on=[container_api]),
)


def kubeconfig(name: str, endpoint: str, ca: str) -> str:
    """A kubeconfig that signs in with gcloud (gke-gcloud-auth-plugin), so no token is stored."""
    ctx = f"gke_{name}"
    return json.dumps({
        "apiVersion": "v1",
        "kind": "Config",
        "clusters": [{"name": ctx, "cluster": {
            "server": f"https://{endpoint}", "certificate-authority-data": ca}}],
        "contexts": [{"name": ctx, "context": {"cluster": ctx, "user": ctx}}],
        "current-context": ctx,
        "users": [{"name": ctx, "user": {"exec": {
            "apiVersion": "client.authentication.k8s.io/v1beta1",
            "command": "gke-gcloud-auth-plugin",
            "provideClusterInfo": True,
            "installHint": "gcloud components install gke-gcloud-auth-plugin",
        }}}],
    })  # fmt: skip


k8s_provider = k8s.Provider(
    "gke",
    kubeconfig=pulumi.Output.all(
        cluster.name, cluster.endpoint, cluster.master_auth.cluster_ca_certificate
    ).apply(lambda a: kubeconfig(*a)),
)
on_cluster = pulumi.ResourceOptions(provider=k8s_provider)

namespace = k8s.core.v1.Namespace("oversight", metadata={"name": APP}, opts=on_cluster)
labels = {"app": APP}
probe = {"http_get": {"path": HEALTH, "port": PORT}}

deployment = k8s.apps.v1.Deployment(
    "oversight",
    metadata={"name": APP, "namespace": namespace.metadata.name, "labels": labels},
    spec={
        "replicas": config.get_int("replicas") or 2,
        "selector": {"match_labels": labels},
        "template": {
            "metadata": {"labels": labels},
            "spec": {
                "containers": [{
                    "name": APP,
                    "image": config.require("oversightImage"),  # by digest
                    "ports": [{"container_port": PORT}],
                    "env": [{"name": "PORT", "value": str(PORT)}, {"name": "AGENT", "value": "0"}],
                    # Autopilot sets limits equal to requests. Cloud Run gives the app 1 CPU and
                    # 2 GiB; half a CPU is enough for page loads and keeps two copies cheap.
                    "resources": {"requests": {"cpu": "500m", "memory": "2Gi",
                                               "ephemeral-storage": "1Gi"}},
                    # loading the embedding model and the rules takes a while on a cold start
                    "startup_probe": {**probe, "period_seconds": 5, "failure_threshold": 36},
                    "readiness_probe": {**probe, "period_seconds": 10},
                    "liveness_probe": {**probe, "period_seconds": 20, "failure_threshold": 3},
                }],
            },
        },
    },
    opts=on_cluster,
)  # fmt: skip

service = k8s.core.v1.Service(
    "oversight",
    metadata={
        "name": APP,
        "namespace": namespace.metadata.name,
        # container-native load balancing: the load balancer sends traffic straight to the pods
        "annotations": {"cloud.google.com/neg": '{"ingress": true}'},
    },
    spec={"type": "ClusterIP", "selector": labels, "ports": [{"port": 80, "target_port": PORT}]},
    opts=on_cluster,
)

# A reserved global IP, so the address stays the same when the Ingress is recreated and a DNS
# record and a Google-managed certificate can point at it.
address = gcp.compute.GlobalAddress("oversight-ip", name=f"oversight-{stack}")

ingress = k8s.networking.v1.Ingress(
    "oversight",
    metadata={
        "name": APP,
        "namespace": namespace.metadata.name,
        "annotations": {
            "kubernetes.io/ingress.class": "gce",
            "kubernetes.io/ingress.global-static-ip-name": address.name,
        },
    },
    spec={"default_backend": {"service": {"name": service.metadata.name, "port": {"number": 80}}}},
    opts=pulumi.ResourceOptions(provider=k8s_provider, depends_on=[deployment]),
)

pulumi.export("cluster", cluster.name)
pulumi.export("oversight_ip", address.address)
pulumi.export("oversight_url", address.address.apply(lambda ip: f"http://{ip}/"))
