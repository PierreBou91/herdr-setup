#!/usr/bin/env bash
# Claude Code PreToolUse hook (matcher: ExitPlanMode).
# When an agent running inside Herdr presents a plan, save the plan to a file
# and open Herdr's `plan` view beside the agent's pane.
# Never blocks or changes the agent's flow: always exits 0, prints nothing.

[ -n "$HC_TERMINAL_ID" ] || exit 0
command -v herdr-app >/dev/null 2>&1 || exit 0
command -v jq >/dev/null 2>&1 || exit 0

# timeout where one exists (macOS has none built in; Homebrew's is gtimeout).
tmo() {
  local s=$1; shift
  if command -v timeout >/dev/null 2>&1; then timeout "$s" "$@"
  elif command -v gtimeout >/dev/null 2>&1; then gtimeout "$s" "$@"
  else "$@"; fi
}

dir="$HOME/.cache/herdr-plan"
mkdir -p "$dir" || exit 0
input=$(cat)
t="$HC_TERMINAL_ID"
printf '%s\n' "$input" > "$dir/$t.hook-input.json" 2>/dev/null

# The plan: inline in tool_input, else a plan file it points to.
plan=$(jq -r '.tool_input.plan // empty' <<<"$input" 2>/dev/null)
if [ -z "$plan" ]; then
  pf=$(jq -r '.tool_input.planFilePath // .tool_input.plan_file_path // empty' <<<"$input" 2>/dev/null)
  [ -n "$pf" ] && [ -f "$pf" ] && plan=$(cat "$pf")
fi
[ -n "$plan" ] || exit 0

file="$dir/$t.md"
tmp="$dir/.$t.md.tmp"
printf '%s\n' "$plan" > "$tmp" && mv -f "$tmp" "$file"
cwd=$(jq -r '.cwd // empty' <<<"$input" 2>/dev/null)

# The agent's pane; a terminal without one (a hidden sub-agent) gets no view.
ls_json=$(tmo 5 herdr-app ls 2>/dev/null) || exit 0
pane=$(jq -r --arg t "$t" '[.spaces[].tabs[].terminals[] | select(.terminal == $t) | .pane] | first // empty' <<<"$ls_json" 2>/dev/null)
[ -n "$pane" ] || exit 0

# A view already open for this terminal follows the file by itself. Open views
# record themselves in shared state and refresh the time every 5 minutes; an
# entry older than 12 minutes is a view that went away without saying so.
now_ms=$(( $(date +%s) * 1000 ))
seen=$(jq -r --arg t "$t" '.["plan.open"][$t].at // empty' "$HOME/.config/herdr-app/shared.json" 2>/dev/null)
if [ -n "$seen" ] && [ $(( now_ms - ${seen%.*} )) -lt 720000 ]; then exit 0; fi

args=$(jq -nc --arg pane "$pane" --arg file "$file" --arg t "$t" --arg cwd "$cwd" \
  '{direction: "right", pane: $pane, mod: "plan", props: {file: $file, terminal: $t, mode: "planmode", cwd: $cwd}}')
tmo 5 herdr-app do pane.split "$args" >/dev/null 2>&1
exit 0
