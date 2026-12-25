'use strict';

const path = require('path');
const cdk = require('aws-cdk-lib');
const lambda = require('aws-cdk-lib/aws-lambda');
const dynamodb = require('aws-cdk-lib/aws-dynamodb');
const s3 = require('aws-cdk-lib/aws-s3');
const iam = require('aws-cdk-lib/aws-iam');
const ses = require('aws-cdk-lib/aws-ses');
const sns = require('aws-cdk-lib/aws-sns');
const cloudwatch = require('aws-cdk-lib/aws-cloudwatch');
const cwActions = require('aws-cdk-lib/aws-cloudwatch-actions');
const apigw = require('aws-cdk-lib/aws-apigatewayv2');
const integrations = require('aws-cdk-lib/aws-apigatewayv2-integrations');
const scheduler = require('aws-cdk-lib/aws-scheduler');
const route53 = require('aws-cdk-lib/aws-route53');

const DOMAIN = 'playingaws.com';
const HOSTED_ZONE_ID = 'Z0091261FZ2KKLXBC2Y';
const SITE_URL = 'https://www.playingaws.com';
const MAIL_FROM_DOMAIN = `bounce.${DOMAIN}`;
const FROM_ADDRESS = `PlayingAWS <newsletter@${DOMAIN}>`;
const SECRET_PARAM = '/blog/newsletter/token-secret';
// GitHub immutable OIDC subject (owner and repo ids): renaming the repo or the account does not change it.
const GITHUB_OIDC_SUBJECT = 'repo:alazaroc@19203171/blog-newsletter@1506440806:environment:prod';
// Existing topic of aws-observability: its forwarder sends the alarms to Telegram.
const CENTRAL_ALERTS_TOPIC = 'all-projects-alerts-prod';

