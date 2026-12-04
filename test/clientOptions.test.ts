// Copyright (c) Microsoft Corporation.
// Licensed under the MIT license.

/* eslint-disable @typescript-eslint/no-unused-expressions */
import * as chai from "chai";
import chaiAsPromised from "chai-as-promised";
chai.use(chaiAsPromised);
const expect = chai.expect;
import { load } from "../src/index.js";
import { createMockedConnectionString } from "./utils/testHelper.js";
import { createHttpHeaders } from "@azure/core-rest-pipeline";
import type { HttpClient, PipelineRequest, PipelineResponse } from "@azure/core-rest-pipeline";

// Replies 500 without sending the request, so retries are counted regardless of network or proxy settings.
class MockHttpClient implements HttpClient {
    count = 0;

    async sendRequest(request: PipelineRequest): Promise<PipelineResponse> {
        this.count++;
        return { request, status: 500, headers: createHttpHeaders() };
    }
    resetCount() {
        this.count = 0;
    }
}

class HttpRequestCountPolicy {
    count: number;
    name: string;

    constructor() {
        this.count = 0;
        this.name = "HttpRequestCountPolicy";
    }
    sendRequest(req, next) {
        this.count++;
        return next(req).then(resp => { resp.status = 500; return resp; });
    }
}

describe("custom client options", function () {

    const fakeEndpoint = "https://azure.azconfig.io";

    it("should retry 2 times by default", async () => {
        const httpClient = new MockHttpClient();
        const loadPromise = () => {
            return load(createMockedConnectionString(fakeEndpoint), {
                clientOptions: {
                    httpClient
                },
                startupOptions: {
                    timeoutInMs: 5_000
                }
            });
        };
        let error;
        try {
            await loadPromise();
        } catch (e) {
            error = e;
        }
        expect(error).not.undefined;
        expect(httpClient.count).eq(3);
    });

    it("should override default retry options", async () => {
        const httpClient = new MockHttpClient();
        const loadWithMaxRetries = (maxRetries: number) => {
            return load(createMockedConnectionString(fakeEndpoint), {
                clientOptions: {
                    httpClient,
                    retryOptions: {
                        maxRetries
                    }
                },
                startupOptions: {
                    timeoutInMs: 5_000
                }
            });
        };

        let error;
        try {
            error = undefined;
            await loadWithMaxRetries(0);
        } catch (e) {
            error = e;
        }
        expect(error).not.undefined;
        expect(httpClient.count).eq(1);

        httpClient.resetCount();
        try {
            error = undefined;
            await loadWithMaxRetries(1);
        } catch (e) {
            error = e;
        }
        expect(error).not.undefined;
        expect(httpClient.count).eq(2);
    });

    it("should retry on DNS failure", async () => {
        // Send real requests, which will fail with ENOTFOUND.
        const countPolicy = new HttpRequestCountPolicy();
        const loadPromise = () => {
            return load(createMockedConnectionString(fakeEndpoint), {
                clientOptions: {
                    additionalPolicies: [{
                        policy: countPolicy,
                        position: "perRetry"
                    }]
                },
                startupOptions: {
                    timeoutInMs: 5_000
                }
            });
        };
        let error;
        try {
            await loadPromise();
        } catch (e) {
            error = e;
        }
        expect(error).not.undefined;
        expect(countPolicy.count).eq(3);
    });
});
/* eslint-enable @typescript-eslint/no-unused-expressions */
