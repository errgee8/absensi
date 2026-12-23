import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';

if (typeof document !== 'undefined') {
  document.addEventListener(
    'error',
    (event) => {
      const el = event?.target;
      if (!el || el.tagName !== 'IMG') return;
      if (el.dataset.fallbackApplied === '1') return;
      el.dataset.fallbackApplied = '1';
      el.classList.add('sp-img-broken');
    },
    true
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
