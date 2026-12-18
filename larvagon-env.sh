# Larvagon: PATH siap pakai (php versi aktif, composer, node, npm, bun)
# Pakai: source ./larvagon-env.sh
_LARVAGON_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export PATH="$_LARVAGON_ROOT/bin/shims:$_LARVAGON_ROOT/bin/node/bin:$_LARVAGON_ROOT/bin/bun:$PATH"
export COMPOSER_HOME="$_LARVAGON_ROOT/data/composer-home"
