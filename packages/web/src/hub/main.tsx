import { createRoot } from 'react-dom/client';
import '../theme.css';
import '../styles.css';
import './hub.css';
import { Hub } from './Hub';
createRoot(document.getElementById('root')!).render(<Hub />);
