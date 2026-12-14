#!/bin/bash

ROOT_DIR="${1:-.}"
has_issues=0

# Text that looks like lodash but isn't, e.g. PowerShell's $_ in CallerLookup.ts
ALLOWED=(
  '$_.ProcessId'
  '$_.ParentProcessId'
  '$_.Name'
  '$_.CommandLine'
)

echo "Scanning directory (excluding node_modules, dist, dist_electron): $ROOT_DIR"

# Use process substitution to avoid subshell issue
while IFS= read -r file; do
  content=$(cat "$file")
  for allowed in "${ALLOWED[@]}"; do
    content=${content//"$allowed"/}
  done
  if grep -qE '\W_\.[a-zA-Z0-9_]+' <<< "$content"; then
    if ! grep -qE "import\s+_\s+from\s+['\"]lodash['\"]" "$file"; then
      echo "❌ Missing lodash import in: $file"
      has_issues=1
    fi
  fi
done < <(
  find "$ROOT_DIR" \
    -type d \( -name node_modules -o -name dist -o -name dist_electron \) -prune -false -o \
    -type f \( -name "*.js" -o -name "*.ts" -o -name "*.jsx" -o -name "*.tsx" \)
)

if [[ $has_issues -eq 1 ]]; then
  echo "💥 One or more files use lodash but do not import it properly."
  exit 1
else
  echo "✅ All files look good — lodash usage is correctly imported."
  exit 0
fi
