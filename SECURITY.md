# Security policy

## Reporting a vulnerability

Please do not open a public issue. Use [GitHub private vulnerability reporting](https://github.com/alazaroc/blog-newsletter/security/advisories/new) on this repository. I will answer as soon as I can.

## What is and is not in this repository

- No secrets. The HMAC key that signs confirmation and unsubscribe links lives in AWS Systems Manager Parameter Store (SecureString) and is created by `scripts/deploy.sh`.
- Subscriber addresses are stored only in an Amazon SES Contact List in a private AWS account, never in this repository.
- The deploy pipeline uses GitHub OIDC with a role limited to the CDK bootstrap roles and to the `prod` environment of this repository. No access keys are stored in GitHub.
