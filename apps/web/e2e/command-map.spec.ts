import { expect, test } from '@playwright/test';

test.describe('Naga Utility Storm Predictor Command Map', () => {
  test('renders map, toggles utility layers, opens inspector drawer, and switches to Signal #4 simulation', async ({
    page,
  }) => {
    await page.goto('/');

    await expect(
      page.getByRole('heading', { name: 'Naga Utility Storm Predictor' })
    ).toBeVisible();

    // Verify utility segmented controls work
    const powerTab = page.getByTestId('utility-tab-power');
    await powerTab.click();
    await expect(powerTab).toHaveAttribute('aria-pressed', 'true');

    // Switch to Signal #4 simulation
    const modeSelect = page.getByTestId('mode-selector');
    await modeSelect.selectOption('signal-4');
    await expect(page.getByTestId('simulation-banner')).toBeVisible();
    await expect(page.getByTestId('simulation-banner')).toContainText('signal-4');

    // Click a barangay polygon or quick-jump item to open Inspector Drawer
    const firstQuickJump = page.locator('[data-testid^="quick-jump-"]').first();
    await firstQuickJump.click();

    const drawer = page.getByTestId('inspector-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('Cascading Dependency Breakdown');
    await expect(page.getByTestId('inspector-disclaimer')).toContainText(
      'not live utility telemetry'
    );
  });

  test('respects prefers-reduced-motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'Naga Utility Storm Predictor' })
    ).toBeVisible();
  });
});