class NewsletterStack extends cdk.Stack {
  constructor(scope, id, props) {
    super(scope, id, props);

    const identityArn = `arn:aws:ses:${this.region}:${this.account}:identity/*`;

    // ── Subscribers: SES Contact List, the language is the topic ────────────────
    const contactList = new ses.CfnContactList(this, 'ContactList', {
      contactListName: 'playingaws-newsletter',
      description: 'PlayingAWS Monthly Digest subscribers (confirmed with double opt-in)',
      topics: [
        { topicName: 'monthly-digest-en', displayName: 'Monthly Digest (English)', description: 'One email a month, in English', defaultSubscriptionStatus: 'OPT_OUT' },
        { topicName: 'monthly-digest-es', displayName: 'Monthly Digest (Español)', description: 'Un correo al mes, en español', defaultSubscriptionStatus: 'OPT_OUT' },
      ],
    });

    const configSet = new ses.CfnConfigurationSet(this, 'ConfigSet', {
      name: 'playingaws-newsletter',
      sendingOptions: { sendingEnabled: true },
      reputationOptions: { reputationMetricsEnabled: true },
      suppressionOptions: { suppressedReasons: ['BOUNCE', 'COMPLAINT'] },
    });

    // ── State: idempotency, cooldowns and abuse counters. TTL cleans it up. ─────
    const table = new dynamodb.Table(this, 'Table', {
      tableName: 'blog-newsletter',
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'ttl',
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // ── Copy of every generated edition ─────────────────────────────────────────
    const bucket = new s3.Bucket(this, 'Editions', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const secretArn = `arn:aws:ssm:${this.region}:${this.account}:parameter${SECRET_PARAM}`;
    const sharedEnv = {
      SITE_URL,
      CONTACT_LIST: contactList.contactListName,
      CONFIG_SET: configSet.name,
      FROM_ADDRESS,
      TABLE: table.tableName,
      BUCKET: bucket.bucketName,
      SECRET_PARAM,
    };
    const code = lambda.Code.fromAsset(path.join(__dirname, '..', 'lambda'));
    const runtime = lambda.Runtime.NODEJS_26_X;
    const contactListArn = `arn:aws:ses:${this.region}:${this.account}:contact-list/${contactList.contactListName}`;
    const sendPolicy = new iam.PolicyStatement({
      actions: ['ses:SendEmail'],
      resources: [identityArn, `arn:aws:ses:${this.region}:${this.account}:configuration-set/${configSet.name}`],
    });
    const secretPolicy = new iam.PolicyStatement({ actions: ['ssm:GetParameter'], resources: [secretArn] });

    // ── Public API: subscribe, confirm, unsubscribe ─────────────────────────────
    // Named blog-*: the central monitoring of the account (aws-observability) picks it up.
    const apiFn = new lambda.Function(this, 'ApiFunction', {
      functionName: 'blog-newsletter-api',
      runtime,
      architecture: lambda.Architecture.ARM_64,
      handler: 'api.handler',
      code,
      memorySize: 128,
      timeout: cdk.Duration.seconds(10),
      environment: { ...sharedEnv, HOURLY_CONFIRMATION_CAP: '40' },
    });
    apiFn.addToRolePolicy(sendPolicy);
    apiFn.addToRolePolicy(secretPolicy);
    apiFn.addToRolePolicy(new iam.PolicyStatement({ actions: ['ses:GetContact', 'ses:CreateContact', 'ses:UpdateContact', 'ses:DeleteContact'], resources: [contactListArn] }));
    table.grantReadWriteData(apiFn);

    const httpApi = new apigw.HttpApi(this, 'Api', {
      apiName: 'blog-newsletter-api',
      corsPreflight: {
        allowOrigins: [SITE_URL, `https://${DOMAIN}`, 'http://localhost:4000'],
        allowMethods: [apigw.CorsHttpMethod.POST, apigw.CorsHttpMethod.OPTIONS],
        allowHeaders: ['Content-Type'],
        maxAge: cdk.Duration.hours(1),
      },
    });
    const integration = new integrations.HttpLambdaIntegration('ApiIntegration', apiFn);
    for (const route of ['/subscribe', '/confirm', '/unsubscribe']) {
      httpApi.addRoutes({ path: route, methods: [apigw.HttpMethod.POST], integration });
    }
    // Hard ceiling on abuse and on cost: 5 requests/s sustained, bursts of 10.
    httpApi.defaultStage.node.defaultChild.addPropertyOverride('DefaultRouteSettings', { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 10 });

    // ── Monthly digest ──────────────────────────────────────────────────────────
    const digestFn = new lambda.Function(this, 'DigestFunction', {
      functionName: 'blog-newsletter-digest',
      runtime,
      architecture: lambda.Architecture.ARM_64,
      handler: 'digest.handler',
      code,
      memorySize: 256,
      timeout: cdk.Duration.minutes(15),
      environment: { ...sharedEnv, API_URL: httpApi.apiEndpoint, OWNER_EMAIL: props.ownerEmail || '', MAX_RECIPIENTS: '2000' },
    });
    digestFn.addToRolePolicy(sendPolicy);
    digestFn.addToRolePolicy(secretPolicy);
    digestFn.addToRolePolicy(new iam.PolicyStatement({ actions: ['ses:ListContacts'], resources: [contactListArn] }));
    digestFn.addToRolePolicy(new iam.PolicyStatement({ actions: ['ses:GetAccount'], resources: ['*'] }));
    table.grantReadWriteData(digestFn);
    bucket.grantPut(digestFn);
    // The same month can be retried safely (per-recipient idempotency), so one automatic retry is enough.
    new lambda.EventInvokeConfig(this, 'DigestInvokeConfig', { function: digestFn, retryAttempts: 1, maxEventAge: cdk.Duration.hours(1) });

    const schedulerRole = new iam.Role(this, 'SchedulerRole', { assumedBy: new iam.ServicePrincipal('scheduler.amazonaws.com') });
    digestFn.grantInvoke(schedulerRole);
    new scheduler.CfnSchedule(this, 'MonthlySchedule', {
      name: 'blog-newsletter-monthly',
      description: 'PlayingAWS Monthly Digest: day 3 of each month, 10:00 Europe/Madrid',
      scheduleExpression: 'cron(0 10 3 * ? *)',
      scheduleExpressionTimezone: 'Europe/Madrid',
      flexibleTimeWindow: { mode: 'OFF' },
      target: { arn: digestFn.functionArn, roleArn: schedulerRole.roleArn, input: JSON.stringify({ mode: 'send' }) },
    });

    // ── CI/CD: GitHub Actions deploys from main through OIDC, with no stored keys. ──
    // The role can only assume the CDK bootstrap roles, which hold the real permissions.
    const githubOidc = `arn:aws:iam::${this.account}:oidc-provider/token.actions.githubusercontent.com`;
    const deployRole = new iam.Role(this, 'GithubDeployRole', {
      roleName: 'blog-newsletter-github-deploy',
      assumedBy: new iam.WebIdentityPrincipal(githubOidc, {
        StringEquals: {
          'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
          'token.actions.githubusercontent.com:sub': GITHUB_OIDC_SUBJECT,
        },
      }),
      maxSessionDuration: cdk.Duration.hours(1),
    });
    deployRole.addToPolicy(new iam.PolicyStatement({ actions: ['sts:AssumeRole'], resources: [`arn:aws:iam::${this.account}:role/cdk-hnb659fds-*-role-${this.account}-${this.region}`] }));
    deployRole.addToPolicy(new iam.PolicyStatement({ actions: ['ssm:GetParameter'], resources: [`arn:aws:ssm:${this.region}:${this.account}:parameter/cdk-bootstrap/hnb659fds/version`] }));
    new cdk.CfnOutput(this, 'GithubDeployRoleArn', { value: deployRole.roleArn, description: 'Value of the AWS_ROLE_FOR_GITHUB_DEPLOYMENTS repository variable' });

    // ── Deliverability: DMARC and a custom MAIL FROM (SPF aligned with the domain) ──
    const zone = route53.HostedZone.fromHostedZoneAttributes(this, 'Zone', { hostedZoneId: HOSTED_ZONE_ID, zoneName: DOMAIN });
    new route53.TxtRecord(this, 'Dmarc', { zone, recordName: `_dmarc.${DOMAIN}`, values: ['v=DMARC1; p=quarantine; adkim=r; aspf=r; pct=100'] });
    new route53.MxRecord(this, 'MailFromMx', { zone, recordName: MAIL_FROM_DOMAIN, values: [{ priority: 10, hostName: `feedback-smtp.${this.region}.amazonses.com` }] });
    new route53.TxtRecord(this, 'MailFromSpf', { zone, recordName: MAIL_FROM_DOMAIN, values: ['v=spf1 include:amazonses.com ~all'] });

    // ── Alerts: only what aws-observability does not see (sender reputation). ──
    // Lambda errors, API 5xx and DynamoDB throttling are covered by its router and daily health
    // check for names starting with blog-. Cost is covered by the account budget.
    const alerts = sns.Topic.fromTopicArn(this, 'CentralAlerts', `arn:aws:sns:${this.region}:${this.account}:${CENTRAL_ALERTS_TOPIC}`);
    const reputationAlarm = (name, metricName, threshold) => new cloudwatch.Alarm(this, name, {
      alarmName: `blog-newsletter-${metricName}`,
      metric: new cloudwatch.Metric({ namespace: 'AWS/SES', metricName, statistic: 'Maximum', period: cdk.Duration.hours(1) }),
      threshold,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    }).addAlarmAction(new cwActions.SnsAction(alerts));
    reputationAlarm('BounceAlarm', 'Reputation.BounceRate', 0.04); // SES reviews the account at 5%
    reputationAlarm('ComplaintAlarm', 'Reputation.ComplaintRate', 0.0008); // SES reviews the account at 0.1%

    new cdk.CfnOutput(this, 'ApiUrl', { value: httpApi.apiEndpoint, description: 'Newsletter API: goes into _config.yml (newsletter.api_url)' });
    new cdk.CfnOutput(this, 'DigestFunctionName', { value: digestFn.functionName });
    new cdk.CfnOutput(this, 'EditionsBucket', { value: bucket.bucketName });
  }
}

module.exports = { NewsletterStack };
