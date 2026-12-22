# ──────────────────────────────────────────────────────────────────────────────
# Makefile: blog-newsletter (PlayingAWS Monthly Digest)
# ──────────────────────────────────────────────────────────────────────────────

PROFILE ?= blog
REGION  ?= eu-west-1
FN      ?= blog-newsletter-digest
MONTH   ?=
TO      ?=
BUMP    ?=
comma   := ,

.PHONY: help install dev build test lint fix quality-check validate deploy preview dry-run send-test send status release clean aws-credentials

help: ## Show available targets
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

install: ## Install dependencies
	npm install

dev: ## No local server: use `make preview` to render an edition
	@echo "dev: not applicable (serverless backend). Use 'make preview'."

build: ## Synthesize the CDK stack
	npx cdk synth -q

test: ## Run unit tests
	npm test

lint: ## Run ESLint
	npm run lint

fix: ## Auto-fix lint issues
	npx eslint lambda scripts infra tests --fix

quality-check: ## Lint
	npm run lint

validate: ## Lint + unit tests
	npm run validate

aws-credentials: ## Log in to the AWS profile used to deploy (SSO)
	aws sso login --sso-session personal

deploy: ## Deploy the stack (optional OWNER_EMAIL=you@example.com)
	./scripts/deploy.sh

# ─── Operations (see docs/operations.md) ─────────────────────────────────────

preview: ## Render an edition offline from the local blog build: make preview MONTH=2026-12
	node scripts/preview.js $(MONTH)

dry-run: ## Validate an edition on AWS without sending: make dry-run MONTH=2026-12
	@aws lambda invoke --function-name $(FN) --profile $(PROFILE) --region $(REGION) --cli-read-timeout 900 --cli-binary-format raw-in-base64-out \
		--payload '{"mode":"dry-run"$(if $(MONTH),$(comma)"month":"$(MONTH)")}' /dev/stdout | head -c 4000; echo

send-test: ## Send a test edition to one verified address: make send-test TO=me@example.com MONTH=2026-12
	node scripts/send-test.js $(TO) $(MONTH)

send: ## Send a month now (the schedule does it on day 3): make send MONTH=2026-12
	@aws lambda invoke --function-name $(FN) --profile $(PROFILE) --region $(REGION) --cli-read-timeout 900 --cli-binary-format raw-in-base64-out \
		--payload '{"mode":"send"$(if $(MONTH),$(comma)"month":"$(MONTH)")}' /dev/stdout | head -c 4000; echo

status: ## State of a month: make status MONTH=2026-12
	@aws dynamodb get-item --table-name blog-newsletter --profile $(PROFILE) --region $(REGION) \
		--key '{"pk":{"S":"EDITION#$(MONTH)"},"sk":{"S":"META"}}' --query Item --output json

release: ## Tag a version and draft the GitHub Release from commit messages (BUMP=major|minor|patch)
	@git diff --quiet && git diff --cached --quiet || (echo "Uncommitted changes. Commit or stash first." && exit 1)
	@BUMP="$(BUMP)"; [ -n "$$BUMP" ] || BUMP=minor; \
	npm run validate && npm version $$BUMP -m "Release v%s" && git push --follow-tags && \
	TAG=v$$(node -p "require('./package.json').version"); \
	PREV=$$(git describe --tags --abbrev=0 "$$TAG^" 2>/dev/null); \
	if [ -n "$$PREV" ]; then RANGE="$$PREV..$$TAG"; else RANGE="$$TAG"; fi; \
	NOTES=$$(git log --no-merges --pretty='- %s' "$$RANGE" | grep -vE '^- Release v' || true); \
	[ -n "$$NOTES" ] || NOTES="- No notable changes."; \
	BODY=$$(printf '## What'"'"'s Changed\n\n%s\n' "$$NOTES"); \
	if [ -n "$$PREV" ]; then REPO=$$(gh repo view --json nameWithOwner -q .nameWithOwner); BODY=$$(printf '%s\n\n**Full Changelog**: https://github.com/%s/compare/%s...%s\n' "$$BODY" "$$REPO" "$$PREV" "$$TAG"); fi; \
	gh release create "$$TAG" --notes "$$BODY" --draft --title "$$TAG"

clean: ## Remove build artifacts
	rm -rf cdk.out cdk.outputs.json
