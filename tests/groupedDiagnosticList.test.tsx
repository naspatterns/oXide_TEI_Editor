/**
 * GroupedDiagnosticList (v0.5.2) — the grouped problems list shared by the
 * status bar's problems dialog and the corpus Problems panel.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import { GroupedDiagnosticList } from '../src/components/Diagnostics/GroupedDiagnosticList';
import type { ValidationError } from '../src/types/schema';

afterEach(cleanup);

const d = (message: string, line: number, column = 1): ValidationError => ({
  message,
  line,
  column,
  severity: 'error',
});

describe('GroupedDiagnosticList', () => {
  it('a single occurrence is a plain row that navigates', () => {
    const onSelect = vi.fn();
    const only = d('Unknown element <bar>', 4, 2);
    render(<GroupedDiagnosticList errors={[only]} onSelect={onSelect} label="Problems" />);
    const row = screen.getByRole('button', { name: /Ln 4, Col 2.*Unknown element <bar>/ });
    expect(row.getAttribute('aria-expanded')).toBeNull();
    fireEvent.click(row);
    expect(onSelect).toHaveBeenCalledWith(only);
  });

  it('repeats collapse into one disclosure with a count; expanding shows every location', () => {
    const onSelect = vi.fn();
    const errors = [
      d('Unknown element <foo>', 3),
      d('Unknown element <bar>', 5),
      d('Unknown element <foo>', 9, 4),
    ];
    render(<GroupedDiagnosticList errors={errors} onSelect={onSelect} label="Problems" />);

    const header = screen.getByRole('button', { name: /Unknown element <foo>.*2 occurrences/ });
    expect(header.getAttribute('aria-expanded')).toBe('false');
    // Collapsed: the individual <foo> locations are not rendered.
    expect(screen.queryByRole('button', { name: /Ln 9, Col 4/ })).toBeNull();

    fireEvent.click(header);
    expect(header.getAttribute('aria-expanded')).toBe('true');
    const region = document.getElementById(header.getAttribute('aria-controls')!)!;
    const locations = within(region).getAllByRole('button');
    expect(locations.map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([
      'Ln 3, Col 1: Unknown element <foo>',
      'Ln 9, Col 4: Unknown element <foo>',
    ]);
    fireEvent.click(locations[1]);
    expect(onSelect).toHaveBeenCalledWith(errors[2]);

    fireEvent.click(header);
    expect(header.getAttribute('aria-expanded')).toBe('false');
  });

  it('shows the full message for a location when it carries more than the group label', () => {
    const errors = [
      d('<p> is not allowed here in <div>; expected <head>', 2),
      d('<p> is not allowed here in <div>; expected <div>', 8),
    ];
    render(<GroupedDiagnosticList errors={errors} onSelect={() => {}} label="Problems" />);
    fireEvent.click(
      screen.getByRole('button', { name: /<p> is not allowed here in <div>.*2 occurrences/ }),
    );
    expect(screen.getByText('<p> is not allowed here in <div>; expected <head>')).toBeTruthy();
    expect(screen.getByText('<p> is not allowed here in <div>; expected <div>')).toBeTruthy();
  });

  // 1,001 buttons through jsdom's accessibility queries: ~1.5 s alone, past
  // the 5 s default under coverage on a loaded machine (seen on v0.8.1 too).
  it(
    'renders 1,000 diagnostics of one kind as one row until expanded, then all of them',
    { timeout: 20_000 },
    () => {
      const errors = Array.from({ length: 1000 }, (_, i) => d('Unknown element <foo>', i + 1));
      render(<GroupedDiagnosticList errors={errors} onSelect={() => {}} label="Problems" />);
      expect(screen.getAllByRole('button')).toHaveLength(1);
      fireEvent.click(screen.getByRole('button', { name: /1000 occurrences/ }));
      expect(screen.getAllByRole('button')).toHaveLength(1001);
    },
  );

  it('uses the given location format (Problems panel style)', () => {
    render(
      <GroupedDiagnosticList
        errors={[d('X', 12)]}
        onSelect={() => {}}
        label="Problems"
        formatLocation={(e) => `:${e.line}`}
        itemTitle={(e) => `a.xml:${e.line}`}
      />,
    );
    expect(screen.getByText(':12')).toBeTruthy();
    expect(screen.getByTitle('a.xml:12')).toBeTruthy();
  });
});
