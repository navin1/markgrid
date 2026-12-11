import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { applyTheme, initialTheme, storedTheme } from '../shared/theme';
import { App } from './App';
import { useStore } from './store';
import './app.css';

applyTheme(initialTheme());
// If the theme was changed from another context (e.g. a different profile window), honor it.
void storedTheme().then((t) => {
  if (t && t !== useStore.getState().theme) useStore.getState().setTheme(t);
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
