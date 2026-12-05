# lib/agents.sh: what differs between coding agents, in one place.
#
# Sourced by the herdr-* scripts, which ask in neutral terms ("start this
# agent as a council seat", "resume session X", "which session runs in this
# process?") and never name a program themselves. One section per agent; to
# add one (gemini, pi...), add its section and its name to AGENTS.
# Bash 3.2 and BSD tools. Functions print to stdout and return non-zero when
# they can't answer.

AGENTS="claude codex"

# --- Naming -----------------------------------------------------------------

agent_app() {   # agent_app <agent>: the name Herdr shows for it (hc ls .agent)
  case "$1" in claude) echo claude-code ;; codex) echo codex ;; *) return 1 ;; esac
}
agent_of_app() {   # agent_of_app <Herdr app name>
  case "$1" in claude-code) echo claude ;; codex) echo codex ;; *) return 1 ;; esac
}
agent_of_argv0() {   # agent_of_argv0 <argv[0] of a running program>
  case "$(basename -- "${1:-}")" in claude) echo claude ;; codex) echo codex ;; *) return 1 ;; esac
}
agent_label() {   # agent_label <agent>: for messages
  case "$1" in claude) echo "Claude Code" ;; codex) echo Codex ;; *) echo "$1" ;; esac
}
agent_bin() {   # agent_bin <agent>: path of its program
  case "$1" in claude|codex) command -v "$1" ;; *) return 1 ;; esac
}
# agent_cmd <agent>: one argument per line, the command that runs its program
# in a Herdr terminal, whose PATH may lack this shell's (nvm...): Codex from
# npm is a node script, so its folder (with node) goes first on PATH.
agent_cmd() {
  local bin; bin=$(agent_bin "$1") || return 1
  case "$1" in
    codex) case "$(head -c 64 "$bin" 2>/dev/null)" in
             '#!'*node*) printf '%s\n' env "PATH=$(dirname -- "$bin"):$PATH" "$bin" ;;
             *) printf '%s\n' "$bin" ;;
           esac ;;
    *) printf '%s\n' "$bin" ;;
  esac
}

# --- Starting a council seat or auditor -------------------------------------
# agent_seat_argv <agent> <model> <effort> <writable dir> [may_send]
# One argument per line; the task prompt goes after them. The seat may read
# anything, write only in <writable dir>, and never asks for approval.
# may_send=1: it may also run `hc send` (Codex: hc always works, see codex below).
agent_seat_argv() {
  local a=$1 model=$2 effort=$3 dir=$4 send=${5:-0} bin
  bin=$(agent_bin "$a") || { echo "agent_seat_argv: $a isn't on PATH" >&2; return 1; }
  case "$a" in
    claude)
      local extra=""; [ "$send" = 1 ] && extra=" Bash(hc send:*)"
      printf '%s\n' "$bin" --model "$model" --effort "$effort" --permission-mode dontAsk \
        --allowedTools "Read Glob Grep WebSearch WebFetch Write(/$dir/**) Edit(/$dir/**)$extra" -- ;;
    codex)
      # workspace-write with <dir> as the working root: writes only there (and
      # temp dirs); the sandbox's network access (~/.codex/config.toml) lets hc
      # reach Herdr. A Claude model name means "Codex's default model".
      agent_cmd codex; printf '%s\n' --no-daemon -a never -s workspace-write -C "$dir"
      case "$model" in ''|opus|sonnet|haiku|claude-*|null) ;; *) printf '%s\n' -m "$model" ;; esac
      case "$effort" in
        max) printf '%s\n' -c model_reasoning_effort=xhigh ;;
        minimal|low|medium|high|xhigh) printf '%s\n' -c "model_reasoning_effort=$effort" ;;
      esac
      printf '%s\n' -- ;;
    *) echo "agent_seat_argv: unknown agent '$a' (known: $AGENTS)" >&2; return 1 ;;
  esac
}

# --- Resuming a conversation ------------------------------------------------

