#!/bin/bash
# Manage the browser game's dev servers for this checkout.
set -eu
cd -P -- "$(dirname -- "$0")"
log="$PWD/node_modules/.opensamurai.log"
launcher='^(/[^[:space:]]*/)?node[[:space:]]+--import[[:space:]]+tsx[[:space:]]+(\./)?scripts/dev\.ts([[:space:]]|$)'

is_here() {
  /usr/sbin/lsof -a -p "$1" -d cwd -Fn 2>/dev/null | grep -Fxq "n$PWD"
}

find_servers() {
  servers=()
  local processes pid command
  processes=$(/bin/ps -axww -o pid=,command=) || exit 1
  while read -r pid command; do
    if [[ "$command" =~ $launcher ]] && is_here "$pid"; then
      servers+=("$pid")
    fi
  done <<< "$processes"
}

server_port() {
  /usr/sbin/lsof -nP -a -p "$1" -iTCP -sTCP:LISTEN -Fn 2>/dev/null |
    awk '/^n/ {sub(/^.*:/, ""); print; exit}'
}

report() {
  local pid port
  if (( ! ${#servers[@]} )); then
    echo "OpenSamurai is stopped."
    return
  fi
  for pid in "${servers[@]}"; do
    port=$(server_port "$pid")
    if [[ -n "$port" ]]; then
      echo "OpenSamurai is running at http://localhost:$port/ (PID $pid)."
    else
      echo "OpenSamurai process $pid is not listening yet."
    fi
  done
}

usage() {
  echo "Usage: ./app.sh {start [--skirmish] [--no-sound] [dev options]|stop|status}" >&2
  exit 2
}

case "${1:-status}" in
  status) [[ $# -le 1 ]] || usage; find_servers; report ;;
  start)
    shift
    quiet=false
    skirmish=false
    open_game=true
    game_query='play&career&'
    dev_args=()
    while (( $# )); do
      case "$1" in
        --no-sound) quiet=true; shift; continue ;;
        --skirmish) skirmish=true; shift; continue ;;
        --no-open) open_game=false ;;
        --no-game) game_query='' ;;
        --game)
          game_query='play&career&'
          [[ "${2:-}" != none ]] || game_query='' ;;
      esac
      dev_args+=("$1")
      if [[ "$1" == --game || "$1" == --port ]] && (( $# > 1 )); then
        dev_args+=("$2")
        shift
      fi
      shift
    done

    report_start() {
      report
      if $quiet || $skirmish; then
        local port url
        port=$(server_port "${servers[0]}")
        [[ -n "$port" ]] || { echo "Try again once the server is listening." >&2; return 1; }
        if $skirmish; then
          url="http://localhost:$port/?skirmish"
          echo "Two-tab skirmish: $url"
        else
          url="http://localhost:$port/?${game_query}sound=N"
          echo "Sound off: $url"
        fi
        if $open_game; then open "$url"; fi
      fi
    }

    find_servers
    if (( ${#servers[@]} )); then report_start; exit 0; fi
    # Open the requested URL in report_start for both new and reused servers.
    if $quiet || $skirmish; then dev_args+=(--no-open); fi
    command -v node >/dev/null || { echo "Node.js is required." >&2; exit 1; }
    [[ -d node_modules/tsx && -d node_modules/vite ]] || { echo "Run npm ci first." >&2; exit 1; }
    pid=$(node -e '
      const fs = require("node:fs");
      const log = fs.openSync(process.argv[1], "w");
      const child = require("node:child_process").spawn(process.execPath,
        ["--import", "tsx", "scripts/dev.ts", ...process.argv.slice(2)],
        { detached: true, stdio: ["ignore", log, log] });
      fs.closeSync(log);
      child.once("error", error => { console.error(error.message); process.exitCode = 1; });
      child.once("spawn", () => { child.unref(); console.log(child.pid); });
    ' -- "$log" ${dev_args[@]+"${dev_args[@]}"})
    for ((i=0; i<100; i++)); do
      kill -0 "$pid" 2>/dev/null || break
      if [[ -n "$(server_port "$pid")" ]]; then
        servers=("$pid")
        report_start
        exit 0
      fi
      sleep 0.1
    done
    echo "Could not confirm startup. See $log" >&2
    tail -15 "$log" >&2
    exit 1 ;;
  stop)
    [[ $# -eq 1 ]] || usage
    find_servers
    for pid in ${servers[@]+"${servers[@]}"}; do
      command=$(/bin/ps -p "$pid" -ww -o command= 2>/dev/null) || continue
      if [[ "$command" =~ $launcher ]] && is_here "$pid"; then
        kill -TERM "$pid" 2>/dev/null || true
      fi
    done
    for ((i=0; i<50 && ${#servers[@]}; i++)); do
      sleep 0.1
      find_servers
    done
    report
    (( ${#servers[@]} == 0 )) ;;
  *) usage ;;
esac
