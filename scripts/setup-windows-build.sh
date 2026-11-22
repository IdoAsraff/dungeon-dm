#!/bin/sh
# Installs everything `npm run app:build:windows` needs to cross-build the Windows installer
# on an Apple Silicon Mac. Nothing is installed system-wide: the tools live in
# ~/.cache/winbuild (plus the Rust target/components and cargo-xwin in ~/.cargo).
# Safe to run again; it skips what is already there.
#
#   - Rust target x86_64-pc-windows-msvc, rustup's llvm-tools (llvm-lib, lld-link)
#   - cargo-xwin, which downloads the Microsoft C runtime + Windows SDK on first build
#   - Zig, whose `zig rc` stands in for llvm-rc (icon + version info in the .exe)
#   - makensis (NSIS) from Homebrew's prebuilt package, without needing Homebrew
set -eu

ZIG_VERSION=0.17.1
NSIS_VERSION=3.13
# Homebrew's makensis bottle for macOS 26 (arm64_tahoe); see https://formulae.brew.sh/api/formula/makensis.json
NSIS_BOTTLE=sha256:e7c507dc02c50a630db44948fc68ff4dea7c2bae64592d96d134952c2624ddc1

W="$HOME/.cache/winbuild"
mkdir -p "$W/bin"
export PATH="$HOME/.cargo/bin:$PATH"

rustup target add x86_64-pc-windows-msvc
rustup component add llvm-tools
command -v cargo-xwin >/dev/null || cargo install --locked cargo-xwin

# llvm-lib and lld-link are other names for binaries rustup already ships.
RB="$(rustc --print sysroot)/lib/rustlib/$(rustc -vV | sed -n 's/^host: //p')/bin"
ln -sf "$RB/llvm-ar" "$W/bin/llvm-lib"
ln -sf "$RB/llvm-ar" "$W/bin/llvm-dlltool"
ln -sf "$RB/rust-lld" "$W/bin/lld-link"

if [ ! -x "$W/zig/zig" ]; then
  curl -sSfL "https://ziglang.org/download/$ZIG_VERSION/zig-aarch64-macos-$ZIG_VERSION.tar.xz" | tar xJ -C "$W"
  rm -rf "$W/zig" && mv "$W/zig-aarch64-macos-$ZIG_VERSION" "$W/zig"
fi

# embed-resource calls `llvm-rc /fo OUT /C 65001 /no-preprocess -- FILE.rc`; translate for zig rc.
cat > "$W/bin/llvm-rc" <<'EOF'
#!/bin/sh
# llvm-rc stand-in for cross-building Windows resources on macOS: forwards to `zig rc`.
case " $* " in
  *" /? "*|*" -V "*)
    echo "OVERVIEW: LLVM Resource Converter (zig rc wrapper; supports /no-preprocess)"; exit 0;;
esac
args=""
for a in "$@"; do
  case "$a" in
    /no-preprocess) a="/:no-preprocess";;
    /C) a="/c";;
  esac
  args="$args '$(printf %s "$a" | sed "s/'/'\\\\''/g")'"
done
eval exec "\"$HOME/.cache/winbuild/zig/zig\" rc /:auto-includes none $args"
EOF
chmod +x "$W/bin/llvm-rc"

NB="$W/makensis/$NSIS_VERSION/bin"
if [ ! -x "$NB/makensis-real" ]; then
  curl -sSfL -H "Authorization: Bearer QQ==" "https://ghcr.io/v2/homebrew/core/makensis/blobs/$NSIS_BOTTLE" | tar xz -C "$W"
  mv "$NB/makensis" "$NB/makensis-real"
fi
# The bottle has /opt/homebrew/... compiled in as its data folder. Tauri follows the
# makensis symlink to find the NSIS root, so the wrapper must stay inside the bottle.
cat > "$NB/makensis" <<'EOF'
#!/bin/sh
# Homebrew's makensis has /opt/homebrew/... compiled in as its data folder; point it at this copy.
here="$(dirname "$(realpath "$0")")"
NSISDIR="$here/../share/nsis" exec "$here/makensis-real" "$@"
EOF
chmod +x "$NB/makensis"
ln -sf "$NB/makensis" "$W/bin/makensis"

echo "Windows build tools ready in $W. Build with: npm run app:build:windows"
