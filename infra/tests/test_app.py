"""Runs the program against fake cloud calls: no login, nothing created."""

import pulumi
import pytest

IMAGE = "us-central1-docker.pkg.dev/p/r/outcome-graph@sha256:" + "0" * 64
made = {}


class Fakes(pulumi.runtime.Mocks):
    def new_resource(self, args):
        made[args.name] = (args.typ, args.inputs)
        email = f"{args.inputs.get('accountId')}@p.iam.gserviceaccount.com"
        extra = {"email": email, "uri": "https://example.run.app"}
        return f"{args.name}-id", {**args.inputs, **extra}

    def call(self, args):
        return {}


@pytest.fixture(scope="module", autouse=True)
def program():
    pulumi.runtime.set_mocks(Fakes(), project="undersigned", stack="dev")
    pulumi.runtime.set_all_config({"undersigned:image": IMAGE, "gcp:region": "us-central1"})

    @pulumi.runtime.test
    def run():
        import app

        return pulumi.Output.all(app.service.uri, app.runtime.email)

    run()


def container():
    return made["app"][1]["template"]["containers"][0]


def test_never_named_like_the_live_site():
    assert made["app"][1]["name"] == "outcome-graph-dev"


def test_runs_as_its_own_account_with_no_project_roles():
    assert (
        made["app"][1]["template"]["serviceAccount"]
        == "outcome-graph-dev@p.iam.gserviceaccount.com"
    )
    assert not [t for t, _ in made.values() if "projects/iAM" in t]


def test_costs_nothing_when_idle():
    scaling = made["app"][1]["template"]["scaling"]
    assert scaling.get("minInstanceCount", 0) == 0
    assert scaling["maxInstanceCount"] == 1


def test_holds_no_secrets_and_cannot_call_a_model():
    assert container()["envs"] == [{"name": "AGENT", "value": "0"}]


def test_image_is_pinned_by_digest():
    assert container()["image"] == IMAGE


def test_private_by_default():
    assert "public" not in made
