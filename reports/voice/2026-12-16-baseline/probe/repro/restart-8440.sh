set -e

health_check() {
  curl -s --max-time 3 http://127.0.0.1:8440/health
}

echo "== pre-restart health =="
pre=$(health_check)
echo "$pre"
if ! echo "$pre" | python3 -c 'import json,sys; d=json.load(sys.stdin); q=d["queue"]; sys.exit(0 if q["depth"]==0 and q["active"]["task_id"] is None else 1)'; then
  echo "queue not idle; aborting restart"
  exit 3
fi

old=$(pgrep -f 'lab_tts_server_queue.py --port 8440' || true)
echo "old pids: $old"

tmux kill-session -t tts8440
sleep 1
for pid in $old; do
  if kill -0 "$pid" 2>/dev/null; then
    kill "$pid" 2>/dev/null || true
  fi
done
for i in $(seq 1 20); do
  alive=0
  for pid in $old; do
    if kill -0 "$pid" 2>/dev/null; then
      alive=1
    fi
  done
  if [ "$alive" = 0 ]; then
    break
  fi
  sleep 0.5
done
if [ "$alive" != 0 ]; then
  echo "old process still alive; aborting start"
  exit 4
fi

echo "== starting patched service =="
tmux new-session -d -s tts8440 'cd $HOME/psyche/index-tts && CUDA_VISIBLE_DEVICES=1 .venv/bin/python lab_tts_server_queue.py --port 8440 --warmup >> $HOME/psyche/lab_tts_server_8440.log 2>&1'

ok=0
for i in $(seq 1 90); do
  if h=$(health_check 2>/dev/null) && echo "$h" | grep -q '"ok":true' && echo "$h" | grep -q '"loaded":true'; then
    echo "health after poll $i: $h"
    ok=1
    break
  fi
  sleep 2
done
if [ "$ok" != 1 ]; then
  echo "health did not come up"
  tail -60 $HOME/psyche/lab_tts_server_8440.log || true
  exit 5
fi

echo "== post-restart =="
pgrep -af 'lab_tts_server_queue.py --port 8440' || true
sha256sum $HOME/psyche/index-tts/lab_tts_server_queue.py
health_check
echo
