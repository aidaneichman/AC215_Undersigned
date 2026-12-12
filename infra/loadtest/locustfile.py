"""Read-only load on Oversight, for the autoscaling demo. See docs/k8s.md."""

import random

from locust import HttpUser, between, task
from paths import DOCKETS, QUERIES, REQUESTS


class Reader(HttpUser):
    wait_time = between(0.5, 1.5)

    @task
    def read(self):
        _, name, path = random.choices(REQUESTS, weights=[w for w, _, _ in REQUESTS])[0]
        url = path.format(docket=random.choice(DOCKETS), q=random.choice(QUERIES))
        self.client.get(url, name=name, headers={"Accept-Encoding": "gzip"})
