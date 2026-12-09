import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { getPlatformFee, updatePlatformFee } from '@/api/admin';
import { ApiError } from '@/api/client';
import type { AuthContextValue } from '@/auth/authContext';
import { useAuth } from '@/auth/useAuth';
import AdminSettingsPage from '@/pages/admin/AdminSettingsPage';

vi.mock('@/auth/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@/api/admin', () => ({ getPlatformFee: vi.fn(), updatePlatformFee: vi.fn() }));

const person = {
  id: 'u1',
  username: 'Platform Admin',
  email: 'admin@example.com',
  isStudent: false,
  isMentor: false,
  isAdmin: true,
  onboardingFinished: false,
};

function signIn(overrides: Partial<typeof person>) {
  const auth: AuthContextValue = {
    user: { ...person, ...overrides },
    loading: false,
    refresh: vi.fn(),
    login: vi.fn(),
    registerStudent: vi.fn(),
    registerMentor: vi.fn(),
    logout: vi.fn(),
  };
  vi.mocked(useAuth).mockReturnValue(auth);
}

function open() {
  const router = createMemoryRouter(
    [
      { path: '/dashboard', element: <p>Dashboard stub</p> },
      { path: '/dashboard/admin/settings', element: <AdminSettingsPage /> },
    ],
    { initialEntries: ['/dashboard/admin/settings'] },
  );
  render(<RouterProvider router={router} />);
}

const field = () => screen.getByLabelText('Platform fee (%)');
const save = () => userEvent.click(screen.getByRole('button', { name: 'Save platform fee' }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  signIn({});
  vi.mocked(getPlatformFee).mockResolvedValue({ feePercent: 10 });
});
afterEach(cleanup);

describe('admin settings page', () => {
  it('shows the current platform fee', async () => {
    open();
    expect(await screen.findByTestId('current-fee')).toHaveTextContent('10%');
    expect(field()).toHaveValue('10');
  });

  it('saves a valid percentage and confirms it', async () => {
    vi.mocked(updatePlatformFee).mockResolvedValue({ feePercent: 12.5 });
    open();
    await screen.findByTestId('current-fee');
    await userEvent.clear(field());
    await userEvent.type(field(), '12.5');
    await save();

    expect(updatePlatformFee).toHaveBeenCalledExactlyOnceWith(12.5);
    expect(await screen.findByText(/platform fee saved: 12\.5%/i)).toBeInTheDocument();
    expect(screen.getByTestId('current-fee')).toHaveTextContent('12.5%');
  });

  it.each([
    ['negative', '-5'],
    ['over 100', '101'],
    ['not a number', 'twelve'],
    ['empty', ''],
  ])('shows an error for a %s value and sends nothing', async (_name, text) => {
    open();
    await screen.findByTestId('current-fee');
    await userEvent.clear(field());
    if (text) await userEvent.type(field(), text);
    await save();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enter a percentage between 0 and 100',
    );
    expect(updatePlatformFee).not.toHaveBeenCalled();
    expect(screen.getByTestId('current-fee')).toHaveTextContent('10%');
    expect(screen.queryByText(/platform fee saved/i)).not.toBeInTheDocument();
  });

  it('shows the reason the server gave and keeps the stored fee', async () => {
    vi.mocked(updatePlatformFee).mockRejectedValue(
      new ApiError(400, 'Invalid input', 'validation_error', {
        feePercent: 'Use at most two decimal places',
      }),
    );
    open();
    await screen.findByTestId('current-fee');
    await userEvent.clear(field());
    await userEvent.type(field(), '12');
    await save();

    expect(await screen.findByRole('alert')).toHaveTextContent('Use at most two decimal places');
    expect(screen.getByTestId('current-fee')).toHaveTextContent('10%');
  });

  it('says the fee has not changed when saving fails', async () => {
    vi.mocked(updatePlatformFee).mockRejectedValue(new TypeError('Network unavailable'));
    open();
    await screen.findByTestId('current-fee');
    await userEvent.clear(field());
    await userEvent.type(field(), '20');
    await save();

    expect(await screen.findByRole('alert')).toHaveTextContent('The fee has not changed');
    expect(screen.getByTestId('current-fee')).toHaveTextContent('10%');
  });

  it('removes the confirmation once the value is edited again', async () => {
    vi.mocked(updatePlatformFee).mockResolvedValue({ feePercent: 15 });
    open();
    await screen.findByTestId('current-fee');
    await userEvent.clear(field());
    await userEvent.type(field(), '15');
    await save();
    await screen.findByText(/platform fee saved/i);
    await userEvent.type(field(), '5');

    expect(screen.queryByText(/platform fee saved/i)).not.toBeInTheDocument();
  });

  it('offers a retry when the fee cannot be loaded', async () => {
    vi.mocked(getPlatformFee).mockRejectedValueOnce(new Error('offline'));
    open();
    expect(await screen.findByText('Could not load the platform fee')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId('current-fee')).toHaveTextContent('10%');
  });

  it.each([
    ['a student', { isStudent: true, isAdmin: false }],
    ['a mentor', { isMentor: true, isAdmin: false }],
  ])('sends %s back to the dashboard without loading the fee', async (_name, who) => {
    signIn(who);
    open();
    expect(await screen.findByText('Dashboard stub')).toBeInTheDocument();
    expect(getPlatformFee).not.toHaveBeenCalled();
  });
});
