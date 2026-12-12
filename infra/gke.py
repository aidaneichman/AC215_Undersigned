"""Oversight on a GKE Autopilot cluster.

What this makes, all named after the stack (the `dev` stack makes `undersigned-dev`):
- the Kubernetes Engine API, switched on (it is left on by `pulumi destroy`);
- an Autopilot cluster in us-central1;
- a namespace `oversight` with a Deployment (2 copies) and a Service;
- a reserved global IP and an Ingress on it, which is what HTTPS on undersigned.me needs later.

The image comes from the existing Artifact Registry repo `undersigned` and is set by digest in the
stack's config (`oversightImage`). infra/scripts/build-oversight.sh builds it.

The pods run as the Kubernetes service account `oversight/oversight`, which Workload Identity maps
to the Google service account `oversight-gke`. That account can reach Cloud SQL and read two
secrets, and nothing else. The roles were granted by the project Owner outside this program.

- The Cloud SQL Auth Proxy runs next to the app as a native sidecar and puts the database socket in
  /cloudsql, the same path Cloud Run uses, so the secret's DATABASE_URL works unchanged.
- The Secret Manager add-on mounts `oversight-database-url` and `anthropic-api-key` as files. The
  container's command reads them into DATABASE_URL and ANTHROPIC_API_KEY, so the values are never
  in Pulumi's config or state, or in a Kubernetes Secret.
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
HEALTH = "/api/health"  # {"ok": true, "accounts": true, "agent": true, "rules": 3}
PROJECT = gcp.config.project or "ac215-undersigned"
GSA = f"oversight-gke@{PROJECT}.iam.gserviceaccount.com"
SQL_INSTANCE = f"{PROJECT}:us-central1:oversight-db"
PROXY_IMAGE = "gcr.io/cloud-sql-connectors/cloud-sql-proxy:2.28.2"
SECRETS = {"database-url": "oversight-database-url", "anthropic-api-key": "anthropic-api-key"}
SECRETS_DIR = "/var/secrets"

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
    # Autopilot always has Workload Identity; the pool is <project>.svc.id.goog
    secret_manager_config=gcp.container.ClusterSecretManagerConfigArgs(enabled=True),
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

# The name and namespace are fixed: the Owner granted roles/iam.workloadIdentityUser on the Google
# service account to serviceAccount:<project>.svc.id.goog[oversight/oversight].
ksa = k8s.core.v1.ServiceAccount(
    "oversight",
    metadata={
        "name": APP,
        "namespace": namespace.metadata.name,
        "annotations": {"iam.gke.io/gcp-service-account": GSA},
    },
    opts=on_cluster,
)

secret_class = k8s.apiextensions.CustomResource(
    "oversight-secrets",
    api_version="secrets-store.csi.x-k8s.io/v1",
    kind="SecretProviderClass",
    metadata={"name": "oversight-secrets", "namespace": namespace.metadata.name},
    spec={
        "provider": "gke",
        "parameters": {
            "secrets": "\n".join(
                f'- resourceName: "projects/{PROJECT}/secrets/{secret}/versions/latest"\n'
                f'  path: "{path}"'
                for path, secret in SECRETS.items()
            )
        },
    },
    opts=pulumi.ResourceOptions(provider=k8s_provider, depends_on=[cluster]),
)

# Settings the live Cloud Run service has, minus the secrets. The browser sign-in key is public by
# design; it is stored encrypted in the stack config so it is not committed in plain text, and
# unsecreted here so `pulumi preview` can show the rest of the container.
env = {
    "PORT": str(PORT),
    "AGENT": "1",
    "LLM_BACKEND": "anthropic",
    "GOOGLE_CLOUD_PROJECT": PROJECT,
    "VERTEX_REGION": "global",
    "CLAUDE_MODEL": "claude-sonnet-5-5",
    "TTS_VOICE": "en-US-Chirp3-HD-Aoede",
    "FIREBASE_PROJECT": PROJECT,
    "FIREBASE_AUTH_DOMAIN": f"{PROJECT}.firebaseapp.com",
    "ADMIN_EMAILS": config.get("adminEmails") or "",
}
web_key = pulumi.Output.unsecret(config.require_secret("firebaseWebKey"))
# The app reads secrets from the environment, so the command copies the mounted files there first.
start = (
    f'export DATABASE_URL="$(cat {SECRETS_DIR}/database-url)" '
    f'ANTHROPIC_API_KEY="$(cat {SECRETS_DIR}/anthropic-api-key)" && '
    f"exec uvicorn server:app --app-dir src --host 0.0.0.0 --port {PORT}"
)

# Autoscaling on the app container's CPU. The pod's total includes the proxy sidecar, so the target is
# set on the `oversight` container alone. The ceiling is kept low because every pod holds at least
# one connection to the live db-f1-micro Cloud SQL instance, which allows about 25.
autoscale = config.get_bool("autoscale") is not False
min_replicas = config.get_int("minReplicas") or 2
max_replicas = config.get_int("maxReplicas") or 6
cpu_target = config.get_int("cpuTarget") or 60

deployment = k8s.apps.v1.Deployment(
    "oversight",
    metadata={"name": APP, "namespace": namespace.metadata.name, "labels": labels},
    spec={
        # With the autoscaler on, the HPA owns the replica count and Pulumi leaves it alone.
        **({} if autoscale else {"replicas": config.get_int("replicas") or 2}),
        "selector": {"match_labels": labels},
        "template": {
            "metadata": {"labels": labels},
            "spec": {
                "service_account_name": ksa.metadata.name,
                # A native sidecar: it starts before the app, and the app starts only once the
                # proxy says it is ready, so the schema check at startup finds the database.
                "init_containers": [{
                    "name": "cloud-sql-proxy",
                    "image": PROXY_IMAGE,
                    "restart_policy": "Always",
                    "args": ["--unix-socket=/cloudsql", "--structured-logs", "--health-check",
                             "--http-address=0.0.0.0", "--http-port=9090", SQL_INSTANCE],
                    "security_context": {"run_as_non_root": True},
                    "volume_mounts": [{"name": "cloudsql", "mount_path": "/cloudsql"}],
                    "startup_probe": {"http_get": {"path": "/startup", "port": 9090},
                                      "period_seconds": 2, "failure_threshold": 30},
                    "liveness_probe": {"http_get": {"path": "/liveness", "port": 9090},
                                       "period_seconds": 30},
                    "resources": {"requests": {"cpu": "100m", "memory": "256Mi"}},
                }],
                "containers": [{
                    "name": APP,
                    "image": config.require("oversightImage"),  # by digest
                    "command": ["sh", "-c", start],
                    "ports": [{"container_port": PORT}],
                    "env": [{"name": k, "value": v} for k, v in env.items()]
                    + [{"name": "FIREBASE_API_KEY", "value": web_key}],
                    # Autopilot sets limits equal to requests. Cloud Run gives the app 1 CPU and
                    # 2 GiB; half a CPU is enough for page loads and keeps two copies cheap.
                    "resources": {"requests": {"cpu": "500m", "memory": "2Gi",
                                               "ephemeral-storage": "1Gi"}},
                    "volume_mounts": [
                        {"name": "cloudsql", "mount_path": "/cloudsql"},
                        {"name": "secrets", "mount_path": SECRETS_DIR, "read_only": True},
                    ],
                    # loading the embedding model and the rules takes a while on a cold start
                    "startup_probe": {**probe, "period_seconds": 5, "failure_threshold": 36},
                    "readiness_probe": {**probe, "period_seconds": 10},
                    "liveness_probe": {**probe, "period_seconds": 20, "failure_threshold": 3},
                }],
                "volumes": [
                    {"name": "cloudsql", "empty_dir": {}},
                    {"name": "secrets", "csi": {
                        "driver": "secrets-store-gke.csi.k8s.io", "read_only": True,
                        "volume_attributes": {"secretProviderClass": "oversight-secrets"},
                    }},
                ],
            },
        },
    },
    opts=pulumi.ResourceOptions(provider=k8s_provider, depends_on=[secret_class]),
)  # fmt: skip

if autoscale:
    hpa = k8s.autoscaling.v2.HorizontalPodAutoscaler(
        "oversight",
        metadata={"name": APP, "namespace": namespace.metadata.name},
        spec={
            "scale_target_ref": {"api_version": "apps/v1", "kind": "Deployment", "name": APP},
            "min_replicas": min_replicas,
            "max_replicas": max_replicas,
            "metrics": [{
                "type": "ContainerResource",
                "container_resource": {
                    "name": "cpu",
                    "container": APP,
                    "target": {"type": "Utilization", "average_utilization": cpu_target},
                },
            }],
            # Scale up fast for the demo; scale down after 2 quiet minutes instead of the default 5.
            "behavior": {
                "scale_up": {"stabilization_window_seconds": 0,
                             "policies": [{"type": "Pods", "value": 2, "period_seconds": 30}]},
                "scale_down": {"stabilization_window_seconds": 120,
                               "policies": [{"type": "Pods", "value": 2, "period_seconds": 60}]},
            },
        },
        opts=pulumi.ResourceOptions(provider=k8s_provider, depends_on=[deployment]),
    )  # fmt: skip

# Iris streams answers for longer than the load balancer's 30 second default. Cloud Run allows 300.
backend_config = k8s.apiextensions.CustomResource(
    "oversight-backend",
    api_version="cloud.google.com/v1",
    kind="BackendConfig",
    metadata={"name": APP, "namespace": namespace.metadata.name},
    spec={
        "timeoutSec": 300,
        "healthCheck": {"type": "HTTP", "requestPath": HEALTH, "port": PORT},
    },
    opts=on_cluster,
)

service = k8s.core.v1.Service(
    "oversight",
    metadata={
        "name": APP,
        "namespace": namespace.metadata.name,
        # container-native load balancing: the load balancer sends traffic straight to the pods
        "annotations": {
            "cloud.google.com/neg": '{"ingress": true}',
            "cloud.google.com/backend-config": json.dumps({"default": APP}),
        },
    },
    spec={"type": "ClusterIP", "selector": labels, "ports": [{"port": 80, "target_port": PORT}]},
    opts=pulumi.ResourceOptions(provider=k8s_provider, depends_on=[backend_config]),
)

# A reserved global IP, so the address stays the same when the Ingress is recreated and a DNS
# record and a Google-managed certificate can point at it.
address = gcp.compute.GlobalAddress("oversight-ip", name=f"oversight-{stack}")

# HTTPS on a hostname. Google issues the certificate only once the hostname's DNS A record points
# at the reserved IP (a Cloudflare record set to "DNS only"); until then it stays Provisioning.
hostname = config.get("hostname") or "k8s.undersigned.me"
certificate = k8s.apiextensions.CustomResource(
    "oversight-cert",
    api_version="networking.gke.io/v1",
    kind="ManagedCertificate",
    metadata={"name": "oversight-cert", "namespace": namespace.metadata.name},
    spec={"domains": [hostname]},
    opts=on_cluster,
)

# Sending http:// to https:// is off until the certificate is Active, because before that the
# redirect would leave the site reachable on neither. The load balancer's health checks go to the
# pods directly, so the redirect does not affect them.
redirect = config.get_bool("redirectToHttps") or False
frontend_config = k8s.apiextensions.CustomResource(
    "oversight-frontend",
    api_version="networking.gke.io/v1beta1",
    kind="FrontendConfig",
    metadata={"name": APP, "namespace": namespace.metadata.name},
    spec={
        "redirectToHttps": {"enabled": redirect, "responseCodeName": "MOVED_PERMANENTLY_DEFAULT"}
    },
    opts=on_cluster,
)

ingress = k8s.networking.v1.Ingress(
    "oversight",
    metadata={
        "name": APP,
        "namespace": namespace.metadata.name,
        "annotations": {
            "kubernetes.io/ingress.class": "gce",
            "kubernetes.io/ingress.global-static-ip-name": address.name,
            "networking.gke.io/managed-certificates": "oversight-cert",
            "networking.gke.io/v1beta1.FrontendConfig": APP,
        },
    },
    spec={"default_backend": {"service": {"name": service.metadata.name, "port": {"number": 80}}}},
    opts=pulumi.ResourceOptions(
        provider=k8s_provider, depends_on=[deployment, certificate, frontend_config]
    ),
)

pulumi.export("cluster", cluster.name)
pulumi.export("oversight_ip", address.address)
pulumi.export("oversight_url", address.address.apply(lambda ip: f"http://{ip}/"))
pulumi.export("oversight_https_url", f"https://{hostname}/")
