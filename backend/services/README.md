# Timed assessments and execution

Candidates get one attempt per assessment. Starting a test records a server-side deadline and snapshots its questions, languages, samples and hidden cases. The editor saves changes while connected; at the deadline the last successfully saved answers are submitted, even if the candidate has closed the page. Changes that did not reach the server cannot be recovered automatically. Submitting a question moves forward without revisiting it.

The API and one separate worker must both be running, with access to the same MongoDB database. Start Docker, then prepare the supported runtime images and start the worker from `backend`:

```powershell
docker pull node:22-alpine
docker pull python:3.13-alpine
docker pull eclipse-temurin:21-jdk-alpine
docker pull gcc:14
npm run worker
```

Keep the worker running alongside the API. Queued work survives restarts; a worker recovers interrupted jobs after their lease expires. Without a worker, tests and grading remain queued. Infrastructure errors are reported as errors or ungraded, not passing results. Run only one worker instance.

Solutions read standard input and write standard output. JavaScript, Python, Java, C17 and C++20 are supported; assessments cannot start if a question has no supported language. Recruiters can add up to 20 visible sample input/output examples to a challenge and separately configure hidden test cases. Both types are run when configured, but hidden inputs, outputs and program output are not exposed to candidates. Results show the total and the pass, wrong-answer, compile-error or runtime-error status of each case. Submissions without cases remain ungraded, and practice submissions are saved without execution.

The worker starts a fresh Docker container for each case with no network, a read-only filesystem, a non-root user, dropped capabilities, and CPU, memory, process and time limits. Candidate code never runs in the API process or directly on the host. Docker is not a complete security boundary for hostile code: use a dedicated isolated runner host or microVM in production, keep its Docker engine and images patched, and restrict access to its Docker daemon and database. Do not mount the Docker socket or host directories into candidate containers.
