#!/bin/sh
# usage: run.sh <mode> <base-url-with-{i}> <n> [extra am args]
A="adb -s ${ADB_SERIAL:-192.168.1.30:5555}"
PKG=io.github.amn_96.guideshelf.scrape
mode=$1; base=$2; n=$3; shift 3
$A shell am force-stop $PKG; $A logcat -b all -c
$A shell am start -n $PKG/.Harness --es mode $mode --es base "$base" --ei n $n "$@" >/dev/null
for i in $(seq 1 ${WAIT:-120}); do
  sleep 1
  if $A logcat -d -s HARN | grep -q "DONE"; then echo "RESULT $mode: completed $n"; break; fi
  if [ -z "$($A shell pidof $PKG)" ]; then echo "RESULT $mode: process died"; break; fi
done
$A logcat -d -s HARN | grep -c loaded | sed 's/^/loads before end: /'
$A logcat -d -b crash,main | grep -i -E "FATAL|dangling|Fatal signal|raw_ptr" | head -5
