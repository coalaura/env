---
name: build
description: Build, run, test, or benchmark Go projects, especially when PACE, CGO, native dependencies, cross-compilation, or linker/toolchain configuration is involved. Use coalaura/builder to handle reproducible Go, PACE, and Zig/CGO build environments instead of manually assembling compiler environment variables.
metadata:
  tooling: builder
---

# Go builds with builder

`builder` is installed and available in `PATH`.

For ordinary pure-Go work, normal `go build`, `go run`, and `go test` are fine when they are simpler. Prefer `builder` when CGO, native libraries, cross-compilation, static/dynamic linking, architecture selection, or reproducible build configuration is involved.

## CGO

For CGO builds, use `builder` first. Do not manually construct `CGO_ENABLED`, `CC`, `CXX`, `GOOS`, `GOARCH`, Zig target triples, or linker flags unless `builder` cannot express the required build.

`builder` configures the Zig C/C++ toolchain and CGO environment itself, including target-specific compiler and linker settings.

Typical commands:

```sh
builder build go --cgo
builder run go --cgo -- arg1 arg2
builder test go --cgo ./...
builder bench go --cgo ./...

builder build go linux --arch arm64 --cgo
builder build go windows --arch amd64 --cgo --compat --output app.exe
```

## PACE

Add `--pace` to use `pace` instead of `go`. Keep the `go` language argument; every other argument, flag, and default works the same, including CGO and cross-compilation options.

```sh
builder build go --pace
builder run go --pace -- arg1 arg2
builder test go --pace ./...
builder bench go --pace ./...
builder build go linux --arch arm64 --cgo --pace
```

Use `--pace` when validating PACE directives; stock Go ignores them. Consult the `pace` skill for directive semantics and restrictions.

## Important defaults

- Builds are pure Go unless `--cgo` is specified.
- CGO builds for Linux and Windows are static by default; use `--dyn` when dynamic linking is required.
- Linux CGO defaults to musl for static linking and GNU/glibc for dynamic linking. Override with `--musl` or `--gnu` (mutually exclusive, Linux CGO only); these flags do not change the link mode.
- Native dependencies must match the selected libc. Zig's bundled glibc supports dynamic linking only; static GNU builds require an external static glibc toolchain.
- `--opt` (default) targets amd64 v3 or arm64 v8.1. Use `--compat` for amd64 v1 or arm64 v8.0, or `--cpu <level>` to override either preset (e.g. `--cpu v2` on amd64).
- Use `--native` only for the current host, never with `--cpu`, `--opt`, `--compat` or cross-compilation.
- `--aggressive` enables extra optimizations including ThinLTO for supported Linux CGO executables without changing the CPU target.
- Builder prepends `runtimefreegc,newinliner,mapsplitgroup` to `GOEXPERIMENT`. Override individual defaults with `no` prefixes or reset with `none`.
- `go generate ./...` (`pace generate ./...` with `--pace`) runs by default. Use `--no-gen` when generation is unnecessary or when only validating existing generated sources.
- Only `builder build` accepts another target OS and `--arch`; run, test, and benchmark operate on the host.
- `builder test` defaults to `./...`.
- `builder bench` runs Go benchmarks with `-run=^$ -bench=. -benchmem`.
- Normal Go flags such as `-tags` and `-ldflags` can still be supplied.
- `--debug` prints the commands that would run without executing them.

The currently supported CGO target matrix is Linux, Windows, and Darwin on amd64 and arm64.

When cross-compiling CGO for Darwin, let `builder` discover an existing macOS SDK. It does not download an SDK.

## Troubleshooting

If a `builder` invocation fails because the generated toolchain configuration is unclear, rerun the same command with `--debug` and inspect what it would execute.

Do not immediately replace `builder` with a pile of manually exported CGO variables. Only fall back to direct `go`/compiler commands when the target or workflow is genuinely unsupported, when reproducing an upstream command exactly, or when the user explicitly requests it.
