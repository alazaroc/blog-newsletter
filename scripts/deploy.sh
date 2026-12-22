#!/usr/bin/env bash
# Deploys the newsletter stack in the `blog` account (eu-west-1).
# Usage: [OWNER_EMAIL=you@example.com] ./scripts/deploy.sh (OWNER_EMAIL gets a summary email after each run)
set -euo pipefail

PROFILE="${AWS_PROFILE_NAME:-blog}"
REGION=eu-west-1
SECRET_PARAM=/blog/newsletter/token-secret
DOMAIN=playingaws.com
MAIL_FROM_DOMAIN="bounce.${DOMAIN}"

cd "$(dirname "$0")/.."

[ -d node_modules ] || npm install --no-audit --no-fund

echo "-> Token secret (SSM SecureString)"
if ! aws ssm get-parameter --name "$SECRET_PARAM" --profile "$PROFILE" --region "$REGION" >/dev/null 2>&1; then
  aws ssm put-parameter --name "$SECRET_PARAM" --type SecureString --value "$(openssl rand -hex 32)" \
    --description "HMAC key for newsletter confirmation and unsubscribe links" --profile "$PROFILE" --region "$REGION" >/dev/null
  echo "   created"
else
  echo "   already exists (kept: rotating it invalidates pending confirmation links)"
fi

echo "-> CDK deploy"
# The CDK SDK does not refresh SSO tokens by itself: export fresh credentials from the profile.
eval "$(aws configure export-credentials --profile "$PROFILE" --format env)"
npx cdk deploy --require-approval never --outputs-file cdk.outputs.json

echo "-> SES custom MAIL FROM (${MAIL_FROM_DOMAIN}), SPF aligned with ${DOMAIN}"
aws sesv2 put-email-identity-mail-from-attributes --email-identity "$DOMAIN" \
  --mail-from-domain "$MAIL_FROM_DOMAIN" --behavior-on-mx-failure USE_DEFAULT_VALUE --profile "$PROFILE" --region "$REGION"

echo "Done. Put the ApiUrl output into newsletter.api_url in the blog's _config.yml:"
grep -o '"ApiUrl": "[^"]*"' cdk.outputs.json
