import '@testing-library/jest-dom/vitest';
import { registerLocaleTable } from '../src/i18n/translate';
import { ko } from '../src/i18n/ko';

// The app loads the Korean table on demand (v0.10.1); tests switch
// languages synchronously, so it is registered up front.
registerLocaleTable('ko', ko);
