import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import '@fontsource/shrikhand';
import '@fontsource-variable/schibsted-grotesk';
import { App } from './App';
import { SessionProvider } from './session';
import './styles.css';

// A data router, because only those can hold back the Back button during a call.
const router = createBrowserRouter([{ path: '*', element: <SessionProvider><App /></SessionProvider> }]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
