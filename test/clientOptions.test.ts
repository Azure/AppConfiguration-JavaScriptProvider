// Copyright (c) Microsoft Corporation.
// Licensed under the MIT license.

/* eslint-disable @typescript-eslint/no-unused-expressions */
import * as chai from "chai";
import chaiAsPromised from "chai-as-promised";
chai.use(chaiAsPromised);
const expect = chai.expect;
import { load } from "../src/index.js";
import { createMockedConnectionString } from "./utils/testHelper.js";
import type { PipelineRequest, SendRequest } from "@azure/core-rest-pipeline";
import nock from "nock";

class HttpRequestCountPolicy {
    count: number;
    name: string;

    constructor(private readonly log?: (message: string) => void) {
        this.count = 0;
        this.name = "HttpRequestCountPolicy";
    }
    sendRequest(req: PipelineRequest, next: SendRequest) {
        const attempt = ++this.count;
        this.log?.(`SDK attempt ${attempt} started`);
        return next(req).then(resp => {
            this.log?.(`SDK attempt ${attempt} received HTTP ${resp.status} before the test override`);
            resp.status = 500;
            return resp;
        }, (error: unknown) => {
            const name = error instanceof Error ? error.name : "unknown error";
            const code = error instanceof Error && "code" in error ? error.code : undefined;
            this.log?.(`SDK attempt ${attempt} failed: ${name}${typeof code === "string" ? ` (${code})` : ""}`);
            throw error;
        });
    }
    resetCount() {
        this.count = 0;
    }
}

describe("custom client options", function () {

    const fakeEndpoint = "https://azure.azconfig.io";
    let scope: nock.Scope;
    beforeEach(() => {
        // Thus here mock it to reply 500, in which case the retry mechanism works.
        scope = nock(fakeEndpoint).persist().get(() => true).reply(500);
    });

    afterEach(() => {
        nock.restore();
    });

    it("should retry 2 times by default", async () => {
        const start = Date.now();
        const trace: string[] = [];
        const log = (message: string) => {
            const elapsed = `+${Date.now() - start}ms`;
            trace.push(`${elapsed} ${message}`);
            console.info(`[default retry pid=${process.pid} ${elapsed}] ${message}`);
        };
        const onRequest = () => log("Nock matched a request");
        const onReplied = () => log("Nock replied with the configured HTTP 500");
        scope.on("request", onRequest);
        scope.on("replied", onReplied);
        log(`Nock active: ${nock.isActive()}`);
        const countPolicy = new HttpRequestCountPolicy(log);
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
        // When a proxy is configured (e.g. in OneBranch), the SDK sends requests through a proxy agent that nock cannot intercept.
        const savedProxyEnv = new Map<string, string>();
        for (const name of ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"]) {
            const value = process.env[name];
            if (value !== undefined) {
                savedProxyEnv.set(name, value);
                delete process.env[name];
            }
        }
        let error;
        try {
            await loadPromise();
        } catch (e) {
            error = e;
            log(`load() rejected after ${countPolicy.count} attempt(s)`);
        } finally {
            for (const [name, value] of savedProxyEnv) {
                process.env[name] = value;
            }
            scope.off("request", onRequest);
            scope.off("replied", onReplied);
        }
        const diagnostic = `Default retry trace: ${trace.join(" | ")}`;
        expect(error, diagnostic).not.undefined;
        expect(countPolicy.count, diagnostic).eq(3);
    });

    it("should override default retry options", async () => {
        const countPolicy = new HttpRequestCountPolicy();
        const loadWithMaxRetries = (maxRetries: number) => {
            return load(createMockedConnectionString(fakeEndpoint), {
                clientOptions: {
                    additionalPolicies: [{
                        policy: countPolicy,
                        position: "perRetry"
                    }],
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
        expect(countPolicy.count).eq(1);

        countPolicy.resetCount();
        try {
            error = undefined;
            await loadWithMaxRetries(1);
        } catch (e) {
            error = e;
        }
        expect(error).not.undefined;
        expect(countPolicy.count).eq(2);
    });

    it("should retry on DNS failure", async () => {
        nock.restore(); // stop mocking with 500 error but sending real requests which will fail with ENOTFOUND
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