# agent_keep_flags <agent> <argv[1:]...>: the flags worth keeping when the same
# conversation is resumed (model, permissions...), shell-quoted; a first prompt
# and a previous resume are dropped.
agent_keep_flags() {
  local a=$1; shift
  local out=() x
  case "$a" in
    claude)
      while [ $# -gt 0 ]; do
        x=$1; shift
        case "$x" in
          --model|--permission-mode|--effort|--agent|--settings|--add-dir|--mcp-config|--fallback-model)
            if [ $# -gt 0 ]; then out+=("$x" "$1"); shift; fi ;;
          --model=*|--permission-mode=*|--effort=*|--agent=*|--settings=*|--add-dir=*|--mcp-config=*|--fallback-model=*|\
          --dangerously-skip-permissions|--verbose|--ide|--chrome|--no-chrome)
            out+=("$x") ;;
          --resume|-r)
            if [ $# -gt 0 ] && [[ "$1" != -* ]]; then shift; fi ;;
        esac
      done ;;
    codex)
      while [ $# -gt 0 ]; do
        x=$1; shift
        case "$x" in
          -m|--model|-p|--profile|-c|--config|-s|--sandbox|-a|--ask-for-approval|--add-dir|--enable|--disable|-C|--cd)
            if [ $# -gt 0 ]; then out+=("$x" "$1"); shift; fi ;;
          --model=*|--profile=*|--config=*|--sandbox=*|--ask-for-approval=*|--add-dir=*|--enable=*|--disable=*|--cd=*|\
          --approve-for-me|--search|--dangerously-bypass-approvals-and-sandbox)
            out+=("$x") ;;
          resume|fork)   # subcommand and its session id
            if [ $# -gt 0 ] && [[ "$1" != -* ]]; then shift; fi ;;
        esac
      done ;;
  esac
  if [ ${#out[@]} -gt 0 ]; then printf '%q ' "${out[@]}"; fi
}

# agent_resume_line <agent> <session id> [kept flags]: the command to type.
agent_resume_line() {
  local a=$1 sid=$2 flags=${3:-}; flags=${flags% }
  case "$a" in
    claude) printf 'claude --resume %s%s' "$sid" "${flags:+ $flags}" ;;
    codex)  printf 'codex resume --no-daemon %s%s' "${flags:+$flags }" "$sid" ;;
    *) return 1 ;;
  esac
}

# agent_resume_argv <agent> <session id>: one argument per line, the command
# that resumes that conversation in a new Herdr terminal (started in the
# conversation's own folder: Claude Code finds sessions per folder).
agent_resume_argv() {
  local a=$1 sid=$2
  [ -n "$sid" ] || { echo "agent_resume_argv: no session id" >&2; return 1; }
  case "$a" in
    claude) agent_cmd claude || return 1; printf '%s\n' --resume "$sid" ;;
    codex)  agent_cmd codex || return 1; printf '%s\n' resume --no-daemon "$sid" ;;
    *) echo "agent_resume_argv: unknown agent '$a' (known: $AGENTS)" >&2; return 1 ;;
  esac
}

# --- Where an agent runs ----------------------------------------------------
# A terminal on another Herdr machine is addressed <machine>/<id>: its process
# and its files are there, so the lookups below run there (hc exec --on).

