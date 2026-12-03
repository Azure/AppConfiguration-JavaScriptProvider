#!/bin/bash

# Stop on error.
set -e

# Get the directory of the script.
SCRIPT_DIR=$(dirname "$(readlink -f "$0")")

# Get the directory of the project.
PROJECT_BASE_DIR=$(dirname "$SCRIPT_DIR")

# Change to the project directory.
cd "$PROJECT_BASE_DIR"

# Install dependencies, build, and test.
echo "npm clean install"
npm ci

echo "npm run build"
npm run build

echo "Proxy-related environment variables:"
node -e '
for (const k of ["HTTPS_PROXY","https_proxy","HTTP_PROXY","http_proxy","ALL_PROXY","all_proxy","NO_PROXY","no_proxy"]) {
  const v = process.env[k];
  console.log(`  ${k}=${v === undefined ? "<unset>" : v.replace(/\/\/[^@/]*@/, "//***@")}`);
}'

echo "npm run test"
npm run test

echo "npm run test:integration"
npm run test:integration

# Create a tarball.
echo "npm pack"
npm pack
