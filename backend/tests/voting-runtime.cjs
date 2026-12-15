const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

function sourceLambdaCode() {
    const template = fs.readFileSync(path.join(__dirname, "../voting-stack.yaml"), "utf8");
    return template.split(/ZipFile: \|\r?\n/)[1].split(/\r?\n  VoteApi:/)[0].split(/\r?\n/).map(line => line.startsWith("          ") ? line.slice(10) : line).join("\n");
}

function lambdaHarness(userId = "1", options = {}) {
    const code = process.env.GOYOUNGO_VOTING_CODE
        ? fs.readFileSync(process.env.GOYOUNGO_VOTING_CODE, "utf8")
        : sourceLambdaCode();
    const objects = new Map();
    const records = options.records || new Map();
    const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
    function passes(input, item) {
        const expression = input.ConditionExpression;
        if (!expression) return true;
        const names = input.ExpressionAttributeNames || {}, values = input.ExpressionAttributeValues || {};
        return expression.split(/\s+AND\s+/).every(clause => {
            const absent = /^attribute_not_exists\(([^)]+)\)$/.exec(clause);
            if (absent) return !item || !Object.hasOwn(item, names[absent[1]] || absent[1]);
            const match = /^(#[\w]+|\w+)\s*(=|>=)\s*(:\w+)$/.exec(clause);
            if (!match) throw new Error('Unsupported test condition: ' + clause);
            const actual = item && item[names[match[1]] || match[1]], expected = values[match[3]];
            return match[2] === '=' ? actual === expected : actual >= expected;
        });
    }
    function update(input, current) {
        const item = { ...current, ...input.Key }, names = input.ExpressionAttributeNames || {}, values = input.ExpressionAttributeValues || {};
        for (const section of input.UpdateExpression.matchAll(/\b(SET|ADD)\s+(.+?)(?=\s+(?:SET|ADD)\s+|$)/g)) {
            for (const clause of section[2].split(/,\s*/)) {
                const match = /^(#[\w]+|\w+)\s*(?:=\s*)?(:\w+)$/.exec(clause);
                if (!match) throw new Error('Unsupported test update: ' + clause);
                const key = names[match[1]] || match[1];
                item[key] = section[1] === 'ADD' ? Number(item[key] || 0) + values[match[2]] : values[match[2]];
            }
        }
        return item;
    }
    class PutObjectCommand { constructor(input) { this.input = input; } }
    class GetObjectCommand { constructor(input) { this.input = input; } }
    class Command { constructor(input) { this.input = input; } }
    class GetCommand extends Command {}
    class BatchGetCommand extends Command {}
    class QueryCommand extends Command {}
    class TransactWriteCommand extends Command {}
    class S3Client {
        async send(command) {
            if (command instanceof PutObjectCommand) { objects.set(command.input.Key, command.input); return {}; }
            const object = objects.get(command.input.Key);
            if (!object) throw Object.assign(new Error("missing"), { name: "NoSuchKey" });
            return { ContentLength: object.Body.length, Body: { transformToByteArray: async () => object.Body, transformToString: async () => object.Body.toString("utf8") } };
        }
    }
    const sandbox = {
        exports: {}, Buffer, URL, Set, console, AbortSignal,
        process: { env: { VOTE_TABLE_NAME: "test-table", SEASON_PHOTO_BUCKET: "test-bucket", KAKAO_APP_ID: "1470643", VOTE_HMAC_SECRET: "x".repeat(32), ADMIN_KAKAO_USER_IDS: "1" } },
        fetch: async () => ({ ok: true, text: async () => JSON.stringify({ id: +userId, app_id: 1470643, expires_in: options.expiresIn ?? 3600 }) }),
        require: name => {
            if (name === "node:crypto") return require(name);
            if (name === "@aws-sdk/client-s3") return { S3Client, PutObjectCommand, GetObjectCommand };
            if (name === "@aws-sdk/client-dynamodb") return { DynamoDBClient: Command };
            if (name === "@aws-sdk/lib-dynamodb") return {
                DynamoDBDocumentClient: { from: () => ({ send: async command => {
                    if (command instanceof GetCommand) return { Item: clone(records.get(command.input.Key.pk + "|" + command.input.Key.sk)) };
                    if (command instanceof BatchGetCommand) {
                        const request = command.input.RequestItems["test-table"];
                        return { Responses: { "test-table": request.Keys.map(key => clone(records.get(key.pk + "|" + key.sk))).filter(Boolean) } };
                    }
                    if (command instanceof QueryCommand) {
                        const input = command.input, values = input.ExpressionAttributeValues;
                        const pk = values[':pk'], prefix = values[':prefix'] || 'AUDIT#';
                        let items = Array.from(records.values()).filter(item => item.pk === pk && item.sk.startsWith(prefix)).sort((a, b) => b.sk.localeCompare(a.sk));
                        if (input.ScanIndexForward) items.reverse();
                        if (input.ExclusiveStartKey) items = items.filter(item => input.ScanIndexForward ? item.sk > input.ExclusiveStartKey.sk : item.sk < input.ExclusiveStartKey.sk);
                        const page = items.slice(0, input.Limit || items.length);
                        const last = items.length > page.length ? page.at(-1) : null;
                        return { Items: clone(page.filter(item => !input.FilterExpression || item.status === values[':visible'])), ...(last ? { LastEvaluatedKey: { pk: last.pk, sk: last.sk } } : {}) };
                    }
                    if (command instanceof TransactWriteCommand) {
                        if (options.cancelNext) { options.cancelNext = false; throw Object.assign(new Error('conflict'), { name: 'TransactionCanceledException' }); }
                        const operations = command.input.TransactItems;
                        for (const operation of operations) {
                            const input = operation.Put || operation.Update || operation.Delete || operation.ConditionCheck;
                            const key = input.Item || input.Key;
                            if (!passes(input, records.get(key.pk + '|' + key.sk))) throw Object.assign(new Error('conflict'), { name: 'TransactionCanceledException' });
                        }
                        for (const operation of operations) {
                            const input = operation.Put || operation.Update || operation.Delete || operation.ConditionCheck;
                            const key = input.Item || input.Key, id = key.pk + '|' + key.sk;
                            if (operation.Delete) records.delete(id);
                            else if (operation.Put) records.set(id, clone(input.Item));
                            else if (operation.Update) records.set(id, clone(update(input, records.get(id))));
                        }
                    }
                    return {};
                } }) },
                BatchGetCommand, GetCommand, QueryCommand, TransactWriteCommand
            };
            throw new Error("Unexpected import " + name);
        }
    };
    if (options.clock) {
        sandbox.Date = class extends Date {
            constructor(...args) { super(...(args.length ? args : [options.clock.now])); }
            static now() { return options.clock.now; }
        };
    }
    vm.createContext(sandbox);
    vm.runInContext(code + "\nexports.validateSeasonItems = validateSeasonItems;", sandbox);
    return { api: sandbox.exports, objects, records };
}

module.exports = { sourceLambdaCode, lambdaHarness };
