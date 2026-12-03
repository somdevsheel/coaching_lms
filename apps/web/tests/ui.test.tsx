import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Input, Pagination, StatusBadge } from '@/components/ui';

describe('UI components', () => {
  it('links labels to inputs and exposes validation errors accessibly', () => {
    render(<Input label="Email" error="Invalid email" value="" onChange={() => undefined} />);
    const input = screen.getByLabelText('Email');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Invalid email');
  });

  it('renders readable status badges', () => {
    render(<StatusBadge status="APPLICATION_SUBMITTED" />);
    expect(screen.getByText('application submitted')).toBeInTheDocument();
  });

  it('pagination disables out-of-range navigation', () => {
    const onPage = vi.fn();
    render(<Pagination page={1} pageSize={20} total={45} onPage={onPage} />);
    expect(screen.getByText('Showing 1–20 of 45')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(onPage).toHaveBeenCalledWith(2);
  });
});
