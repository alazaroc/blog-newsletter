'use strict';

// Thin wrappers over the AWS SDK (bundled in the Lambda runtime). Everything
// with logic lives in the handlers and is tested with a fake of this object.

const {
  SESv2Client, SendEmailCommand, GetAccountCommand, CreateContactCommand, UpdateContactCommand,
  GetContactCommand, DeleteContactCommand, ListContactsCommand,
} = require('@aws-sdk/client-sesv2');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, PutCommand, GetCommand, UpdateCommand, DeleteCommand } = require('@aws-sdk/lib-dynamodb');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const { SSMClient, GetParameterCommand } = require('@aws-sdk/client-ssm');
const { TOPIC_BY_LANG, LANGS } = require('./config');

const isCode = (error, ...codes) => codes.includes(error.name) || codes.includes(error.__type);

function createAws(env) {
  const ses = new SESv2Client({});
  const db = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });
  const s3 = new S3Client({});
  const ssm = new SSMClient({});
  const listName = env.CONTACT_LIST;
  let cachedSecret;

  const topicPreferences = (lang) => LANGS.map((l) => ({ TopicName: TOPIC_BY_LANG[l], SubscriptionStatus: l === lang ? 'OPT_IN' : 'OPT_OUT' }));

  return {
    async secret() {
      cachedSecret ||= (await ssm.send(new GetParameterCommand({ Name: env.SECRET_PARAM, WithDecryption: true }))).Parameter.Value;
      return cachedSecret;
    },

    contacts: {
      async isSubscribed(email) {
        try {
          const { Contact } = await ses.send(new GetContactCommand({ ContactListName: listName, EmailAddress: email }));
          return (Contact.TopicPreferences || []).some((t) => t.SubscriptionStatus === 'OPT_IN');
        } catch (error) {
          if (isCode(error, 'NotFoundException')) return false;
          throw error;
        }
      },
      async subscribe(email, lang, attributes) {
        const input = { ContactListName: listName, EmailAddress: email, TopicPreferences: topicPreferences(lang), UnsubscribeAll: false, AttributesData: JSON.stringify(attributes) };
        try {
          await ses.send(new CreateContactCommand(input));
        } catch (error) {
          if (!isCode(error, 'AlreadyExistsException')) throw error;
          await ses.send(new UpdateContactCommand(input));
        }
      },
      async remove(email) {
        try {
          await ses.send(new DeleteContactCommand({ ContactListName: listName, EmailAddress: email }));
        } catch (error) {
          if (!isCode(error, 'NotFoundException')) throw error;
        }
      },
      async listConfirmed(lang) {
        const emails = [];
        let token;
        do {
          const page = await ses.send(new ListContactsCommand({
            ContactListName: listName,
            PageSize: 100,
            NextToken: token,
            Filter: { FilteredStatus: 'OPT_IN', TopicFilter: { TopicName: TOPIC_BY_LANG[lang] } },
          }));
          emails.push(...(page.Contacts || []).filter((c) => !c.UnsubscribeAll).map((c) => c.EmailAddress));
          token = page.NextToken;
        } while (token);
        return emails;
      },
    },

    mail: {
      async send({ to, subject, html, text, headers = [], configSet = true }) {
        const response = await ses.send(new SendEmailCommand({
          FromEmailAddress: env.FROM_ADDRESS,
          Destination: { ToAddresses: [to] },
          ConfigurationSetName: configSet ? env.CONFIG_SET : undefined,
          Content: {
            Simple: {
              Subject: { Data: subject, Charset: 'UTF-8' },
              Body: { Html: { Data: html, Charset: 'UTF-8' }, ...(text && { Text: { Data: text, Charset: 'UTF-8' } }) },
              Headers: headers.length ? headers : undefined,
            },
          },
        }));
        return response.MessageId;
      },
      async quota() {
        const account = await ses.send(new GetAccountCommand({}));
        return {
          production: Boolean(account.ProductionAccessEnabled),
          sendRate: account.SendQuota.MaxSendRate,
          remaining24h: account.SendQuota.Max24HourSend - account.SendQuota.SentLast24Hours,
        };
      },
    },

    db: {
      /** Creates the item only if it does not exist. Returns false when it already did. */
      async putOnce(pk, sk, attrs = {}, ttlSeconds) {
        try {
          await db.send(new PutCommand({
            TableName: env.TABLE,
            Item: { pk, sk, ...attrs, ...(ttlSeconds && { ttl: Math.floor(Date.now() / 1000) + ttlSeconds }) },
            ConditionExpression: 'attribute_not_exists(pk)',
          }));
          return true;
        } catch (error) {
          if (isCode(error, 'ConditionalCheckFailedException')) return false;
          throw error;
        }
      },
      async get(pk, sk) {
        return (await db.send(new GetCommand({ TableName: env.TABLE, Key: { pk, sk } }))).Item;
      },
      async remove(pk, sk) {
        await db.send(new DeleteCommand({ TableName: env.TABLE, Key: { pk, sk } }));
      },
      /** Overwrites attributes. When `expected` is given, only if `updatedAt` still has that value. */
      async update(pk, sk, attrs, expectedUpdatedAt) {
        const names = {};
        const values = {};
        const sets = Object.keys(attrs).map((key, i) => {
          names[`#k${i}`] = key;
          values[`:v${i}`] = attrs[key];
          return `#k${i} = :v${i}`;
        });
        try {
          await db.send(new UpdateCommand({
            TableName: env.TABLE,
            Key: { pk, sk },
            UpdateExpression: `SET ${sets.join(', ')}`,
            ExpressionAttributeNames: { ...names, ...(expectedUpdatedAt !== undefined && { '#cond': 'updatedAt' }) },
            ExpressionAttributeValues: { ...values, ...(expectedUpdatedAt !== undefined && { ':cond': expectedUpdatedAt }) },
            ...(expectedUpdatedAt !== undefined && { ConditionExpression: '#cond = :cond' }),
          }));
          return true;
        } catch (error) {
          if (isCode(error, 'ConditionalCheckFailedException')) return false;
          throw error;
        }
      },
      /** Adds 1 to a counter unless it reached `cap`. Returns false when the cap was hit. */
      async incrementCapped(pk, sk, cap, ttlSeconds) {
        try {
          await db.send(new UpdateCommand({
            TableName: env.TABLE,
            Key: { pk, sk },
            UpdateExpression: 'ADD #n :one SET #ttl = if_not_exists(#ttl, :ttl)',
            ConditionExpression: 'attribute_not_exists(#n) OR #n < :cap',
            ExpressionAttributeNames: { '#n': 'count', '#ttl': 'ttl' },
            ExpressionAttributeValues: { ':one': 1, ':cap': cap, ':ttl': Math.floor(Date.now() / 1000) + ttlSeconds },
          }));
          return true;
        } catch (error) {
          if (isCode(error, 'ConditionalCheckFailedException')) return false;
          throw error;
        }
      },
    },

    storage: {
      async put(key, body, contentType) {
        await s3.send(new PutObjectCommand({ Bucket: env.BUCKET, Key: key, Body: body, ContentType: contentType }));
      },
    },
  };
}

module.exports = { createAws };
