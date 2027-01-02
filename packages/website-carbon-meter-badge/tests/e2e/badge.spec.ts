import { expect, test } from '@playwright/test';

test('renders a styled badge with positive CO2 emissions', async ({ page }) => {
    await page.addInitScript(() => {
        const now = Date.now().toString();
        sessionStorage.setItem('carbonMeter.totalEmission', '1.23');
        sessionStorage.setItem('carbonMeter.totalEmission.Updated', now);
        sessionStorage.setItem('carbonMeter.de.carbonIntensity', '100');
        sessionStorage.setItem('carbonMeter.de.carbonIntensity.Updated', now);
    });

    await page.goto('/tests/e2e/fixture.html');

    const badge = page.locator('carbon-meter-badge');
    const badgeBox = badge.locator('.badge');
    await expect(badgeBox).toBeVisible();
    await expect(badge.locator('.key')).toContainText('👣🌍');

    const value = badge.locator('.value');
    await expect.poll(async () => {
        const text = await value.innerText();
        const amount = text.match(/([\d.,]+)/)?.[1];
        return amount ? Number(amount.replace(/\./g, '').replace(',', '.')) : 0;
    }).toBeGreaterThan(0);
    await expect(value).toContainText('g CO₂');

    const visualProperties = await badgeBox.evaluate((element) => {
        const key = element.querySelector('.key')!;
        const value = element.querySelector('.value')!;
        const keyRect = key.getBoundingClientRect();
        const valueRect = value.getBoundingClientRect();
        return {
            display: getComputedStyle(element).display,
            borderRadius: getComputedStyle(element).borderRadius,
            keyBackground: getComputedStyle(key).backgroundColor,
            valueBackground: getComputedStyle(value).backgroundColor,
            keyTop: keyRect.top,
            valueTop: valueRect.top,
            keyRight: keyRect.right,
            valueLeft: valueRect.left,
        };
    });

    expect(visualProperties).toMatchObject({
        display: 'flex',
        borderRadius: '8px',
        keyBackground: 'rgb(240, 240, 240)',
        valueBackground: 'rgb(255, 255, 255)',
    });
    expect(visualProperties.valueTop).toBe(visualProperties.keyTop);
    expect(visualProperties.valueLeft).toBeGreaterThanOrEqual(visualProperties.keyRight);
});
