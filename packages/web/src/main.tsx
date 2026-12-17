import { createRoot } from 'react-dom/client';
import { App } from './App';
import { logPastCrashes } from './exitReasons';
import './theme.css';
import './styles.css';
createRoot(document.getElementById('root')!).render(<App />);
void logPastCrashes();
