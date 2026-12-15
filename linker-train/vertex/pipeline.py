"""Vertex AI pipeline: train the linker, score it against every saved method, and promote it to the
serving folder only if it passes the gate (beats hybrid search on the frozen test set and is no
worse than the model now served). The train step uses the served recipe, `in-pre`: every docket's
training comments plus each rule's preamble paragraphs from gs://BUCKET/linking-extra.

    uv run --group pipeline python vertex/pipeline.py --image IMAGE_URI            # compile and run
    uv run --group pipeline python vertex/pipeline.py --image IMAGE_URI --compile-only
    uv run --group pipeline python vertex/pipeline.py --image IMAGE_URI --name RUN --wait  # wait for the gate

The gate step's `promotion.json` records the commit, the linking set's DVC hashes (read from
data/linking.dvc and data/linking-extra.dvc) and what started the run (`--trigger`, the GitHub
Actions run URL when .github/workflows/retrain.yml starts it).

Every step runs the linker-train image, the same one `vertex/submit.sh` trains with, and reads and
writes the bucket through Vertex's /gcs/ mount. The served model is gs://BUCKET/serving/linker/;
`api-service/cloudrun/deploy.sh` builds the API from it.
"""

import argparse
import os
import re
import time
from pathlib import Path

from kfp import compiler, dsl

PROJECT = os.environ.get("GCP_PROJECT", "ac215-undersigned")
REGION = os.environ.get("REGION", "us-central1")
BUCKET = os.environ.get("BUCKET", "ac215-undersigned-data")
IMAGE = "linker-train"  # replaced by --image before compiling
REPO = Path(__file__).resolve().parents[2]


def data_version(repo: Path = REPO) -> str:
    """The linking set's version: the md5 of each DVC pointer the train step reads."""
    parts = []
    for name in ("linking", "linking-extra"):
        pointer = repo / "data" / f"{name}.dvc"
        if pointer.exists():
            m = re.search(r"md5: (\w+)", pointer.read_text())
            parts.append(f"{name} {m.group(1) if m else '?'}")
    return ", ".join(parts)


def build(image: str, gpu: bool):
    data = f"gs://{BUCKET}/linking"
    extras = f"gs://{BUCKET}/linking-extra"
    runs = f"/gcs/{BUCKET}/linker-runs"

    @dsl.container_component
    def train(run_name: str, epochs: int, wandb_key: str, commit: str):
        return dsl.ContainerSpec(
            image=image,
            command=["sh", "-c"],
            args=[
                f'WANDB_API_KEY="$2" GIT_COMMIT="$3" python src/main.py --data {data} train --mode in '
                f"--extras {extras} --set preamble_queries=true "
                f'--out {runs}/"$0" --name "$0" --set epochs="$1" --tag pipeline',
                run_name,
                epochs,
                wandb_key,
                commit,
            ],
        )

    @dsl.container_component
    def report(run_name: str):
        return dsl.ContainerSpec(
            image=image,
            command=["sh", "-c"],
            args=[
                f'python src/main.py --data {data} report --runs {runs}/"$0" --out {runs}/"$0"/report',
                run_name,
            ],
        )

    @dsl.container_component
    def promote(run_name: str, commit: str, data_version: str, trigger: str):
        return dsl.ContainerSpec(
            image=image,
            command=["sh", "-c"],
            args=[
                f'GIT_COMMIT="$1" DATA_VERSION="$2" TRIGGER="$3" python src/main.py --data {data} '
                f'promote --run {runs}/"$0" --serve /gcs/{BUCKET}/serving/linker',
                run_name,
                commit,
                data_version,
                trigger,
            ],
        )

    @dsl.pipeline(name="undersigned-linker", description="Train, score and gate the section linker")
    def pipeline(
        run_name: str,
        epochs: int = 4,
        wandb_key: str = "",
        commit: str = "",
        data_version: str = "",
        trigger: str = "",
    ):
        t = train(run_name=run_name, epochs=epochs, wandb_key=wandb_key, commit=commit)
        t.set_display_name("train").set_cpu_limit("16").set_memory_limit("60G")
        if gpu:
            t.set_accelerator_type("NVIDIA_TESLA_T4").set_accelerator_limit(1)
        r = report(run_name=run_name).after(t)
        r.set_display_name("evaluate").set_cpu_limit("4").set_memory_limit("16G")
        p = promote(run_name=run_name, commit=commit, data_version=data_version, trigger=trigger).after(r)
        p.set_display_name("gate and promote").set_cpu_limit("4").set_memory_limit("16G")

    return pipeline


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--image", required=True, help="linker-train image in Artifact Registry")
    ap.add_argument("--epochs", type=int, default=4)
    ap.add_argument("--gpu", action="store_true", help="train on a T4 (needs GPU quota)")
    ap.add_argument("--compile-only", action="store_true")
    ap.add_argument("--out", default="vertex/pipeline.json")
    ap.add_argument("--name", help="run name, default linker-MMDD-HHMM")
    ap.add_argument("--trigger", default=os.environ.get("TRIGGER", "manual"), help="what started the run")
    ap.add_argument("--wait", action="store_true", help="wait for the run, then print the gate decision")
    args = ap.parse_args()
    compiler.Compiler().compile(build(args.image, args.gpu), args.out)
    print("compiled", args.out)
    if args.compile_only:
        return
    from google.cloud import aiplatform

    aiplatform.init(project=PROJECT, location=REGION, staging_bucket=f"gs://{BUCKET}/pipeline-root")
    name = args.name or f"linker-{time.strftime('%m%d-%H%M')}"
    job = aiplatform.PipelineJob(
        display_name=name,
        template_path=args.out,
        pipeline_root=f"gs://{BUCKET}/pipeline-root",
        parameter_values={
            "run_name": name,
            "epochs": args.epochs,
            "wandb_key": os.environ.get("WANDB_API_KEY", ""),
            "commit": args.image.rsplit(":", 1)[-1],  # build.sh tags the image with the commit
            "data_version": data_version(),
            "trigger": args.trigger,
        },
        enable_caching=False,
    )
    job.submit()
    print("submitted", job.resource_name)
    print(f"https://console.cloud.google.com/vertex-ai/pipelines/runs?project={PROJECT}")
    print(f"gate decision: gs://{BUCKET}/linker-runs/{name}/promotion.json")
    if args.wait:
        job.wait()


if __name__ == "__main__":
    main()
