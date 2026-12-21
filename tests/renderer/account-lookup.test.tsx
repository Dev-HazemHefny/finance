import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AccountLookupRequest } from '../../src/shared/contracts';
import { AccountLookup } from '../../src/renderer/components/accounting/AccountLookup';

function result(code: string, id: string) {
  return { ok: true, data: { totalPages: 1, data: [{
    id, code, nameEn: `Account ${code}`, nameAr: `حساب ${code}`, accountType: 'assets',
    isActive: true, isPosting: true, ancestors: [{ id: 'root', code: '1000', nameEn: 'Assets', nameAr: 'الأصول' }],
  }] } };
}

afterEach(() => {
  delete window.electronAPI;
});

it('selects a stable account ID by keyboard, keeps its display across searches, and clears the selection', async () => {
  const selected = result('0099', 'account-99');
  const invoke = jest.fn()
    .mockImplementation(async (channel, payload: AccountLookupRequest) => channel === 'accounts:get'
      ? { ok: true, data: selected.data.data[0] }
      : payload.search
        ? { ok: true, data: { ...result(payload.page === 2 ? '0002' : '0001', 'other').data, totalPages: 2 } }
        : selected);
  window.electronAPI = { isAvailable: () => true, invoke };
  const onChange = jest.fn();
  const { rerender } = render(<AccountLookup label="Account" context="manual-journal" locale="en" value="" onChange={onChange} />);
  const input = screen.getByRole('combobox', { name: 'Account' });
  fireEvent.focus(input);
  const list = await screen.findByRole('listbox');
  expect(await within(list).findByRole('option')).toHaveTextContent('0099');
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(input).toHaveAttribute('aria-activedescendant');
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(onChange).toHaveBeenCalledWith('account-99', expect.objectContaining({ code: '0099' }));
  expect(screen.queryByRole('listbox')).toBeNull();
  rerender(<AccountLookup label="Account" context="manual-journal" locale="en" value="account-99" onChange={onChange} />);
  expect(screen.getByText(/Account 0099/)).toBeInTheDocument();
  fireEvent.change(input, { target: { value: 'another account' } });
  expect(await screen.findByRole('option')).toHaveTextContent('0001');
  expect(screen.getByText(/Account 0099/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Next results' }));
  expect(await screen.findByRole('option')).toHaveTextContent('0002');
  expect(screen.getByText(/Account 0099/)).toBeInTheDocument();
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(screen.queryByRole('listbox')).toBeNull();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Clear selection' })); });
  expect(onChange).toHaveBeenLastCalledWith('');
});

it('ignores out-of-order lookup replies and resolves a saved selection outside the results', async () => {
  let finishOlder: ((response: ReturnType<typeof result>) => void) | undefined;
  const invoke = jest.fn().mockImplementation(async (channel, payload: AccountLookupRequest) => {
    if (channel === 'accounts:get') return { ok: true, data: result('0900', 'saved').data.data[0] };
    if (payload.search === 'older') return new Promise((resolve) => { finishOlder = resolve; });
    return result('0902', 'newer');
  });
  window.electronAPI = { isAvailable: () => true, invoke };
  render(<AccountLookup label="الحساب" context="parent-account" locale="ar" value="saved" onChange={jest.fn()} />);
  expect(await screen.findByText('حساب 0900')).toBeInTheDocument();
  const input = screen.getByRole('combobox', { name: 'الحساب' });
  fireEvent.change(input, { target: { value: 'older' } });
  await waitFor(() => expect(finishOlder).toBeDefined());
  fireEvent.change(input, { target: { value: 'newer' } });
  expect(await screen.findByRole('option')).toHaveTextContent('0902');
  await act(async () => { finishOlder?.(result('0901', 'older')); });
  expect(screen.getByRole('option')).toHaveTextContent('0902');
  expect(screen.getByText('حساب 0900')).toBeInTheDocument();
});
