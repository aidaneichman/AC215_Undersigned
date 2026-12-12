"""Read-only load on Oversight, for the autoscaling demo. See docs/k8s.md."""

import os
import random

import gevent
import requests
from guard import watch
from locust import HttpUser, between, events, task
from paths import DOCKETS, QUERIES, REQUESTS

LIVE = os.environ.get("LIVE_URL", "https://undersigned.me/api/rules")  # reads the shared database
GUARD_LOG = os.environ.get("GUARD_LOG", "live.csv")


@events.test_start.add_listener
def guard_live_site(environment, **_):
    def stop(reason):
        print(f"STOPPED: {reason}")
        environment.process_exit_code = 2
        environment.runner.quit()

    def run():
        with open(GUARD_LOG, "w") as log:
            watch(lambda: requests.get(LIVE, timeout=3).status_code, stop, log)

    gevent.spawn(run)


class Reader(HttpUser):
    wait_time = between(0.5, 1.5)

    @task
    def read(self):
        _, name, path = random.choices(REQUESTS, weights=[w for w, _, _ in REQUESTS])[0]
        url = path.format(docket=random.choice(DOCKETS), q=random.choice(QUERIES))
        self.client.get(url, name=name)
