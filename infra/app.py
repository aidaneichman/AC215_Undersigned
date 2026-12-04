"""One copy of the Undersigned app on Cloud Run.

The stack name is part of every resource name, so the `dev` stack makes `outcome-graph-dev` and
cannot change the live site, which is `outcome-graph` and is deployed by outcome-graph/deploy.sh.

This copy has no database and no model key: search, the rule pages and the map work, sign-in and
Iris are off. That keeps it free when idle and means it holds no secrets.
"""

import pulumi
import pulumi_gcp as gcp

config = pulumi.Config()
stack = pulumi.get_stack()
name = f"outcome-graph-{stack}"
region = gcp.config.region or "us-central1"

# The app gets its own identity with no roles. The live site runs as the project's default service
# account, which can do far more than serve pages.
runtime = gcp.serviceaccount.Account(
    "runtime",
    account_id=name,
    display_name=f"Undersigned app ({stack})",
)

service = gcp.cloudrunv2.Service(
    "app",
    name=name,
    location=region,
    deletion_protection=False,  # so `pulumi destroy` can remove it
    template=gcp.cloudrunv2.ServiceTemplateArgs(
        service_account=runtime.email,
        timeout="300s",
        scaling=gcp.cloudrunv2.ServiceTemplateScalingArgs(
            min_instance_count=0,
            max_instance_count=config.get_int("maxInstances") or 1,
        ),
        containers=[
            gcp.cloudrunv2.ServiceTemplateContainerArgs(
                image=config.require("image"),  # by digest, so a deploy is always the same bytes
                resources=gcp.cloudrunv2.ServiceTemplateContainerResourcesArgs(
                    limits={"cpu": "1", "memory": "2Gi"},
                    cpu_idle=True,  # pay only while a request is running
                ),
                envs=[gcp.cloudrunv2.ServiceTemplateContainerEnvArgs(name="AGENT", value="0")],
            )
        ],
    ),
)

# Private unless the stack says otherwise: opening it to everyone takes a project role most of us
# do not have (run.services.setIamPolicy), and a dev copy does not need it.
if config.get_bool("public"):
    gcp.cloudrunv2.ServiceIamMember(
        "public",
        name=service.name,
        location=region,
        role="roles/run.invoker",
        member="allUsers",
    )

pulumi.export("url", service.uri)
pulumi.export("service_account", runtime.email)