agent_machine_of() {   # agent_machine_of <terminal address>: "" for this machine
  case "$1" in */*) printf '%s\n' "${1%%/*}" ;; *) echo "" ;; esac
}
agent_sh() {   # agent_sh <machine or ""> <shell snippet>
  if [ -z "$1" ]; then bash -c "$2"; else hc exec --on "$1" "$2"; fi
}
agent_alive() {   # agent_alive <pid> [machine]: true while that process exists
  [[ "$1" =~ ^[0-9]+$ ]] || return 1
  agent_sh "${2:-}" "kill -0 $1" >/dev/null 2>&1
}
# Claude Code's record of the session running as <pid>.
claude_session_json() {   # claude_session_json <pid> [machine]
  [[ "$1" =~ ^[0-9]+$ ]] || return 1
  agent_sh "${2:-}" "cat \"\$HOME/.claude/sessions/$1.json\"" 2>/dev/null
}

# agent_session_of_pid <agent> <pid> [machine]: the session id of the agent running as <pid>.
agent_session_of_pid() {
  local a=$1 pid=$2 m=${3:-} f
  [[ "$pid" =~ ^[0-9]+$ ]] || return 1
  case "$a" in
    claude) claude_session_json "$pid" "$m" | jq -re '.sessionId // empty' 2>/dev/null ;;
    codex)
      # The session file it holds open (Linux /proc, else lsof); its first
      # record names the session.
      f=$(agent_sh "$m" "if [ -d /proc/$pid/fd ]; then ls -l /proc/$pid/fd; else lsof -p $pid -Fn; fi" 2>/dev/null \
        | grep -o '/[^ ]*/sessions/[^ ]*rollout-[^ ]*\.jsonl' | head -n 1)
      [[ "$f" =~ ^/[A-Za-z0-9._/-]+$ ]] || return 1
      agent_sh "$m" "head -n 1 '$f'" 2>/dev/null | jq -re 'select(.type == "session_meta") | .payload.id // empty' ;;
    *) return 1 ;;
  esac
}

# agent_cwd_of_pid <agent> <pid> [machine]: the folder its session runs in, if it records one.
agent_cwd_of_pid() {
  case "$1" in
    claude) claude_session_json "$2" "${3:-}" | jq -re '.cwd // empty' 2>/dev/null ;;
    *) return 1 ;;
  esac
}

# agent_busy <agent> <pid> [machine]: true when the agent says it's working (beyond Herdr's status).
agent_busy() {
  case "$1" in
    claude) [ "$(claude_session_json "$2" "${3:-}" | jq -r '.status // empty' 2>/dev/null)" = busy ] ;;
    *) return 1 ;;
  esac
}

# agent_input_empty <agent> <screen text>: true when nothing is typed in its
# prompt, so an exit loses no draft. Unknown → false (never risk a draft).
agent_input_empty() {
  local prompt
  case "$1" in
    claude)
      # The input line is the last line starting with ❯; Claude pads it with a
      # non-breaking space and may show a "Try ..." placeholder.
      prompt=$(grep -E '^❯' <<<"$2" | tail -n 1)
      prompt=${prompt//$'\xc2\xa0'/ }
      prompt=$(sed -E 's/^❯[[:space:]]*//; s/[[:space:]]+$//' <<<"$prompt")
      [ -z "$prompt" ] || [[ "$prompt" =~ ^Try\ \" ]] ;;
    codex)
      # The input line starts with ›; when empty it shows one of Codex's
      # placeholder suggestions. Anything else counts as a draft.
      prompt=$(grep -E '^› ' <<<"$2" | tail -n 1)
      prompt=$(sed -E 's/^›[[:space:]]*//; s/[[:space:]]+$//' <<<"$prompt")
      case "$prompt" in
        ''|"Ask Codex to do anything"|"Find and fix a bug in @filename"|"Explain this codebase"|\
        "Summarize recent commits"|"Implement {feature}"|"Write tests for @filename"|\
        "Improve documentation in @filename"|"Run /review on my current changes"|\
        "Use /skills to list available skills") return 0 ;;
      esac
      return 1 ;;
    *) return 1 ;;
  esac
}

# agent_end_deliberate <agent> <SessionEnd reason>: true when the person ended
# it on purpose (don't bring it back after a reboot).
agent_end_deliberate() {
  case "$1" in
    claude) case "$2" in prompt_input_exit|logout) return 0 ;; esac; return 1 ;;
    codex) return 0 ;;   # a reboot or kill sends no SessionEnd at all
    *) return 1 ;;
  esac
}

# --- Starting a helper agent in Herdr ---------------------------------------
# agent_helper_argv <agent>: one argument per line; the task prompt goes after.
agent_helper_argv() {
  agent_cmd "$1" || return 1
  case "$1" in
    claude) ;;
    codex) printf '%s\n' --no-daemon ;;   # inside Herdr, Codex must not use its shared daemon
    *) return 1 ;;
  esac
}
