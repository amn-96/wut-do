#!/bin/sh
# usage: run.sh <mode> <base-url-with-{i}> <n> [extra am args]; WAIT=seconds budget
A="adb -s ${ADB_SERIAL:-192.168.1.30:5555}"
PKG=io.github.amn_96.gameguideduo.harness
mode=$1; base=$2; n=$3; shift 3
$A shell am force-stop $PKG; $A logcat -b all -c
$A shell am start -n $PKG/io.github.amn_96.gameguideduo.scrape.Harness --es mode $mode --es base "$base" --ei n $n "$@" >/dev/null
start=$(date +%s); outcome="survived ${WAIT:-60}s"
for i in $(seq 1 ${WAIT:-60}); do
  sleep 1
  if $A logcat -d -s HARN | grep -q "DONE"; then outcome="completed $n"; break; fi
  if $A logcat -d -b main | grep -q "FATAL:partition_alloc"; then outcome="CRASH after $(( $(date +%s) - start ))s"; break; fi
done
echo "$outcome | $($A logcat -d -s HARN | grep -c -E 'loaded|nav') loads logged"
