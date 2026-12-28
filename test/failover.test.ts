// Copyright (c) Microsoft Corporation.
// Licensed under the MIT license.

/* eslint-disable @typescript-eslint/no-unused-expressions */
import * as chai from "chai";
import chaiAsPromised from "chai-as-promised";
import * as sinon from "sinon";
import { Resolver } from "dns/promises";
chai.use(chaiAsPromised);
const expect = chai.expect;
import { load } from "../src/index.js";
import { createMockedConnectionString, createMockedFeatureFlag, createMockedKeyValue, mockConfigurationManagerGetClients, restoreMocks } from "./utils/testHelper.js";
import { ConfigurationClientManager, getValidDomain, isValidEndpoint } from "../src/configurationClientManager.js";

const mockedKVs = [{
    key: "app.settings.fontColor",
    value: "red",
}, {
    key: "app.settings.fontSize",
    value: "40",
}].map(createMockedKeyValue);

const mockedFeatureFlags = [{
    key: "app.settings.fontColor",
    value: "red",
}].map(createMockedKeyValue).concat([
    createMockedFeatureFlag("Beta", { enabled: true }),
    createMockedFeatureFlag("Alpha_1", { enabled: true }),
    createMockedFeatureFlag("Alpha_2", { enabled: false }),
]);

describe("failover", function () {

    afterEach(() => {
        restoreMocks();
    });

    it("should failover to replica and load key values from config store", async () => {
        const isFailoverable = true;
        mockConfigurationManagerGetClients([], isFailoverable, mockedKVs);

        const connectionString = createMockedConnectionString();
        // replicaDiscoveryEnabled is default to true
        const settings = await load(connectionString);
        expect(settings).not.undefined;
        expect(settings.get("app.settings.fontColor")).eq("red");
        expect(settings.get("app.settings.fontSize")).eq("40");
    });

    it("should failover to replica and load feature flags from config store", async () => {
        const isFailoverable = true;
        mockConfigurationManagerGetClients([], isFailoverable, mockedFeatureFlags);

        const connectionString = createMockedConnectionString();
        // replicaDiscoveryEnabled is default to true
        const settings = await load(connectionString, {
            featureFlagOptions: {
                enabled: true,
                selectors: [{
                    keyFilter: "*"
                }]
            }
        });
        expect(settings).not.undefined;
        expect(settings.get("feature_management")).not.undefined;
        expect(settings.get<any>("feature_management").feature_flags).not.undefined;
    });

    it("should only return the static client when replica discovery fails", async () => {
        sinon.stub(Resolver.prototype, "resolveSrv").rejects(Object.assign(new Error("querySrv ESERVFAIL"), { code: "ESERVFAIL" }));

        const clientManager = new ConfigurationClientManager(createMockedConnectionString());
        await clientManager.init();
        const clients = await clientManager.getClients();

        expect(clients.map(client => client.endpoint)).deep.eq([clientManager.endpoint.origin]);
    });

    it("should validate endpoint", () => {
        const fakeHost = "fake.azconfig.io";
        const validDomain = getValidDomain(fakeHost);

        expect(isValidEndpoint("azure.azconfig.io", validDomain)).to.be.true;
        expect(isValidEndpoint("azure.privatelink.azconfig.io", validDomain)).to.be.true;
        expect(isValidEndpoint("azure-replica.azconfig.io", validDomain)).to.be.true;
        expect(isValidEndpoint("azure.badazconfig.io", validDomain)).to.be.false;
        expect(isValidEndpoint("azure.azconfigbad.io", validDomain)).to.be.false;
        expect(isValidEndpoint("azure.appconfig.azure.com", validDomain)).to.be.false;
        expect(isValidEndpoint("azure.azconfig.bad.io", validDomain)).to.be.false;

        const fakeHost2 = "foobar.appconfig.azure.com";
        const validDomain2 = getValidDomain(fakeHost2);

        expect(isValidEndpoint("azure.appconfig.azure.com", validDomain2)).to.be.true;
        expect(isValidEndpoint("azure.z1.appconfig.azure.com", validDomain2)).to.be.true;
        expect(isValidEndpoint("azure-replia.z1.appconfig.azure.com", validDomain2)).to.be.true; // Note: Typo "azure-replia"
        expect(isValidEndpoint("azure.privatelink.appconfig.azure.com", validDomain2)).to.be.true;
        expect(isValidEndpoint("azconfig.appconfig.azure.com", validDomain2)).to.be.true;
        expect(isValidEndpoint("azure.azconfig.io", validDomain2)).to.be.false;
        expect(isValidEndpoint("azure.badappconfig.azure.com", validDomain2)).to.be.false;
        expect(isValidEndpoint("azure.appconfigbad.azure.com", validDomain2)).to.be.false;

        const fakeHost3 = "foobar.azconfig-test.io";
        const validDomain3 = getValidDomain(fakeHost3);

        expect(isValidEndpoint("azure.azconfig-test.io", validDomain3)).to.be.false;
        expect(isValidEndpoint("azure.azconfig.io", validDomain3)).to.be.false;

        const fakeHost4 = "foobar.z1.appconfig-test.azure.com";
        const validDomain4 = getValidDomain(fakeHost4);

        expect(isValidEndpoint("foobar.z2.appconfig-test.azure.com", validDomain4)).to.be.false;
        expect(isValidEndpoint("foobar.appconfig-test.azure.com", validDomain4)).to.be.false;
        expect(isValidEndpoint("foobar.appconfig.azure.com", validDomain4)).to.be.false;
    });
});
/* eslint-enable @typescript-eslint/no-unused-expressions */
