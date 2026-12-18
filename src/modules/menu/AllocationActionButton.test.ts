import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AllocationActionButton } from './AllocationActionButton';

// 17/12/2026 (demande de Pacifique, « chargement officiel partout ») : le mot caché « Chargement... » est remplacé
// par le chargement officiel en petit (ButtonLoading) avec une description précise. Le libellé garde sa place.
describe('bouton asynchrone de répartition', () => {
  const props = { children: 'Exporter PDF', busyLabel: 'Génération du PDF…', busyShortLabel: 'PDF…' };
  it('garde le libellé en place pendant le chargement et annonce la description précise', () => {
    const idle = renderToStaticMarkup(createElement(AllocationActionButton, props));
    const busy = renderToStaticMarkup(createElement(AllocationActionButton, { ...props, busy: true }));
    for (const html of [idle, busy]) {
      expect(html).toContain('min-h-11');
      expect(html).toContain('Exporter PDF');
    }
    expect(busy).toContain('data-testid="button-loading"');
    expect(busy).toContain('<span class="sr-only">Génération du PDF…</span>');
    expect(busy).toContain('class="invisible');
    expect(busy).toContain('disabled=""'); expect(busy).toContain('aria-busy="true"');
    expect(busy).not.toContain('Chargement...');
    expect(idle).not.toContain('button-loading');
    expect(idle).not.toContain('disabled=""'); expect(idle).toContain('aria-busy="false"');
  });
});
