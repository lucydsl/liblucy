#!/bin/bash

# The warnings about a view, each at its place in the source: a list shown
# more than once, a part with a part of its own, and a part placed twice.
# The snapshot tests can't hold these: their inputs compile without
# warnings, as the wasm tests compare the compiler's output alone.

dir=$(dirname "$0")
ret=0

check() {
  local expected=$1
  shift
  local actual
  actual=$($LUCYC "$@" "$dir/input.lucy" 2>&1)
  if [ "$actual" != "$(cat "$dir/$expected")" ]; then
    echo "FAILED - $dir/$expected"
    diff "$dir/$expected" <(echo "$actual")
    ret=1
  fi
}

check expected.js

exit $ret
