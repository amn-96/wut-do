import { createRoot } from 'react-dom/client';
import { App } from './App';
import { logPastCrashes } from './exitReasons';
import { hosted } from './hubLink';
import './theme.css';
import './styles.css';
createRoot(document.getElementById('root')!).render(<App />);
void logPastCrashes();
if (hosted && import.meta.env.PROD) void navigator.serviceWorker?.register('/app/sw.js');
