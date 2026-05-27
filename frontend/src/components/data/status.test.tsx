import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CircuitStatus, HealthStatus } from './status';

describe('status badges', () => {
  it('never styles unknown as healthy', () => {
    render(<HealthStatus health="unknown" />);
    expect(screen.getByText('Unknown')).toBeInTheDocument();
    expect(screen.queryByText('Healthy')).not.toBeInTheDocument();
  });

  it('labels health with text, not colour alone', () => {
    render(<HealthStatus health="healthy" />);
    expect(screen.getByText('Healthy')).toBeInTheDocument();
  });

  it('shows stale data as unknown', () => {
    render(<HealthStatus health="healthy" stale detail="12s ago" />);
    expect(screen.getByText(/Status unknown/)).toBeInTheDocument();
    expect(screen.queryByText('Healthy')).not.toBeInTheDocument();
  });

  it('labels circuit states', () => {
    render(<CircuitStatus circuit="half_open" />);
    expect(screen.getByText('Half-open')).toBeInTheDocument();
  });
});
