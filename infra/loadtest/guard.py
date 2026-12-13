"""Stops the load test if the live site suffers. The cluster and the live site share one small
database, so one failed or slow reply from the live site is enough to stop."""

import time

MAX_SECONDS = 2.0


def verdict(status: int | None, seconds: float) -> str | None:
    """Why the test must stop, or None to carry on."""
    if status != 200:
        return f"the live site answered {status or 'nothing'}"
    if seconds > MAX_SECONDS:
        return f"the live site took {seconds:.1f} s"
    return None


def watch(get, stop, log, every: float = 5.0, sleep=time.sleep) -> None:
    """Call get() -> status every few seconds, log each reply, and call stop(reason) at the first
    bad one. No reply counts as a bad one."""
    log.write("time,status,seconds\n")
    while True:
        start = time.time()
        try:
            status = get()
        except OSError:  # every requests error is one
            status = None
        seconds = time.time() - start
        log.write(f"{int(start)},{status or 0},{seconds:.3f}\n")
        log.flush()
        reason = verdict(status, seconds)
        if reason:
            stop(reason)
            return
        sleep(every)
