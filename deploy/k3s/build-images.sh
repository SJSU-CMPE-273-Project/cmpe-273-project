#!/usr/bin/env bash
# Build RelayGuard's images ON THE SERVER and load them straight into k3s's
# containerd, so no registry or registry credentials are needed.
#
#   cd ~/relayguard && deploy/k3s/build-images.sh            # all images
#   deploy/k3s/build-images.sh ops-console oracle            # just some
#
# Needs Docker with buildx on the server (sudo apt-get install -y docker.io docker-buildx).
# Afterwards restart what changed, e.g.
#   kubectl -n relayguard rollout restart deploy/ops-console
set -euo pipefail
cd "$(dirname "$0")/../.."    # repo root

TAG="${TAG:-main}"

build() {
  local name="$1"; shift
  echo "==> relayguard/${name}:${TAG}"
  sudo docker build -t "relayguard/${name}:${TAG}" "$@"
  sudo docker save "relayguard/${name}:${TAG}" | sudo k3s ctr images import -
}


SELECTED="$*"
all=(ingest-bridge delivery-worker sms-adapter push-email-adapter oracle load-generator ops-console)
for img in "${all[@]}"; do
  if [ -n "$SELECTED" ] && [[ " ${SELECTED} " != *" ${img} "* ]]; then continue; fi
  case "$img" in
    ingest-bridge)      build ingest-bridge      -f services/ingest-bridge-go/Dockerfile . ;;
    delivery-worker)    build delivery-worker    -f services/delivery-worker-go/Dockerfile . ;;
    sms-adapter)        build sms-adapter        services/sms-adapter-ruby ;;
    push-email-adapter) build push-email-adapter services/push-email-adapter-node ;;
    oracle)             build oracle             harness/oracle ;;
    load-generator)     build load-generator     --build-context contracts=contracts harness/load-generator ;;
    ops-console)        build ops-console        --build-context prompts=agent/prompts services/ops-console-react ;;
  esac
done

echo "Images now in k3s:"
sudo k3s ctr images ls -q | grep "relayguard/" || true
