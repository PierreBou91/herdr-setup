#!/usr/bin/env bash
# install.sh [--dry-run]: set up this Herdr + Claude Code setup on this machine.
#
# Links everything from this repo (wherever it was cloned) into fixed places, so
# `git pull` updates it in place; run it again after moving the repo. Safe to
# run again. Files already there that aren't these links are moved to
# ~/.cache/herdr-setup/backup-<time>/ first, never deleted.
#
#   bin/*            -> ~/.local/bin/
#   hooks/*          -> ~/.claude/hooks/
#   mods/<name>/     -> ~/.config/herdr-app/mods/<name>   ($HERDR_APP_HOME if set)
#   claude/herdr.md  -> ~/.claude/herdr.md, imported from ~/.claude/CLAUDE.md
#                       with one line (@~/.claude/herdr.md) between herdr markers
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
for tool in hc claude; do
  command -v "$tool" >/dev/null 2>&1 || say "Note: $tool isn't on PATH yet; install it before using the setup."
done
command -v herdr-app >/dev/null 2>&1 || say "Note: no herdr-app here (a server?): the Plan, Ask, Test and Council views won't open on this machine; the commands, helpers and hooks still work."

say "Commands"
for f in "$repo"/bin/*; do link "$f" "$HOME/.local/bin/$(basename -- "$f")"; done
say "Claude Code hooks"
for f in "$repo"/hooks/*; do link "$f" "$HOME/.claude/hooks/$(basename -- "$f")"; done
say "Herdr views"
for d in "$repo"/mods/*/; do d=${d%/}; link "$d" "$apphome/mods/$(basename -- "$d")"; done
say "Instructions for Claude"
link "$repo/claude/herdr.md" "$HOME/.claude/herdr.md"

# CLAUDE.md: the herdr block holds only the import line.
claude_md="$HOME/.claude/CLAUDE.md"
block=$'# >>> herdr >>>\n@~/.claude/herdr.md\n# <<< herdr <<<'
if [ -f "$claude_md" ] && grep -q '^# >>> herdr >>>$' "$claude_md"; then
  current=$(awk '/^# >>> herdr >>>$/{on=1} on{print} /^# <<< herdr <<<$/{on=0}' "$claude_md")
  if [ "$current" != "$block" ]; then
    if [ $dry -eq 1 ]; then say "  would: replace the herdr block in ~/.claude/CLAUDE.md with the import line"
    else
      mkdir -p "$backup/.claude" && cp -p "$claude_md" "$backup/.claude/CLAUDE.md"
      awk -v block="$block" '
        /^# >>> herdr >>>$/ { print block; skip = 1; next }
        skip && /^# <<< herdr <<<$/ { skip = 0; next }
        !skip { print }' "$claude_md" > "$claude_md.tmp" && mv "$claude_md.tmp" "$claude_md"
      say "  ~/.claude/CLAUDE.md: herdr block now imports ~/.claude/herdr.md (old copy backed up)"
    fi
    changed=1
  fi
else
  if [ $dry -eq 1 ]; then say "  would: add the herdr import block to ~/.claude/CLAUDE.md"
  else
    mkdir -p "$HOME/.claude"
    { [ -s "$claude_md" ] && printf '\n'; printf '%s\n' "$block"; } >> "$claude_md"
    say "  ~/.claude/CLAUDE.md: added the herdr import block"
  fi
  changed=1
fi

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
