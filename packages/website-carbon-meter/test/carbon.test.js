import test from "node:test";
import assert from "node:assert/strict";

import CarbonMeter from "../lib/carbon.js";

test("CO2.js calculates and reports browser emissions", async () => {
    const storage = new Map();
    const mockStorage = {
        getItem(key) {
            return storage.has(key) ? storage.get(key) : null;
        },
        setItem(key, value) {
            storage.set(key, String(value));
        }
    };

    globalThis.window = {
        sessionStorage: mockStorage,
        localStorage: mockStorage
    };
    globalThis.performance = {
        getEntriesByType(type) {
            if (type === "navigation") {
                return [{
                    transferSize: 1000000,
                    toJSON() {
                        return { transferSize: 1000000, name: "test-navigation" };
                    }
                }];
            }
            return [];
        }
    };
    globalThis.PerformanceObserver = class {
        observe() {}
    };
    globalThis.fetch = async () => ({
        json: async () => ({
            Start: Date.now(),
            Interval: 600000,
            Ratings: [400]
        })
    });

    const meter = new CarbonMeter("de");
    const result = await new Promise((resolve, reject) => {
        meter.onMetering((total, lastRequest) => {
            resolve({ total, lastRequest });
        });
        meter.start();
        setTimeout(() => reject(new Error("Meter did not report emissions")), 1000);
    });

    assert.equal(typeof result.total, "number");
    assert.equal(typeof result.lastRequest, "number");
    assert.ok(result.lastRequest > 0);
    assert.ok(result.total >= result.lastRequest);
});
