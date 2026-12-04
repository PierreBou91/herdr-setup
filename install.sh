#!/usr/bin/env bash
# install.sh [--dry-run]: set up this Herdr setup for coding agents (Claude Code, Codex) on this machine.
#
# Links everything from this repo (wherever it was cloned) into fixed places, so
# `git pull` updates it in place; run it again after moving the repo. Safe to
# run again. Files already there that aren't these links are moved to
# ~/.cache/herdr-setup/backup-<time>/ first, never deleted.
#
#   bin/*            -> ~/.local/bin/
#   hooks/*          -> ~/.claude/hooks/
#   mods/<name>/     -> ~/.config/herdr-app/mods/<name>   ($HERDR_APP_HOME if set)
#   agents/herdr.md  -> the herdr block of ~/.agents/AGENTS.md, the instructions
#                       every agent reads (bin/agents-md: Claude Code imports the
#                       file from ~/.claude/CLAUDE.md, ~/.codex/AGENTS.md links to it)
#   Claude Code hooks added to ~/.claude/settings.json if missing (others kept)
#
# Works with the bash that ships with macOS (3.2). Needs jq.
set -euo pipefail

dry=0
[ "${1:-}" = "--dry-run" ] && dry=1

repo=$(cd -- "$(dirname -- "$0")" && pwd -P)
apphome=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
backup="$HOME/.cache/herdr-setup/backup-$(date +%Y%m%d-%H%M%S)"
changed=0

say() { printf '%s\n' "$*"; }
do_() { if [ $dry -eq 1 ]; then say "  would: $*"; else "$@"; fi; }

# link <target in repo> <place>
link() {
  local src=$1 dst=$2 rel
  if [ -L "$dst" ] && [ "$(readlink "$dst")" = "$src" ]; then return 0; fi
  if [ -L "$dst" ]; then
    do_ rm -- "$dst"
  elif [ -e "$dst" ]; then
    rel=${dst#"$HOME"/}
    do_ mkdir -p "$(dirname -- "$backup/$rel")"
    do_ mv -- "$dst" "$backup/$rel"
    say "  backed up ~/$rel"
  fi
  do_ mkdir -p "$(dirname -- "$dst")"
  do_ ln -s "$src" "$dst"
  say "  linked ${dst/#$HOME/~}"
  changed=1
}

say "Herdr setup from $repo"
for tool in jq; do
  command -v "$tool" >/dev/null 2>&1 || { say "Missing: $tool (macOS: brew install $tool; Ubuntu: sudo apt install $tool)"; exit 1; }
done
command -v hc >/dev/null 2>&1 || say "Note: hc isn't on PATH yet; install Herdr before using the setup."
command -v claude >/dev/null 2>&1 || command -v codex >/dev/null 2>&1 \
  || say "Note: no coding agent on PATH yet (claude, codex); install one before using the setup."
command -v herdr-app >/dev/null 2>&1 || say "Note: no herdr-app here (a server?): the Plan, Ask, Test and Council views won't open on this machine; the commands, helpers and hooks still work."

say "Commands"
for f in "$repo"/bin/*; do link "$f" "$HOME/.local/bin/$(basename -- "$f")"; done
say "Claude Code hooks"
for f in "$repo"/hooks/*; do link "$f" "$HOME/.claude/hooks/$(basename -- "$f")"; done
say "Herdr views"
for d in "$repo"/mods/*/; do d=${d%/}; link "$d" "$apphome/mods/$(basename -- "$d")"; done
say "Instructions for every agent (~/.agents/AGENTS.md: Claude Code imports it, Codex links to it)"
agents_md="$repo/bin/agents-md"
if [ $dry -eq 1 ]; then
  "$agents_md" --dry-run init | sed 's/^/  /'
  "$agents_md" --dry-run add herdr "$repo/agents/herdr.md" | sed 's/^/  /'
else
  out=$({ "$agents_md" init && "$agents_md" add herdr "$repo/agents/herdr.md"; } 2>&1) || { say "$out"; exit 1; }
  say "$out" | sed 's/^/  /'
  printf '%s\n' "$out" | grep -qv 'is up to date' && changed=1
fi
# Older installs imported ~/.claude/herdr.md; the text now lives in the herdr block.
if [ -L "$HOME/.claude/herdr.md" ]; then do_ rm -- "$HOME/.claude/herdr.md"; [ $dry -eq 1 ] || say "  removed the old link ~/.claude/herdr.md"; changed=1; fi

# settings.json: add our hooks unless a hook already runs them.
settings="$HOME/.claude/settings.json"
[ -f "$settings" ] || { [ $dry -eq 1 ] || { mkdir -p "$HOME/.claude"; printf '{}\n' > "$settings"; }; }
add_hook() {   # add_hook <event> <matcher or ""> <command> <needle>
  local event=$1 matcher=$2 cmd=$3 needle=$4 has
  has=$(jq --arg e "$event" --arg n "$needle" \
    '[.hooks[$e][]?.hooks[]?.command | select(contains($n))] | length' "$settings" 2>/dev/null || echo 0)
  [ "$has" != 0 ] && return 0
  if [ $dry -eq 1 ]; then say "  would: add a $event hook running $needle"; changed=1; return 0; fi
  mkdir -p "$backup/.claude"; [ -f "$backup/.claude/settings.json" ] || cp -p "$settings" "$backup/.claude/settings.json"
  jq --arg e "$event" --arg m "$matcher" --arg c "$cmd" \
    '.hooks[$e] = ((.hooks[$e] // []) + [ (if $m == "" then {} else {matcher: $m} end)
      + {hooks: [{type: "command", command: $c, timeout: 15}]} ])' "$settings" > "$settings.tmp" \
    && mv "$settings.tmp" "$settings"
  say "  ~/.claude/settings.json: added a $event hook ($needle)"
  changed=1
}
say "Claude Code settings"
add_hook PreToolUse ExitPlanMode 'bash "$HOME/.claude/hooks/herdr-plan.sh"' herdr-plan.sh
add_hook SessionStart "" '"$HOME/.local/bin/herdr-resume" hook' herdr-resume
add_hook SessionEnd "" '"$HOME/.local/bin/herdr-resume" hook' herdr-resume

case ":$PATH:" in
  *":$HOME/.local/bin:"*) ;;
  *) say "Note: ~/.local/bin isn't on your PATH; add it in your shell profile so agents find herdr-plan and herdr-test." ;;
esac

if [ $dry -eq 1 ]; then say "Dry run: nothing changed."
elif [ $changed -eq 1 ]; then
  say "Done. Restart Claude sessions to pick up the instructions and hooks (Herdr: \"Restart or bring back Claude agents\")."
  [ -d "$backup" ] && say "Previous files: ${backup/#$HOME/~}"
else say "Already up to date."
fi
