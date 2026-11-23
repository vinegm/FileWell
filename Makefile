PORT ?= 3000

.PHONY: install
install:
	bun install --frozen-lockfile

.PHONY: build
build:
	bun run build

.PHONY: run
run: build
	bun run start --port ${PORT}

.PHONY: run-debug
run-debug:
	bun run dev --port ${PORT}

.PHONY: fmt
fmt:
	bun run prettier --write .

.PHONY: fmt-check
fmt-check:
	bun run prettier --check .

.PHONY: lint
lint:
	bun run lint

.PHONY: vuln-check
vuln-check:
	bun audit

.PHONY: ci
ci: fmt-check lint vuln-check build

.PHONY: clean
clean:
	rm -rf .next
