import React from 'react';
import ReactDOM from 'react-dom/client';
import { Provider } from 'react-redux';
import { HashRouter } from 'react-router-dom';
import App from './app/App';
import { store } from './store/store';
import './styles.css';
import type { ElectronApi } from '../preload/preload';

declare global {
  interface Window {
    electronAPI?: ElectronApi;
  }
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing renderer root.');

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <Provider store={store}>
      <HashRouter>
        <App />
      </HashRouter>
    </Provider>
  </React.StrictMode>,
);
