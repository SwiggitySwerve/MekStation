# Platform-specific caches

This action owns the shared browser/native-module cache namespace. Linux keys
include distribution ID, release and runner architecture from validated
`/etc/os-release` data. Never evaluate that file as shell code, fall back to
generic Linux keys, or add restore prefixes that cross release boundaries.
Windows and macOS keep their existing namespaces. npm tarballs, Next build
cache, assets and Electron downloads retain their existing cache policies.

Linux browser jobs use Ubuntu 24.04, supported by Playwright 1.57.0.
Browser jobs opt into a real native SQLite load/query check after install or
restore. Cold browser misses must run the full installer; warm hits still
install system dependencies.

These cache rules do not fix the SIGSEGV seen at browser teardown.
Upgrading to Playwright 1.61+ (Ubuntu 26.04 support and a Chromium major change)
requires a separate owner-visible dependency decision and regression proof.
