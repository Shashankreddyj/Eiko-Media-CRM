import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import { TOKEN_MODE } from './api.js';
const Router = TOKEN_MODE ? HashRouter : BrowserRouter;
import App from './App.jsx';
import { AuthProvider } from './auth.jsx';
import { ToastProvider } from './ui.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode><Router><ToastProvider><AuthProvider><App /></AuthProvider></ToastProvider></Router></React.StrictMode>);
