import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { tmpdir } from 'node:os';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const mimeTypes = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.map': 'application/json',
};

test('renders the badge correctly with positive CO2 emissions', { timeout: 60_000 }, async () => {
    const server = createServer(async (request, response) => {
        try {
            const requestPath = new URL(request.url, 'http://localhost').pathname;
            const relativePath = requestPath === '/' ? 'tests/e2e/fixture.html' : requestPath.slice(1);
            const filePath = resolve(packageRoot, relativePath);
            if (!filePath.startsWith(`${packageRoot}${sep}`)) {
                response.writeHead(404).end();
                return;
            }
            const fileContent = await readFile(filePath);
            response.writeHead(200, { 'content-type': mimeTypes[extname(filePath)] ?? 'application/octet-stream' });
            response.end(fileContent);
        } catch {
            response.writeHead(404).end();
        }
    });
    await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    const address = server.address();
    assert(address && typeof address !== 'string');

    const profile = await mkdtemp(resolve(tmpdir(), 'carbon-meter-chrome-'));
    const chrome = spawn(process.env.CHROME_BIN || 'google-chrome', [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        '--remote-debugging-port=0',
        `--user-data-dir=${profile}`,
        '--remote-allow-origins=*',
        '--lang=de-DE',
    ], { stdio: 'ignore' });
    let chromeError;
    chrome.on('error', (error) => { chromeError = error; });
    let socket;
    const pending = new Map();
    let nextId = 0;

    try {
        const activePortPath = resolve(profile, 'DevToolsActivePort');
        let activePort;
        for (let attempt = 0; attempt < 150; attempt++) {
            if (chromeError) {
                throw chromeError;
            }
            if (chrome.exitCode !== null) {
                throw new Error(`Chrome exited with code ${chrome.exitCode}`);
            }
            try {
                activePort = await readFile(activePortPath, 'utf8');
                break;
            } catch {
                await delay(100);
            }
        }
        assert(activePort, 'Chrome did not expose a DevTools endpoint');
        const [port, browserPath] = activePort.trim().split('\n');
        socket = new WebSocket(`ws://127.0.0.1:${port}${browserPath}`);
        await new Promise((resolveOpen, reject) => {
            socket.addEventListener('open', resolveOpen, { once: true });
            socket.addEventListener('error', reject, { once: true });
        });
        socket.addEventListener('message', ({ data }) => {
            const message = JSON.parse(data);
            if (message.id && pending.has(message.id)) {
                const { resolve: resolveCommand, reject: rejectCommand } = pending.get(message.id);
                pending.delete(message.id);
                if (message.error) {
                    rejectCommand(new Error(message.error.message));
                } else {
                    resolveCommand(message.result);
                }
            }
        });

        const send = (method, params = {}, sessionId) => new Promise((resolveCommand, rejectCommand) => {
            const id = ++nextId;
            pending.set(id, { resolve: resolveCommand, reject: rejectCommand });
            socket.send(JSON.stringify({ id, method, params, sessionId }));
        });
        const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
        const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
        await send('Page.enable', {}, sessionId);
        await send('Runtime.enable', {}, sessionId);
        await send('Page.addScriptToEvaluateOnNewDocument', {
            source: `
                const now = Date.now().toString();
                sessionStorage.setItem('carbonMeter.totalEmission', '1.23');
                sessionStorage.setItem('carbonMeter.totalEmission.Updated', now);
                sessionStorage.setItem('carbonMeter.de.carbonIntensity', '100');
                sessionStorage.setItem('carbonMeter.de.carbonIntensity.Updated', now);
            `,
        }, sessionId);
        await send('Page.navigate', { url: `http://127.0.0.1:${address.port}/` }, sessionId);

        const evaluate = async (expression) => {
            const { result, exceptionDetails } = await send('Runtime.evaluate', {
                expression,
                returnByValue: true,
            }, sessionId);
            if (exceptionDetails) {
                throw new Error(exceptionDetails.text);
            }
            return result.value;
        };

        let rendered;
        for (let attempt = 0; attempt < 150; attempt++) {
            rendered = await evaluate(`(() => {
                const badge = document.querySelector('carbon-meter-badge');
                const root = badge?.shadowRoot;
                const value = root?.querySelector('.value');
                const text = value?.innerText ?? '';
                const amount = text.match(/([\\d.,]+)/)?.[1];
                return {
                    text,
                    emissions: amount ? Number(amount.includes(',') ? amount.replace(',', '.') : amount) : 0,
                };
            })()`);
            if (rendered?.emissions > 0) {
                break;
            }
            await delay(100);
        }
        assert(rendered?.emissions > 0, `Expected positive CO2 emissions, got "${rendered?.text}"`);
        assert.match(rendered.text, /g CO₂/);

        const visualProperties = await evaluate(`(() => {
            const badge = document.querySelector('carbon-meter-badge');
            const root = badge?.shadowRoot;
            const container = root?.querySelector('.badge');
            const key = root?.querySelector('.key');
            const value = root?.querySelector('.value');
            if (!container || !key || !value || container.getClientRects().length === 0) return null;
            const keyRect = key.getBoundingClientRect();
            const valueRect = value.getBoundingClientRect();
            return {
                label: key.innerText,
                display: getComputedStyle(container).display,
                borderRadius: getComputedStyle(container).borderRadius,
                keyBackground: getComputedStyle(key).backgroundColor,
                valueBackground: getComputedStyle(value).backgroundColor,
                keyTop: keyRect.top,
                valueTop: valueRect.top,
                keyRight: keyRect.right,
                valueLeft: valueRect.left,
            };
        })()`);
        assert(visualProperties, 'Badge should be visible');
        assert.equal(visualProperties.label, '👣🌍');
        assert.equal(visualProperties.display, 'flex');
        assert.equal(visualProperties.borderRadius, '8px');
        assert.equal(visualProperties.keyBackground, 'rgb(240, 240, 240)');
        assert.equal(visualProperties.valueBackground, 'rgb(255, 255, 255)');
        assert.equal(visualProperties.valueTop, visualProperties.keyTop);
        assert(visualProperties.valueLeft >= visualProperties.keyRight, 'Badge label and value should be side by side');
    } finally {
        socket?.close();
        if (chrome.pid && chrome.exitCode === null && chrome.signalCode === null) {
            await new Promise((resolveExit) => {
                chrome.once('exit', resolveExit);
                chrome.kill('SIGTERM');
            });
        }
        await new Promise((resolveClose) => server.close(resolveClose));
        await rm(profile, { recursive: true, force: true });
    }
});
