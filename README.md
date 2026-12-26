<div align="center">

# blog-newsletter

**A fully automated, bilingual monthly newsletter for a static blog, built on Amazon SES, AWS Lambda and EventBridge Scheduler.**

![Public](https://img.shields.io/badge/repo-public-brightgreen)
![AWS Serverless](https://img.shields.io/badge/AWS-serverless-FF9900?logo=amazonaws&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-26-339933?logo=nodedotjs&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-blue)
![Built with Kiro](https://img.shields.io/badge/built%20with-Kiro-5A3FFF)

</div>

Backend of the **PlayingAWS Monthly Digest**, the newsletter of [PlayingAWS](https://www.playingaws.com/), my bilingual (English and Spanish) blog about AWS. On the 3rd of each month it collects the articles and tutorials published the month before and sends one email to each confirmed subscriber, in the language they chose. No ads, no external newsletter provider and nothing to approve by hand.

## Why it exists

I wanted readers to get the new articles and tutorials once a month without running a mailing service. A monthly digest needs very little: a schedule, a Lambda function and Amazon SES. The blog itself (a separate repository) only publishes the content and the subscription form.

## What you get

- **Fully automatic.** Every build of the blog publishes `content.json`. Publishing an article or a tutorial needs no extra step: if it is live on the 3rd and dated in the previous month, it goes into the digest. A month with nothing new sends nothing.
- **Bilingual.** Each subscriber picks English or Spanish. Links point to the version in their language and fall back to the other one, flagged, when a translation does not exist.
- **Double opt-in and one-click unsubscribe.** A contact exists in SES only after confirming. Every email carries `List-Unsubscribe` with one-click support (RFC 8058), and unsubscribing deletes the contact.
- **No duplicates.** A per-month lock and a per-recipient record in DynamoDB make a re-run safe: it only retries the recipients that failed.
- **Validated before sending.** Every link is checked, a copy of the edition is stored in S3, and the send stops if anything is wrong.
- **No generative AI at send time.** Descriptions come from the front matter of each article and tutorial.

## Architecture

![AWS architecture of blog-newsletter](docs/architecture/architecture.png)

Editable source: [`docs/architecture/architecture.drawio`](docs/architecture/architecture.drawio).

| Component | Role |
| --- | --- |
| Amazon API Gateway (HTTP API) | Public endpoints for the blog form: `/subscribe`, `/confirm`, `/unsubscribe`, throttled |
| AWS Lambda `blog-newsletter-api` | Validates requests, signs tokens and sends the confirmation email |
| EventBridge Scheduler | Runs the digest on the 3rd of each month at 10:00 (Europe/Madrid) |
| AWS Lambda `blog-newsletter-digest` | Builds, validates, stores and sends the monthly edition |
| Amazon SES | Contact List with one topic per language, suppression list for bounces and complaints |
| Amazon DynamoDB | Month lock, per-recipient records, cooldowns and rate caps (TTL cleans them up) |
| AWS Systems Manager Parameter Store | HMAC key that signs confirmation and unsubscribe links (SecureString) |
| Amazon S3 | Private copy of every generated edition (HTML, text and JSON) |
| Amazon CloudWatch | Bounce and complaint rate alarms, published to an existing SNS topic |

### Subscription flow

```mermaid
sequenceDiagram
    autonumber
    actor Reader
    participant Blog as Blog form
    participant API as API Lambda
    participant SES as Amazon SES
    Reader->>Blog: Email, language, consent
    Blog->>API: POST /subscribe
    API->>SES: Confirmation email with a signed link (72 h)
    Reader->>Blog: Opens the link and presses Confirm
    Blog->>API: POST /confirm
    API->>SES: Create contact in the language topic
```

The confirmation and unsubscribe links open a page of the blog and only act when the reader presses a button, so mail scanners that open links cannot confirm or unsubscribe anyone.

### Monthly run

```mermaid
sequenceDiagram
    autonumber
    participant Scheduler as EventBridge Scheduler
    participant Digest as Digest Lambda
    participant Blog as Blog (content.json)
    participant DDB as DynamoDB
    participant S3 as Amazon S3
    participant SES as Amazon SES
    Scheduler->>Digest: Day 3, 10:00 Europe/Madrid
    Digest->>Blog: GET content.json (EN and ES)
    Digest->>Digest: Pick last month, render, check every link
    Digest->>S3: Store the edition
    Digest->>DDB: Take the month lock
    loop Each confirmed subscriber
        Digest->>DDB: Record the recipient (skip if already sent)
        Digest->>SES: Send the email in their language
    end
    Digest->>DDB: Mark the month as SENT
```

## Security

- **No secrets or subscriber data in this repository.** The HMAC key lives in Parameter Store and subscribers in Amazon SES.
- **Keyless CI/CD.** The pipeline authenticates with GitHub OIDC. The deploy role trusts only the `prod` environment of this repository and can only assume the CDK bootstrap roles.
- **Least privilege at runtime.** Each Lambda gets only the actions it uses, scoped to the Contact List, table, bucket and parameter of this stack.
- **Abuse protection.** API throttling (5 req/s), honeypot field, 24 h cooldown per address, hourly cap of confirmation emails and identical answers whether or not an address is subscribed.
- **Repository protection.** Secret scanning with push protection, Dependabot alerts and private vulnerability reporting are enabled, and `main` cannot be deleted or force-pushed. See [SECURITY.md](SECURITY.md).

## CI/CD

[`.github/workflows/pipeline.yml`](.github/workflows/pipeline.yml) runs lint, unit tests and `cdk synth` on every push and pull request. A push to `main` also deploys the stack with `cdk deploy`.

## Stack

Node.js 26 (CommonJS, AWS SDK v3 from the Lambda runtime, no bundling), AWS CDK (JavaScript), Jest and ESLint.

## Run it

```bash
make install
make validate                       # lint + unit tests
make preview MONTH=2026-12          # render an edition from a local build of the blog
make send-test TO=you@example.com   # test email (EN and ES) to a verified address
make deploy                         # manual deploy (CI deploys on push to main)
```

### Reuse it for your own blog

You need a domain verified in Amazon SES with production access, its Route 53 hosted zone, an SNS topic for alarms and a static site that publishes `/newsletter/content.json` (and `/es/newsletter/content.json`) with this shape:

```json
{
  "lang": "en",
  "items": [
    {
      "slug": "my-article",
      "type": "post",
      "title": "My article",
      "description": "One or two sentences.",
      "date": "2026-12-15",
      "month": "2026-12",
      "url": "https://example.com/posts/my-article/",
      "image": "https://example.com/assets/cover.webp"
    }
  ]
}
```

Then change the constants at the top of [`infra/newsletter-stack.js`](infra/newsletter-stack.js) (domain, hosted zone, site URL, sender, alerts topic, GitHub OIDC subject) and `SITE_URL` in [`lambda/lib/config.js`](lambda/lib/config.js).

## Documentation

| Document | Content |
| --- | --- |
| [Operations](docs/operations.md) | Check an edition, send a test, run a month by hand, monitor, deliverability, costs and design decisions |
| [Security policy](SECURITY.md) | How to report a vulnerability and what this repository holds |

---

Created with [Kiro](https://kiro.dev). MIT License.
