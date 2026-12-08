.PHONY: all build check test serve clean

all: check test build

build:
	bash scripts/build.sh

check:
	cargo fmt --check
	cargo clippy --target wasm32-unknown-unknown -- -D warnings

test:
	cargo test

serve:
	python3 -m http.server 8080 --directory dist

clean:
	rm -rf target pkg dist
