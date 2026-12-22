'use strict';

const cdk = require('aws-cdk-lib');
const { NewsletterStack } = require('./newsletter-stack');

const app = new cdk.App();

new NewsletterStack(app, 'blog-newsletter', {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: 'eu-west-1' },
  ownerEmail: process.env.OWNER_EMAIL,
});

cdk.Tags.of(app).add('project', 'playingaws-newsletter');
cdk.Tags.of(app).add('environment', 'prod');
cdk.Tags.of(app).add('iac', 'cdk');
cdk.Tags.of(app).add('type', 'serverless');
cdk.Tags.of(app).add('version', require('../package.json').version);
cdk.Tags.of(app).add('repository', 'blog-web-code');
