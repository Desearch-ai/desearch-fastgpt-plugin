Use the official FastGPT Plugin service at commit b067f3647afd860279e08187d0bf727ff7e3389b with MongoDB, Redis and S3-compatible storage. This is the service that installs `.pkg` files and runs tools in real local-pool child processes, including IPC, permission restrictions and server timeouts.

After `pnpm install --frozen-lockfile`, `pnpm run build`, `pnpm run check` and `pnpm run pack`, inject `FASTGPT_PLUGIN_URL`, `FASTGPT_PLUGIN_TOKEN`, and `DESEARCH_API_KEY` into the environment and run `node qa/host-smoke.mjs`. Keep the host on loopback for local testing. Do not use production. The test uploads and activates `desearchFastgptIntegration.pkg` from the plugin root, performs two live searches, and checks missing/invalid keys and invalid input. It writes a sanitized report to `QA_REPORT` or `host-smoke.json`. Set `QA_INVALID_API_KEY` to a unique invalid test value if you need to scan the host's retained files and logs for that value afterward. Otherwise the script generates an invalid test value for the run.

Node 26 hosts need the documented `POOL_SERVICE_POD_ALLOW_NET=true` setting for outbound network access; Node 22 Docker hosts use their standard permission configuration. No host source changes are required. This script verifies the plugin service runtime, not a full FastGPT Studio UI or workflow.

To reproduce the QA host locally, use the pinned source and dependencies below.

1. Clone `https://github.com/labring/fastgpt-plugin`, check out `b067f3647afd860279e08187d0bf727ff7e3389b`, and use its pinned pnpm 10.33.2. Run `pnpm install --frozen-lockfile --ignore-scripts`, `pnpm build:sdk-factory`, and `pnpm build:server`.
2. Start an isolated MongoDB 7 replica set on port 26350 and Redis 7 on port 26351. Initialize the replica set as `rs0`. Start S3-compatible storage on port 26352 with buckets `fastgpt-public` and `fastgpt-private`. The verified setup uses local `s3rver@3.7.1` for storage.
3. Set these environment variables before running `node apps/server/dist/main.js` from the upstream checkout:

```sh
export NODE_ENV=development PORT=26353
export AUTH_TOKEN='<local-QA-service-token>'
export MONGODB_URI='mongodb://127.0.0.1:26350/fastgpt?directConnection=true&replicaSet=rs0'
export REDIS_URL='redis://127.0.0.1:26351/0'
export LOCAL_FILE_BASE_PATH='<absolute-path-to-QA-runtime-directory>'
export STORAGE_ACCESS_KEY_ID='<QA-storage-access-key>'
export STORAGE_SECRET_ACCESS_KEY='<QA-storage-secret-key>'
export STORAGE_S3_ENDPOINT='http://127.0.0.1:26352'
export STORAGE_EXTERNAL_ENDPOINT='http://127.0.0.1:26352'
export POOL_SERVICE_POD_ALLOW_NET=true LOG_CONSOLE_LEVEL=error
```

4. Wait for unauthenticated `GET /health` (for this setup, `curl -fsS http://127.0.0.1:26353/health`) to return HTTP 200 with JSON `data.status` equal to `"ok"`; `data.timestamp` is also present. In this repository, supply the same token as `FASTGPT_PLUGIN_TOKEN`, set `FASTGPT_PLUGIN_URL=http://127.0.0.1:26353`, inject your own `DESEARCH_API_KEY`, and run the smoke script. The host-computed package etag ensures that a rerun activates changed content and does not silently test an older build. Negative cases use HTTP 200 error frames, as specified by the host stream protocol; they are not successful tool results.

The service binds according to upstream configuration; use an isolated local environment and do not expose its test ports publicly. Stop your QA services after testing. No deployment, marketplace upload, or upstream source modification is needed.
