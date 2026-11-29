FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/* \
 && groupadd -g 10001 sampler && useradd -u 10001 -g 10001 -M sampler
WORKDIR /opt/sampler
COPY worker/sampling/ ./worker/sampling/
COPY docs/research/sources.json docs/research/benchmark-sources.json ./input/
RUN python3 -c "import json,pathlib; p=pathlib.Path('input'); [(p / out).write_text(json.dumps({'sources': [{k:s[k] for k in ('id','language','feed_url')} for s in json.loads((p / src).read_text())['sources']]})) for src,out in [('sources.json','candidates.json'),('benchmark-sources.json','benchmarks.json')]]" \
 && rm input/sources.json input/benchmark-sources.json
ENV SAMPLING_DATA=/data SAMPLING_CANDIDATES=/opt/sampler/input/candidates.json SAMPLING_BENCHMARKS=/opt/sampler/input/benchmarks.json
USER 10001:10001
CMD ["node", "worker/sampling/run.mjs", "watch"]
