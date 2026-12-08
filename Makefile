.PHONY: all build check test serve dev clean

all: check

build:
	npm run build

check:
	npm run check

test:
	npm run typecheck
	npm run lint
	npm run test:unit

serve:
	npm run preview -- --host 127.0.0.1 --port 8080

dev:
	npm run dev

clean:
	rm -rf dist node_modules/.vite
