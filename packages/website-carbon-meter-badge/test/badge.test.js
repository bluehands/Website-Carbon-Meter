import test from "node:test";
import assert from "node:assert/strict";

test("badge registers and renders updated emissions", async () => {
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

    const registry = new Map();
    globalThis.customElements = {
        define(name, ctor) {
            registry.set(name, ctor);
        },
        get(name) {
            return registry.get(name);
        }
    };
    globalThis.HTMLElement = class {
        constructor() {
            this.shadowRoot = null;
        }
        attachShadow() {
            this.shadowRoot = {
                innerHTML: ""
            };
            return this.shadowRoot;
        }
    };

    await import("../bundle/website-carbon-meter-badge.js");

    const Badge = registry.get("carbon-meter-badge");
    assert.ok(Badge);

    const badge = new Badge();
    badge.connectedCallback();
    await new Promise((resolve) => setTimeout(resolve, 100));

    assert.match(badge.shadowRoot.innerHTML, /g CO/);
});
