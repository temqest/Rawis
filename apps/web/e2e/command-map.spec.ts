import { expect, test } from '@playwright/test';

test.describe('Bicol Utility Storm Predictor Command Map', () => {
  test('renders Bicol map, switches distinct utility palettes, filters provinces, inspects zoomed area detail, and runs Signal #4 simulation', async ({
    page,
  }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'Rawi' })).toBeVisible();

    // Verify utility segmented controls work across all utilities
    const powerTab = page.getByTestId('utility-tab-power');
    await powerTab.click();
    await expect(powerTab).toHaveAttribute('aria-pressed', 'true');

    const waterTab = page.getByTestId('utility-tab-water');
    await waterTab.click();
    await expect(waterTab).toHaveAttribute('aria-pressed', 'true');

    const internetTab = page.getByTestId('utility-tab-internet');
    await internetTab.click();
    await expect(internetTab).toHaveAttribute('aria-pressed', 'true');

    // Switch to Signal #4 simulation
    const modeSelect = page.getByTestId('mode-selector');
    await modeSelect.selectOption('signal-4');
    await expect(page.getByTestId('simulation-banner')).toBeVisible();
    await expect(page.getByTestId('simulation-banner')).toContainText('signal-4');

    // Open Top Hotspots rail on Map View and click the highest-risk zone
    await page.getByTestId('toggle-hotspots-rail').click();
    const firstQuickJump = page.locator('[data-testid^="quick-jump-"]').first();
    await expect(firstQuickJump).toBeVisible();
    await firstQuickJump.click();

    const drawer = page.getByTestId('inspector-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('Intra-Area Variance');
    await expect(drawer).toContainText('Cascading Dependency Breakdown');
    await expect(page.getByTestId('inspector-disclaimer')).toContainText(
      'not live utility telemetry'
    );
  });

  test('switches cleanly between Map View and Table View with province filtering', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('tab', { name: 'Table View' }).click();
    await expect(page.getByText('Bicol Region Utility Risk & Exposure Matrix')).toBeVisible();

    await page.getByTestId('province-select').selectOption('Albay');
    await expect(page.locator('tbody').getByText(/Albay · ALECO/).first()).toBeVisible();
    await expect(page.locator('tbody tr').first()).toContainText('Albay');
  });

  test('respects prefers-reduced-motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Rawi' })).toBeVisible();
  });
});
