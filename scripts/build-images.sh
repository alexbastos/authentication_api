#!/usr/bin/env bash
# Builds the runtime and migrator images (ARM64 by default, for ECS Graviton).
# Produces <repo>:<tag> (target runner) and <repo>:<tag>-migrator (target migrator).
set -euo pipefail

usage() {
  cat <<USAGE
Usage: $(basename "$0") --repo <uri> [--tag <tag>] [--platform <platform>] [--push]

Options:
  --repo <uri>        Image repository URI, e.g. <account>.dkr.ecr.<region>.amazonaws.com/authentication-api (required)
  --tag <tag>         Image tag (default: git rev-parse --short HEAD). 'latest' is refused (immutable ECR tags)
  --platform <p>      Target platform (default: linux/arm64)
  --push              Push images to the registry (default: --load into local Docker)
  -h, --help          Show this help

Images produced:
  <repo>:<tag>             runtime (target runner)
  <repo>:<tag>-migrator    one-off migration task (target migrator)
USAGE
}

REPO=""
TAG=""
PLATFORM="linux/arm64"
PUSH=0

while [ $# -gt 0 ]; do
  case "$1" in
    --repo) REPO="${2:?--repo requires a value}"; shift 2 ;;
    --tag) TAG="${2:?--tag requires a value}"; shift 2 ;;
    --platform) PLATFORM="${2:?--platform requires a value}"; shift 2 ;;
    --push) PUSH=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
done

if [ -z "$REPO" ]; then
  echo "Error: --repo is required" >&2
  usage >&2
  exit 2
fi

if [ -z "$TAG" ]; then
  TAG="$(git rev-parse --short HEAD)"
fi

if [ "$TAG" = "latest" ]; then
  echo "Error: tag 'latest' is not allowed (ECR images are immutable)" >&2
  exit 2
fi

OUTPUT_FLAG="--load"
if [ "$PUSH" -eq 1 ]; then
  OUTPUT_FLAG="--push"
fi

GIT_BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)"
GIT_COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
BUILD_DATE="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

build() {
  local target="$1" image="$2"
  echo "Building ${image} (target ${target}, ${PLATFORM})"
  docker buildx build \
    --platform "$PLATFORM" \
    --target "$target" \
    --build-arg "GIT_BRANCH=${GIT_BRANCH}" \
    --build-arg "GIT_COMMIT=${GIT_COMMIT}" \
    --build-arg "BUILD_DATE=${BUILD_DATE}" \
    -f docker/Dockerfile \
    -t "$image" \
    "$OUTPUT_FLAG" \
    .
}

build runner "${REPO}:${TAG}"
build migrator "${REPO}:${TAG}-migrator"
