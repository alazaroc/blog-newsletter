# Operations

How to check, test, run and monitor the PlayingAWS Monthly Digest.

The digest runs on the 3rd of each month at 10:00 (Europe/Madrid) and covers the previous month. It includes the articles and tutorials published on the blog, in two sections, with the publication date of each one. Each subscriber receives a single email in the language they chose.

This repository is the backend. The content (`content.json`) and the subscription form live in the blog repository.

## Edition lifecycle

```mermaid
stateDiagram-v2
    [*] --> SENDING: monthly run takes the lock
    [*] --> SKIPPED: nothing published that month
    SENDING --> SENT: every recipient delivered
    SENDING --> FAILED: some recipients failed
    FAILED --> SENDING: re-run retries only the failed ones
    SENDING --> SENDING: stale lock after 16 min is taken over
    SENT --> [*]
    SKIPPED --> [*]
```

- A month in `SENT` is never sent again.
- A re-run of a `FAILED` month only retries the recipients that failed. Rejected addresses (suppressed or invalid) are not retried.
- If the edition fails validation (a broken link, an empty part, a leftover placeholder), nothing is sent and the owner is notified.

## Check an edition

```bash
# In the blog repository, build the site so content.json exists:
#   JEKYLL_ENV=production bundle exec jekyll build
make preview MONTH=2026-12                        # HTML and text in sample/, nothing leaves your machine
make dry-run MONTH=2026-12                        # on AWS: checks links, stores a copy in S3, counts recipients
make send-test TO=you@example.com MONTH=2026-12   # EN and ES to one verified address, using the local build
```

- `dry-run` and the real send read `content.json` from the live site, so new content must be deployed first.
- `send-test` passes the local build to the Lambda, so it works before the blog is deployed. It does not take the month lock.
- Copies are stored in `s3://<bucket>/editions/<month>/`: `en.html`, `es.html`, `en.txt`, `es.txt`, `edition.json` and `result.json`.

## Run a month by hand

```bash
make send MONTH=2026-12     # same as the scheduled run, for a given month
make status MONTH=2026-12   # SENT, FAILED, SKIPPED or SENDING
```

## Monitor

- **Run summary.** When `OWNER_EMAIL` is set, each run emails a summary (sent, rejected, failed), and also when a month is skipped or blocked by validation.
- **Sender reputation.** Two CloudWatch alarms watch the SES bounce rate (4 %) and complaint rate (0.08 %), below the levels at which SES reviews an account (5 % and 0.1 %). They publish to the SNS topic set in `ALERTS_TOPIC_NAME`.
- **Lambda errors and cost.** The stack does not create its own alarms or budget for these; they are left to the account-wide monitoring and budget.
- **Logs.** CloudWatch Logs groups `/aws/lambda/blog-newsletter-api` and `/aws/lambda/blog-newsletter-digest`, in structured JSON. Recipients are logged as SHA-256 hashes, never as addresses.

## Deploy

A push to `main` runs [`.github/workflows/pipeline.yml`](../.github/workflows/pipeline.yml): lint, tests, `cdk synth` and `cdk deploy` through GitHub OIDC. The repository variables are:

| Variable | Value |
| --- | --- |
| `AWS_ROLE_FOR_GITHUB_DEPLOYMENTS` | ARN of the deploy role (stack output `GithubDeployRoleArn`) |
| `OWNER_EMAIL` | Optional address that receives the run summaries |

To deploy by hand:

```bash
make deploy   # optional: OWNER_EMAIL=you@example.com
```

`scripts/deploy.sh` creates the HMAC key in Parameter Store (`/blog/newsletter/token-secret`, SecureString) if it does not exist, deploys the `blog-newsletter` stack and sets the custom MAIL FROM domain in SES. The `ApiUrl` output goes into the blog configuration (`newsletter.api_url`).

The deploy role is created by the stack itself, so the very first deploy must be manual.

## Deliverability

- **DKIM:** the domain identity in SES must be verified with DKIM.
- **SPF:** the stack creates the MX and SPF records of the custom MAIL FROM domain (`bounce.<domain>`), so SPF aligns with the sender domain.
- **DMARC:** the stack publishes `p=quarantine`.
- **Production access:** an SES account in the sandbox only sends to verified addresses. Request production access before the first real run.

## Costs

For a few hundred subscribers, SES costs USD 0.10 per 1,000 emails. Lambda, API Gateway, DynamoDB (on demand), S3 and EventBridge Scheduler stay within the free tier or a few cents. The two CloudWatch alarms cost about USD 0.20 a month.

## Design decisions

- **Language as an SES topic** (`monthly-digest-en`, `monthly-digest-es`): no subscriber table is needed.
- **DynamoDB only for state that SES cannot hold:** idempotency, cooldowns and rate caps, all with TTL.
- **Templates instead of a language model:** the content already has a description in both languages, so a model adds cost and risk without improving the result.
- **Personal data kept to a minimum:** email address, chosen language and confirmation date. No IP address.
- **No public archive of past editions:** it would require rebuilding the blog after every send.
