#!/usr/bin/env bash
# Two official Fiber nodes on CKB testnet: "board" plays ApplyBond, "applicant" pays stakes.
#
#   fiber/testnet-nodes.sh setup   create each node's folder, key, password and config (never overwrites a key)
#   fiber/testnet-nodes.sh start   start both in the background
#   fiber/testnet-nodes.sh stop    stop both
#   fiber/testnet-nodes.sh status  version, peers and channels of each
#
# FIBER_DIR (default: ../fiber-testnet next to this repo) holds bin/ (the unpacked official fnn release) and one
# folder per node. It must stay outside the repo: it holds private keys.
set -euo pipefail

FIBER_DIR="${FIBER_DIR:-$(cd "$(dirname "$0")/../.." && pwd)/fiber-testnet}"
NODES=("board 8227 8228" "applicant 8237 8238")

rpc() { curl -s -X POST -H 'Content-Type: application/json' -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"$2\",\"params\":[${3:-}]}" "http://127.0.0.1:$1"; }

setup() {
  [ -x "$FIBER_DIR/bin/fnn" ] || { echo "Unpack the official fnn release into $FIBER_DIR/bin first (see the README, Fiber testnet nodes and checks)." >&2; exit 1; }
  for spec in "${NODES[@]}"; do
    read -r name rpc_port p2p_port <<<"$spec"
    dir="$FIBER_DIR/$name"
    mkdir -p "$dir/ckb" && chmod 700 "$dir" "$dir/ckb"
    if [ ! -f "$dir/ckb/key" ]; then
      openssl rand -hex 32 | tr -d '\n' >"$dir/ckb/key" && chmod 600 "$dir/ckb/key"
    fi
    if [ ! -f "$dir/.password" ]; then
      openssl rand -hex 24 >"$dir/.password" && chmod 600 "$dir/.password"
    fi
    # The official testnet config, with both ports kept on this machine. Fiber's docs warn never to expose the RPC.
    sed -e "s#listening_addr: \"/ip4/0.0.0.0/tcp/8228\"#listening_addr: \"/ip4/127.0.0.1/tcp/$p2p_port\"#" \
      -e "s#announce_listening_addr: true#announce_listening_addr: false#" \
      -e "s#listening_addr: \"127.0.0.1:8227\"#listening_addr: \"127.0.0.1:$rpc_port\"#" \
      "$FIBER_DIR/bin/config/testnet/config.yml" >"$dir/config.yml"
    echo "$name: RPC 127.0.0.1:$rpc_port, peers 127.0.0.1:$p2p_port"
  done
}

start() {
  for spec in "${NODES[@]}"; do
    read -r name _ _ <<<"$spec"
    dir="$FIBER_DIR/$name"
    FIBER_SECRET_KEY_PASSWORD="$(cat "$dir/.password")" RUST_LOG=info \
      nohup "$FIBER_DIR/bin/fnn" -c "$dir/config.yml" -d "$dir" >"$dir/fnn.log" 2>&1 &
    echo $! >"$dir/fnn.pid"
    echo "$name started (pid $!)"
  done
}

stop() {
  for spec in "${NODES[@]}"; do
    read -r name _ _ <<<"$spec"
    pid_file="$FIBER_DIR/$name/fnn.pid"
    if [ -f "$pid_file" ] && kill "$(cat "$pid_file")" 2>/dev/null; then echo "$name stopped"; fi
    rm -f "$pid_file"
  done
}

status() {
  for spec in "${NODES[@]}"; do
    read -r name rpc_port _ <<<"$spec"
    info=$(rpc "$rpc_port" node_info) || { echo "$name: not running"; continue; }
    echo "$name: $(echo "$info" | python3 -c "import sys,json; r=json.load(sys.stdin)['result']; print('Fiber', r['version'], '| peers', int(r['peers_count'],16), '| channels', int(r['channel_count'],16))")"
  done
}

case "${1:-}" in
  setup) setup ;;
  start) start ;;
  stop) stop ;;
  status) status ;;
  *) echo "Usage: $0 setup|start|stop|status" >&2; exit 1 ;;
esac
