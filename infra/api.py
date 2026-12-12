"""api-service on the same cluster, reachable only inside it.

It runs the image that Cloud Run's `undersigned-api` runs (built by api-service/cloudrun/deploy.sh).
That image already holds the ChromaDB rule index, the linker model and the passages, so there is
no separate ChromaDB server and no bucket access at run time. It needs no secrets and no Google
identity. The Cloud Run service is not touched.

Inside the cluster it answers at http://api-service.api-service.svc.cluster.local/ (port 80), so
Oversight can call it without an ID token or an IAM grant.
"""

import pulumi
import pulumi_kubernetes as k8s

from gke import k8s_provider

config = pulumi.Config()
NAME = "api-service"
PORT = 8080
labels = {"app": NAME}
on_cluster = pulumi.ResourceOptions(provider=k8s_provider)
image = config.get("apiImage")  # by digest; unset means api-service is not on the cluster

if image:
    namespace = k8s.core.v1.Namespace(NAME, metadata={"name": NAME}, opts=on_cluster)
    probe = {"http_get": {"path": "/health", "port": PORT}}
    deployment = k8s.apps.v1.Deployment(
        NAME,
        metadata={"name": NAME, "namespace": namespace.metadata.name, "labels": labels},
        spec={
            "replicas": config.get_int("apiReplicas") or 1,
            "selector": {"match_labels": labels},
            "template": {
                "metadata": {"labels": labels},
                "spec": {
                    "automount_service_account_token": False,  # it calls nothing in the cluster
                    "containers": [{
                        "name": NAME,
                        "image": image,
                        "env": [{"name": "PORT", "value": str(PORT)}],
                        "ports": [{"container_port": PORT}],
                        # Cloud Run gives it 2 CPUs and 4 GiB. The index and the linker need the
                        # memory; one CPU is enough for the few calls Oversight makes.
                        "resources": {"requests": {"cpu": "1", "memory": "4Gi",
                                                   "ephemeral-storage": "1Gi"}},
                        "startup_probe": {**probe, "period_seconds": 5, "failure_threshold": 60},
                        "readiness_probe": {**probe, "period_seconds": 10},
                        "liveness_probe": {**probe, "period_seconds": 30, "failure_threshold": 3},
                    }],
                },
            },
        },
        opts=on_cluster,
    )  # fmt: skip
    service = k8s.core.v1.Service(
        NAME,
        metadata={"name": NAME, "namespace": namespace.metadata.name},
        spec={
            "type": "ClusterIP",
            "selector": labels,
            "ports": [{"port": 80, "target_port": PORT}],
        },
        opts=on_cluster,
    )
    pulumi.export("api_service_url", f"http://{NAME}.{NAME}.svc.cluster.local/")
