#!/usr/bin/env bash
# Show RelayGuard's internals from a laptop, for the demo or Q&A. Read-only:
# nothing here changes the cluster, and nothing secret is printed.
#
#   deploy/k3s/show.sh oracle      # the Oracle's grades: loss, duplicates, order, latency, TTL
#   deploy/k3s/show.sh kafka       # which worker owns which partition, and the lag
#   deploy/k3s/show.sh toxiproxy   # the three fault-injection links and whether each is on
#   deploy/k3s/show.sh pods        # every pod and its state
#   deploy/k3s/show.sh deploy      # the cloud deployment: server, k3s, workloads, storage, HTTPS
#   deploy/k3s/show.sh all         # pods, toxiproxy, kafka and oracle together
#
# Runs over SSH, so it needs the same key and an allow-listed network as
# operator-console.sh. Use a second terminal: the operator-console one must stay open.
set -euo pipefail
KEY="${KEY:-$HOME/.ssh/relayguard-273.pem}"
HOST="${HOST:-ubuntu@77.113.109.110}"

remote() { ssh -i "$KEY" -o ConnectTimeout=10 "$HOST" "$1"; }
K="sudo k3s kubectl -n relayguard"
# The toxiproxy image has no shell tools, so its admin API is read from the oracle pod.
PY="$K exec deploy/oracle -- python -c"

show_oracle() {
  echo "== Oracle report (independent checker that plays the SMS/email provider)"
  remote "$PY \"import urllib.request;print(urllib.request.urlopen('http://localhost:8080/report?format=text').read().decode())\""
}

show_kafka() {
  echo "== Kafka: notifications.requested, 6 partitions shared by the 2 delivery workers"
  echo "   (CONSUMER-ID = which worker; LAG = messages waiting)"
  remote "$K exec sts/kafka -- /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group delivery-worker 2>/dev/null"
}

show_toxiproxy() {
  echo "== Toxiproxy: every worker -> provider call goes through one of these links"
  remote "$PY \"import urllib.request,json;[print('  %-14s %-8s %s -> %s' % (n, 'on' if p['enabled'] else 'CUT', p['listen'], p['upstream'])) for n,p in sorted(json.load(urllib.request.urlopen('http://toxiproxy:8474/proxies')).items())]\""
}

show_deploy() {
  echo "== Cloud deployment: one AWS EC2 server running k3s (lightweight Kubernetes)"
  remote 'K="sudo k3s kubectl"
    T=$(curl -s -m2 -X PUT http://169.254.169.254/latest/api/token -H "X-aws-ec2-metadata-token-ttl-seconds: 60")
    md() { curl -s -m2 -H "X-aws-ec2-metadata-token: $T" "http://169.254.169.254/latest/meta-data/$1"; }
    echo "   Server: AWS EC2 $(md instance-type), zone $(md placement/availability-zone), $(nproc) vCPU, $(free -m | awk "/Mem/{printf \"%.0f\", \$2/1024}") GB RAM"
    echo
    echo "-- Kubernetes node"
    $K get nodes -o custom-columns=NODE:.metadata.name,STATUS:.status.conditions[-1].type,K3S:.status.nodeInfo.kubeletVersion,OS:.status.nodeInfo.osImage
    echo
    echo "-- Workloads (Deployments are stateless; StatefulSets keep data on disk)"
    $K -n relayguard get deploy,sts -o custom-columns=KIND:.kind,NAME:.metadata.name,READY:.status.readyReplicas,WANTED:.spec.replicas
    echo
    echo "-- Persistent storage (survives pod restarts and server stop/start)"
    $K -n relayguard get pvc -o custom-columns=VOLUME:.metadata.name,SIZE:.spec.resources.requests.storage,STATUS:.status.phase
    echo
    echo "-- Public entry: Traefik ingress + Let'"'"'s Encrypt certificate"
    $K -n relayguard get ingress -o custom-columns=HOST:.spec.rules[0].host,CLASS:.spec.ingressClassName,TLS:.spec.tls[0].secretName
    $K -n relayguard get certificate -o custom-columns=CERTIFICATE:.metadata.name,VALID:.status.conditions[0].status,EXPIRES:.status.notAfter
    echo
    echo "-- Disruption budgets (keep at least one of each up during restarts)"
    $K -n relayguard get pdb -o custom-columns=NAME:.metadata.name,MIN-AVAILABLE:.spec.minAvailable
    echo
    echo "-- Load on the server right now"
    $K top node'
}

show_pods() {
  echo "== Pods"
  remote "$K get pods"
}

case "${1:-}" in
  oracle)    show_oracle ;;
  kafka)     show_kafka ;;
  toxiproxy) show_toxiproxy ;;
  pods)      show_pods ;;
  deploy)    show_deploy ;;
  all)       show_pods; echo; show_toxiproxy; echo; show_kafka; echo; show_oracle ;;
  *) sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
