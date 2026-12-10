import { fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import App from '../../src/renderer/app/App';
import { store } from '../../src/renderer/store/store';

function renderApp() {
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={['/preferences']}>
        <App />
      </MemoryRouter>
    </Provider>,
  );
}

afterEach(() => {
  delete window.electronAPI;
});

it('displays a loading state until the Main Process confirms the profile status', () => {
  window.electronAPI = {
    invoke: jest.fn(() => new Promise<never>(() => undefined)),
    isAvailable: () => true,
  };
  renderApp();
  expect(screen.getByRole('status')).toHaveTextContent('Loading');
  expect(screen.queryByRole('button', { name: 'Create administrator' })).toBeNull();
});

it('offers retry when startup fails and shows first-run setup after Main confirms it', async () => {
  renderApp();
  expect(await screen.findByRole('alert')).toHaveTextContent('could not complete');
  expect(screen.queryByRole('button', { name: 'Create administrator' })).toBeNull();
  window.electronAPI = {
    invoke: jest.fn().mockImplementation(async (channel: string) => ({
      ok: true,
      data: channel === 'auth:status' ? { configured: false } : { locale: 'en', theme: 'light' },
    })),
    isAvailable: () => true,
  };
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('heading', { name: 'First-run setup' })).toBeVisible();
});
