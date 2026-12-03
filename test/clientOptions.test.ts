// Copyright (c) Microsoft Corporation.
// Licensed under the MIT license.

import * as chai from "chai";
import chaiAsPromised from "chai-as-promised";
import { createHttpHeaders, RestError } from "@azure/core-rest-pipeline";
import type { HttpClient, PipelineRetryOptions } from "@azure/core-rest-pipeline";
import { ConfigurationClientManager } from "../src/configurationClientManager.js";
import { createMockedConnectionString, sinon } from "./utils/testHelper.js";

chai.use(chaiAsPromised);
const assert = chai.assert;

describe("custom client options", function () {
    const respondWith500: HttpClient["sendRequest"] = async (request) => ({
        request,
        status: 500,
        headers: createHttpHeaders()
    });

    async function countAttempts(sendRequest: HttpClient["sendRequest"], retryOptions?: PipelineRetryOptions): Promise<number> {
        const send = sinon.spy(sendRequest);
        const manager = new ConfigurationClientManager(createMockedConnectionString(), {
            replicaDiscoveryEnabled: false,
            clientOptions: {
                httpClient: { sendRequest: send },
                retryOptions: { retryDelayInMs: 0, ...retryOptions }
            }
        });
        await manager.init();
        const [{ client }] = await manager.getClients();

        // Count retries for one SDK request, independently of the provider's startup retry loop.
        await assert.isRejected(client.getConfigurationSetting({ key: "test" }), RestError);
        return send.callCount;
    }

    it("should retry 2 times by default", async () => {
        assert.equal(await countAttempts(respondWith500), 3);
    });

    it("should override default retry options", async () => {
        assert.equal(await countAttempts(respondWith500, { maxRetries: 0 }), 1);
        assert.equal(await countAttempts(respondWith500, { maxRetries: 1 }), 2);
    });

    it("should retry on DNS failure", async () => {
        const attempts = await countAttempts(async () => {
            throw new RestError("DNS lookup failed", { code: "ENOTFOUND" });
        });
        assert.equal(attempts, 3);
    });
});
